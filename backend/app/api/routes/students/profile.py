"""Alumnos: familiares, acceso al portal y fotografía."""
import uuid
from contextlib import suppress
from pathlib import Path

from fastapi import APIRouter, BackgroundTasks, HTTPException, UploadFile
from fastapi.responses import FileResponse
from sqlmodel import select

from app.api.deps import (
    CanAlumnosEdit,
    CanStudentsRead,
    SessionDep,
)

from app.models import (
    RelativeIn,
    RelativePublic,
    Student,
    StudentPublic,
    StudentRelative,
    User,
    UserPublic,
)
from app.services import audit
from app.services.email import send_email
from app.services.files import save_upload
from app.services.portal import credentials_email, grant_portal_access

router = APIRouter()


# --- Relatives (familiares / contactos) --------------------------------------------

@router.get("/{student_id}/relatives")
async def list_relatives(
    session: SessionDep, _: CanStudentsRead, student_id: uuid.UUID
) -> list[RelativePublic]:
    return (
        await session.exec(
            select(StudentRelative)
            .where(StudentRelative.student_id == student_id)
            .order_by(StudentRelative.name)
        )
    ).all()


@router.post("/{student_id}/relatives", status_code=201)
async def add_relative(
    session: SessionDep,
    current_user: CanAlumnosEdit,
    student_id: uuid.UUID,
    body: RelativeIn,
) -> RelativePublic:
    if await session.get(Student, student_id) is None:
        raise HTTPException(status_code=404, detail="Alumno no encontrado")
    relative = StudentRelative(student_id=student_id, **body.model_dump())
    session.add(relative)
    audit.record(session, actor=current_user.email, action="student_relative.created",
                 entity="student", entity_id=str(student_id), detail=body.name)
    await session.commit()
    await session.refresh(relative)
    return relative


@router.delete("/{student_id}/relatives/{relative_id}")
async def delete_relative(
    session: SessionDep,
    current_user: CanAlumnosEdit,
    student_id: uuid.UUID,
    relative_id: uuid.UUID,
) -> dict:
    relative = await session.get(StudentRelative, relative_id)
    if relative is None or relative.student_id != student_id:
        raise HTTPException(status_code=404, detail="Familiar no encontrado")
    await session.delete(relative)
    audit.record(session, actor=current_user.email, action="student_relative.deleted",
                 entity="student", entity_id=str(student_id), detail=relative.name)
    await session.commit()
    return {"ok": True}


# --- Portal access (servo parity: students see their own info) ---------------------

@router.get("/{student_id}/portal-access")
async def portal_access_status(
    session: SessionDep, _: CanStudentsRead, student_id: uuid.UUID
) -> dict:
    if await session.get(Student, student_id) is None:
        raise HTTPException(status_code=404, detail="Alumno no encontrado")
    user = (
        await session.exec(select(User).where(User.student_id == student_id))
    ).first()
    return {
        "exists": user is not None,
        "active": bool(user and user.is_active),
        "email": user.email if user else None,
    }


@router.post("/{student_id}/portal-access", status_code=201)
async def enable_portal_access(
    session: SessionDep,
    current_user: CanAlumnosEdit,
    student_id: uuid.UUID,
    background: BackgroundTasks,
) -> UserPublic:
    """Create (or reactivate) the alumno account with the student's email and
    a generated password sent by email — never in this response."""
    student = await session.get(Student, student_id)
    if student is None:
        raise HTTPException(status_code=404, detail="Alumno no encontrado")
    user, password = await grant_portal_access(session, student, current_user.email)
    await session.commit()
    await session.refresh(user)
    message = credentials_email(student.full_name, user.email, password)
    background.add_task(send_email, to=user.email, **message)
    return user


@router.delete("/{student_id}/portal-access")
async def disable_portal_access(
    session: SessionDep, current_user: CanAlumnosEdit, student_id: uuid.UUID
) -> dict:
    user = (
        await session.exec(select(User).where(User.student_id == student_id))
    ).first()
    if user is None:
        raise HTTPException(status_code=404, detail="El alumno no tiene acceso al portal")
    user.is_active = False
    session.add(user)
    audit.record(session, actor=current_user.email, action="portal_access.disabled",
                 entity="student", entity_id=str(student_id), detail=user.email)
    await session.commit()
    return {"ok": True}


# --- Photo (credencial-style portrait) -------------------------------------------

PHOTO_TYPES = {"image/jpeg", "image/png"}
PHOTO_MAX_BYTES = 5 * 1024 * 1024


@router.post("/{student_id}/photo")
async def upload_student_photo(
    session: SessionDep,
    current_user: CanAlumnosEdit,
    student_id: uuid.UUID,
    file: UploadFile,
) -> StudentPublic:
    student = await session.get(Student, student_id)
    if student is None:
        raise HTTPException(status_code=404, detail="Alumno no encontrado")
    path = await save_upload(
        file,
        f"student-photos/{student_id}",
        allowed_types=PHOTO_TYPES,
        max_bytes=PHOTO_MAX_BYTES,
        type_error_detail="Solo se aceptan imágenes JPEG o PNG",
    )
    old_path = student.photo_path
    student.photo_path = path
    session.add(student)
    audit.record(session, actor=current_user.email, action="student.photo_uploaded",
                 entity="student", entity_id=str(student_id))
    try:
        await session.commit()
    except Exception:
        # commit failed → the DB still points at the old file; drop the new one
        await session.rollback()
        with suppress(OSError):
            Path(path).unlink(missing_ok=True)
        raise
    if old_path:
        with suppress(OSError):
            Path(old_path).unlink(missing_ok=True)  # best-effort cleanup
    await session.refresh(student)
    return student


@router.get("/{student_id}/photo")
async def get_student_photo(
    session: SessionDep, _: CanStudentsRead, student_id: uuid.UUID
) -> FileResponse:
    student = await session.get(Student, student_id)
    if student is None:
        raise HTTPException(status_code=404, detail="Alumno no encontrado")
    if not student.photo_path or not Path(student.photo_path).is_file():
        raise HTTPException(status_code=404, detail="El alumno no tiene fotografía")
    media_type = (
        "image/png" if student.photo_path.lower().endswith(".png") else "image/jpeg"
    )
    return FileResponse(student.photo_path, media_type=media_type)
