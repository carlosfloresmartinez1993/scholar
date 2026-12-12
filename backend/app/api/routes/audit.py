import uuid
from datetime import date

from fastapi import APIRouter, Query, Response
from sqlmodel import select

from app.api.deps import (
    CanAuditoria,
    SessionDep,
)
from app.models import AuditLog
from app.services.audit_view import category_options, search_audit

router = APIRouter(prefix="/audit", tags=["audit"])


@router.get("")
async def list_audit(
    session: SessionDep, _: CanAuditoria, response: Response,
    student_id: uuid.UUID | None = None,
    actor: str = "",
    category: str = "",
    date_from: date | None = None,
    date_to: date | None = None,
    text: str = "",
    limit: int = Query(default=200, ge=1, le=1000),
    offset: int = Query(default=0, ge=0),
) -> list[dict]:
    """Movements, newest first, filtered by alumno, who did it, kind, dates and text."""
    rows, total = await search_audit(
        session, student_id=student_id, actor=actor, category=category,
        date_from=date_from, date_to=date_to, text=text, limit=limit, offset=offset,
    )
    response.headers["X-Total-Count"] = str(total)
    return rows


@router.get("/filters")
async def audit_filters(session: SessionDep, _: CanAuditoria) -> dict:
    """What the filters offer: the kinds of movement and the people who appear."""
    actors = (await session.exec(select(AuditLog.actor).distinct().order_by(AuditLog.actor))).all()
    return {"categories": category_options(), "actors": list(actors)}
