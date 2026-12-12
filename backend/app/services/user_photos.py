"""Fotografía de un usuario (profesores y personal): the same rules as a student's
photo — JPEG or PNG, up to 5 MB, saved under UPLOADS_DIR, the old file removed
once the new one is recorded."""
from contextlib import suppress
from pathlib import Path

from fastapi import HTTPException, UploadFile
from fastapi.responses import FileResponse
from sqlmodel.ext.asyncio.session import AsyncSession

from app.models import User
from app.services import audit
from app.services.files import save_upload

PHOTO_TYPES = {"image/jpeg", "image/png"}
PHOTO_MAX_BYTES = 5 * 1024 * 1024


async def set_user_photo(session: AsyncSession, user: User, file: UploadFile, actor: str) -> User:
    path = await save_upload(
        file, f"user-photos/{user.id}", allowed_types=PHOTO_TYPES, max_bytes=PHOTO_MAX_BYTES,
        type_error_detail="Solo se aceptan imágenes JPEG o PNG",
    )
    old = user.photo_path
    user.photo_path = path
    session.add(user)
    audit.record(session, actor=actor, action="user.photo_uploaded", entity="user", entity_id=str(user.id))
    try:
        await session.commit()
    except Exception:
        await session.rollback()
        with suppress(OSError):
            Path(path).unlink(missing_ok=True)
        raise
    if old:
        with suppress(OSError):
            Path(old).unlink(missing_ok=True)
    await session.refresh(user)
    return user


async def remove_user_photo(session: AsyncSession, user: User, actor: str) -> User:
    old = user.photo_path
    user.photo_path = None
    session.add(user)
    audit.record(session, actor=actor, action="user.photo_removed", entity="user", entity_id=str(user.id))
    await session.commit()
    if old:
        with suppress(OSError):
            Path(old).unlink(missing_ok=True)
    await session.refresh(user)
    return user


def user_photo_response(user: User | None) -> FileResponse:
    if user is None or not user.photo_path or not Path(user.photo_path).is_file():
        raise HTTPException(status_code=404, detail="Sin fotografía")
    media = "image/png" if user.photo_path.lower().endswith(".png") else "image/jpeg"
    return FileResponse(user.photo_path, media_type=media)
