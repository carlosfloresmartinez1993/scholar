"""El historial de estatus del alumno: every change of estatus (baja temporal o
definitiva, reingreso, egreso) is written here, besides its line in the bitácora.
Reports and the student's Historia read this, never the bitácora's text."""
import uuid

from sqlmodel import select
from sqlmodel.ext.asyncio.session import AsyncSession

from app.models import Student, StudentStatusChange, Term
from app.services.academics import current_group
from app.core.clock import local_today


def status_value(status) -> str:
    return status.value if hasattr(status, "value") else str(status)


async def _term_now(session: AsyncSession, student_id: uuid.UUID) -> uuid.UUID | None:
    """The ciclo of the student's group, or else the ciclo running today."""
    group = await current_group(session, student_id)
    if group is not None:
        return group.term_id
    today = local_today()
    term = (await session.exec(
        select(Term).where(Term.start_date <= today, Term.end_date >= today)
        .order_by(Term.start_date.desc())  # type: ignore[attr-defined]
    )).first()
    return term.id if term else None


async def record_status_change(
    session: AsyncSession, student: Student, old, new, *, actor: str,
    reason: str = "", detail: str = "", term_id: uuid.UUID | None = None,
) -> StudentStatusChange | None:
    """Writes the change (caller commits). Nothing when the estatus did not change."""
    before, after = status_value(old), status_value(new)
    if before == after:
        return None
    change = StudentStatusChange(
        student_id=student.id, from_status=before, to_status=after,
        reason=reason.strip(), detail=detail.strip(),
        term_id=term_id or await _term_now(session, student.id), changed_by=actor,
    )
    session.add(change)
    return change
