"""Students: registry by CURP (RT-09), plan enrollment (fixes the RVOE, RF-C04), group/subject enrollment with seriación (RF-C07) and RVOE blocking (RT-03), and the SEP statistics export (RT-10) — lo que usan varias partes."""
import asyncio
import uuid

from fastapi import HTTPException
from sqlmodel import select

from app.api.deps import (
    SessionDep,
    ensure_in_scope,
)

from app.models import (
    Group,
    GroupEnrollment,
    GroupEnrollmentStatus,
    Student,
    Term,
)
from app.services import calendar


async def _student_and_group(session, scope, student_id, group_id) -> tuple[Student, Group]:
    student = await session.get(Student, student_id)
    if student is None or (scope is not None and student.campus_id not in scope):
        raise HTTPException(status_code=404, detail="Alumno no encontrado")
    group = await session.get(Group, group_id)
    if group is None:
        raise HTTPException(status_code=404, detail="Grupo no encontrado")
    ensure_in_scope(scope, group.campus_id)
    return student, group

async def _student_in_scope(session, scope, student_id) -> Student:
    student = await session.get(Student, student_id)
    if student is None or (scope is not None and student.campus_id not in scope):
        raise HTTPException(status_code=404, detail="Alumno no encontrado")
    return student


# --- Calendar schedule (calendar.inue.online) -----------------------------------------

async def schedule_payload(session: SessionDep, student_id: uuid.UUID) -> dict:
    """Published schedule blocks of the student's active groups, read from the
    calendar system via each Group.calendar_group_id link. Shared by the staff
    route and the student portal."""
    groups = (
        await session.exec(
            select(Group)
            .join(GroupEnrollment, GroupEnrollment.group_id == Group.id)
            .join(Term, Term.id == Group.term_id)
            .where(
                GroupEnrollment.student_id == student_id,
                GroupEnrollment.status == GroupEnrollmentStatus.activa,
                Term.is_open == True,  # noqa: E712 - only current terms, not past/future ones
            )
        )
    ).all()
    linked_groups = [g for g in groups if g.calendar_group_id]
    if not linked_groups:
        return {"items": [], "linked": False, "errors": []}

    async def fetch(group: Group) -> list[dict] | None:
        try:
            return await calendar.get_schedule(group.calendar_group_id)
        except HTTPException:
            return None  # one bad link/upstream error must not hide the other groups

    results = await asyncio.gather(*(fetch(group) for group in linked_groups))
    items: list[dict] = []
    errors: list[str] = []
    for group, blocks in zip(linked_groups, results):
        if blocks is None:
            errors.append(group.code)
            continue
        items.extend({"group_code": group.code, **block} for block in blocks)
    return {"items": items, "linked": True, "errors": errors}
