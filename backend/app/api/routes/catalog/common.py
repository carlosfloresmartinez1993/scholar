"""Catalog routes: institution, campuses, programs, RVOE, plan versions, subjects (+seriación, evaluation schemes), terms and groups — lo que usan varias partes."""


from fastapi import HTTPException
from sqlmodel import select

from app.api.deps import (
    SessionDep,
)
from app.models import (
    Institution,
)


async def get_default_institution(session: SessionDep) -> Institution:
    institution = (await session.exec(select(Institution))).first()
    if institution is None:
        raise HTTPException(status_code=500, detail="No hay institución configurada")
    return institution
