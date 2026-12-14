"""Catálogo: institución, planteles (logo y firmantes) y niveles educativos."""
import uuid

from pathlib import Path

from fastapi import APIRouter, HTTPException, UploadFile
from fastapi.responses import FileResponse
from sqlmodel import select

from app.api.deps import (
    AnyStaff,
    CanConfiguracionEdit,
    CanPlanteles,
    CanPlantelesEdit,
    CanProgramasEdit,
    SessionDep,
    StaffOrTeacher,
)
from app.models import (
    Campus,
    CampusCreate,
    CampusPublic,
    CampusSigner,
    CampusSignerIn,
    CampusUpdate,
    EducationLevel,
    EducationLevelCreate,
    EducationLevelPublic,
    EducationLevelUpdate,
    InstitutionPublic,
    InstitutionUpdate,
    Program,
)
from app.models.common import utcnow
from app.services import audit, calendar
from app.services.files import save_upload
from app.services.levels import levels_of
from app.api.routes.catalog.common import get_default_institution

router = APIRouter()


# --- Institution --------------------------------------------------------------

@router.get("/institution")
async def get_institution(session: SessionDep, _: AnyStaff) -> InstitutionPublic:
    return await get_default_institution(session)


@router.patch("/institution")
async def update_institution(
    session: SessionDep, current_user: CanConfiguracionEdit, body: InstitutionUpdate
) -> InstitutionPublic:
    institution = await get_default_institution(session)
    for k, v in body.model_dump(exclude_unset=True).items():
        setattr(institution, k, v)
    session.add(institution)
    audit.record(session, actor=current_user.email, action="institution.updated",
                 entity="institution", entity_id=str(institution.id))
    await session.commit()
    await session.refresh(institution)
    return institution


# --- Campuses ------------------------------------------------------------------

@router.get("/campuses")
async def list_campuses(session: SessionDep, _: StaffOrTeacher) -> list[CampusPublic]:
    return (await session.exec(select(Campus).order_by(Campus.name))).all()


@router.post("/campuses", status_code=201)
async def create_campus(
    session: SessionDep, current_user: CanPlantelesEdit, body: CampusCreate
) -> CampusPublic:
    institution_id = body.institution_id or (await get_default_institution(session)).id
    campus = Campus(**body.model_dump(exclude={"institution_id"}), institution_id=institution_id)
    session.add(campus)
    audit.record(session, actor=current_user.email, action="campus.created",
                 entity="campus", entity_id=str(campus.id), detail=campus.name)
    await session.commit()
    await session.refresh(campus)
    return campus


LOGO_TYPES = {"image/png", "image/jpeg"}  # what the kárdex PDF can embed
LOGO_MAX_BYTES = 2 * 1024 * 1024


def _remove_file(path: str | None) -> None:
    if path:
        try:
            Path(path).unlink(missing_ok=True)
        except OSError:
            pass  # a leftover file is harmless


@router.post("/campuses/{campus_id}/logo")
async def upload_campus_logo(
    session: SessionDep, current_user: CanPlantelesEdit, campus_id: uuid.UUID, file: UploadFile
) -> CampusPublic:
    """The logo that goes on top of the kárdex of this campus' students."""
    campus = await session.get(Campus, campus_id)
    if campus is None:
        raise HTTPException(status_code=404, detail="Plantel no encontrado")
    path = await save_upload(
        file, "campus-logos", allowed_types=LOGO_TYPES, max_bytes=LOGO_MAX_BYTES,
        type_error_detail="El logo debe ser PNG o JPG",
    )
    old = campus.logo_path
    campus.logo_path, campus.logo_content_type = path, file.content_type
    campus.logo_updated_at = utcnow()
    session.add(campus)
    audit.record(session, actor=current_user.email, action="campus.logo_uploaded",
                 entity="campus", entity_id=str(campus_id), detail=campus.name)
    await session.commit()
    await session.refresh(campus)
    _remove_file(old)
    return campus


@router.get("/campuses/{campus_id}/logo")
async def get_campus_logo(session: SessionDep, _: AnyStaff, campus_id: uuid.UUID) -> FileResponse:
    campus = await session.get(Campus, campus_id)
    if campus is None or not campus.logo_path or not Path(campus.logo_path).is_file():
        raise HTTPException(status_code=404, detail="Este plantel no tiene logo")
    return FileResponse(campus.logo_path, media_type=campus.logo_content_type or "image/png")


@router.get("/campuses/{campus_id}/signers")
async def list_campus_signers(
    session: SessionDep, _: CanPlanteles, campus_id: uuid.UUID
) -> list[CampusSigner]:
    """Who signs this plantel's documents, in order."""
    return (await session.exec(
        select(CampusSigner).where(CampusSigner.campus_id == campus_id)
        .order_by(CampusSigner.sort_order)  # type: ignore[arg-type]
    )).all()


@router.put("/campuses/{campus_id}/signers")
async def set_campus_signers(
    session: SessionDep, current_user: CanPlantelesEdit, campus_id: uuid.UUID,
    body: list[CampusSignerIn],
) -> list[CampusSigner]:
    """Replaces the plantel's signers with this list (its order is the order they sign in)."""
    campus = await session.get(Campus, campus_id)
    if campus is None:
        raise HTTPException(status_code=404, detail="Plantel no encontrado")
    for old in (await session.exec(select(CampusSigner).where(CampusSigner.campus_id == campus_id))).all():
        await session.delete(old)
    await session.flush()
    signers = [CampusSigner(campus_id=campus_id, sort_order=i, **s.model_dump()) for i, s in enumerate(body)]
    session.add_all(signers)
    audit.record(session, actor=current_user.email, action="campus.signers_updated",
                 entity="campus", entity_id=str(campus_id),
                 detail="; ".join(f"{s.name} ({s.position})" for s in body) or "sin firmantes")
    await session.commit()
    for s in signers:
        await session.refresh(s)
    return signers


@router.delete("/campuses/{campus_id}/logo")
async def delete_campus_logo(
    session: SessionDep, current_user: CanPlantelesEdit, campus_id: uuid.UUID
) -> CampusPublic:
    campus = await session.get(Campus, campus_id)
    if campus is None:
        raise HTTPException(status_code=404, detail="Plantel no encontrado")
    old = campus.logo_path
    campus.logo_path = campus.logo_content_type = campus.logo_updated_at = None
    session.add(campus)
    audit.record(session, actor=current_user.email, action="campus.logo_removed",
                 entity="campus", entity_id=str(campus_id), detail=campus.name)
    await session.commit()
    await session.refresh(campus)
    _remove_file(old)
    return campus


@router.patch("/campuses/{campus_id}")
async def update_campus(
    session: SessionDep, current_user: CanPlantelesEdit, campus_id: uuid.UUID,
    body: CampusUpdate,
) -> CampusPublic:
    campus = await session.get(Campus, campus_id)
    if campus is None:
        raise HTTPException(status_code=404, detail="Plantel no encontrado")
    data = body.model_dump(exclude_unset=True)
    # reject a link to a campus that doesn't exist in the calendar registry
    # (null clears the link and skips the check)
    if data.get("calendar_campus_id") is not None:
        valid = {c["id"] for c in await calendar.get_campuses()}
        if str(data["calendar_campus_id"]) not in valid:
            raise HTTPException(status_code=422, detail="Plantel del calendario no encontrado")
    if data.get("name") is not None:
        data["name"] = data["name"].strip()
        if not data["name"]:
            raise HTTPException(status_code=422, detail="El nombre no puede quedar vacío")
    for k, v in data.items():
        if v is None and k != "calendar_campus_id":
            continue  # only the calendar link can be cleared
        setattr(campus, k, v)
    session.add(campus)
    audit.record(session, actor=current_user.email, action="campus.updated",
                 entity="campus", entity_id=str(campus_id))
    await session.commit()
    await session.refresh(campus)
    return campus


# --- Niveles educativos -----------------------------------------------------------

@router.get("/education-levels")
async def list_education_levels(
    session: SessionDep, _: AnyStaff, include_inactive: bool = False
) -> list[EducationLevelPublic]:
    institution = await get_default_institution(session)
    return await levels_of(session, institution.id, active_only=not include_inactive)


@router.post("/education-levels", status_code=201)
async def create_education_level(
    session: SessionDep, current_user: CanProgramasEdit, body: EducationLevelCreate
) -> EducationLevelPublic:
    institution = await get_default_institution(session)
    code = body.code.strip().lower().replace(" ", "_")
    exists = (
        await session.exec(
            select(EducationLevel).where(
                EducationLevel.institution_id == institution.id, EducationLevel.code == code
            )
        )
    ).first()
    if exists:
        raise HTTPException(status_code=409, detail="Ya existe un nivel con esa clave")
    level = EducationLevel(institution_id=institution.id, code=code, name=body.name.strip(),
                           sort_order=body.sort_order)
    session.add(level)
    audit.record(session, actor=current_user.email, action="education_level.created",
                 entity="education_level", entity_id=str(level.id), detail=level.name)
    await session.commit()
    await session.refresh(level)
    return level


@router.patch("/education-levels/{level_id}")
async def update_education_level(
    session: SessionDep, current_user: CanProgramasEdit, level_id: uuid.UUID,
    body: EducationLevelUpdate,
) -> EducationLevelPublic:
    level = await session.get(EducationLevel, level_id)
    if level is None:
        raise HTTPException(status_code=404, detail="Nivel no encontrado")
    for k, v in body.model_dump(exclude_unset=True).items():
        if v is not None:
            setattr(level, k, v.strip() if isinstance(v, str) else v)
    session.add(level)
    audit.record(session, actor=current_user.email, action="education_level.updated",
                 entity="education_level", entity_id=str(level.id), detail=level.name)
    await session.commit()
    await session.refresh(level)
    return level


@router.delete("/education-levels/{level_id}", status_code=204)
async def delete_education_level(
    session: SessionDep, current_user: CanProgramasEdit, level_id: uuid.UUID
) -> None:
    level = await session.get(EducationLevel, level_id)
    if level is None:
        raise HTTPException(status_code=404, detail="Nivel no encontrado")
    used = (
        await session.exec(
            select(Program.id).where(
                Program.institution_id == level.institution_id, Program.level == level.code
            )
        )
    ).first()
    if used:
        raise HTTPException(status_code=409, detail="Hay carreras con ese nivel: desactívalo en lugar de borrarlo")
    await session.delete(level)
    audit.record(session, actor=current_user.email, action="education_level.deleted",
                 entity="education_level", entity_id=str(level_id), detail=level.name)
    await session.commit()
