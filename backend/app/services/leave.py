"""Baja y reingreso, guided: what a baja means for the student before it is done,
and on return, where they left off and which group and materias fit — reactivating
and enrolling them in one act."""
import uuid

from fastapi import HTTPException
from sqlmodel import select
from sqlmodel.ext.asyncio.session import AsyncSession

from app.models import (
    Group,
    GroupEnrollment,
    GroupSubject,
    PlanEnrollmentStatus,
    PlanSubject,
    PlanVersion,
    Rvoe,
    Student,
    StudentPlanEnrollment,
    StudentStatus,
    SubjectEnrollment,
    SubjectEnrollmentStatus,
    Term,
    User,
)
from app.services import audit
from app.services.academics import (
    check_prerequisites,
    current_group,
    internal_group_clause,
    passed_subject_ids,
)
from app.services.enrollment import enroll_student_core
from app.services.student_status import record_status_change
from app.services.treasury import build_account_statement

ON_LEAVE = (StudentStatus.baja_temporal, StudentStatus.baja_definitiva)
LEAVE_KINDS = {"temporal": StudentStatus.baja_temporal, "definitiva": StudentStatus.baja_definitiva}
# INUE registra una sola «Baja» (se guarda como baja_temporal: siempre puede reingresar)
# con uno de estos motivos
LEAVE_REASONS = ("Decisión propia", "Adeudo", "Indisciplina")


def _status(student: Student) -> str:
    return student.status.value if hasattr(student.status, "value") else str(student.status)


async def _group_info(session: AsyncSession, group: Group | None) -> dict | None:
    if group is None:
        return None
    term = await session.get(Term, group.term_id)
    return {"id": str(group.id), "code": group.code, "period_number": group.period_number,
            "term_name": term.name if term else "", "term_open": bool(term and term.is_open)}


async def _subjects_in_course(session: AsyncSession, student_id: uuid.UUID) -> list[str]:
    rows = (
        await session.exec(
            select(PlanSubject.name)
            .join(GroupSubject, GroupSubject.plan_subject_id == PlanSubject.id)
            .join(SubjectEnrollment, SubjectEnrollment.group_subject_id == GroupSubject.id)
            .join(Group, Group.id == GroupSubject.group_id)
            .where(
                SubjectEnrollment.student_id == student_id,
                SubjectEnrollment.status == SubjectEnrollmentStatus.cursando,
                ~internal_group_clause(),
            )
        )
    ).all()
    return sorted(n or "" for n in rows)


async def leave_preview(session: AsyncSession, student: Student) -> dict:
    """What a baja changes for this student, to show before confirming it."""
    statement = await build_account_statement(session, student.id)
    portal = (await session.exec(select(User).where(User.student_id == student.id))).first()
    return {
        "status": _status(student),
        "group": await _group_info(session, await current_group(session, student.id)),
        "subjects_in_course": await _subjects_in_course(session, student.id),
        "balance": statement.balance,
        "overdue_balance": statement.overdue_balance,
        "portal_active": bool(portal and portal.is_active),
    }


async def apply_leave(session: AsyncSession, actor: str, student: Student, kind: str, reason: str) -> Student:
    if student.status != StudentStatus.activo:
        raise HTTPException(status_code=409, detail="Solo se puede dar de baja a un alumno activo")
    new = LEAVE_KINDS.get(kind)
    if new is None:
        raise HTTPException(status_code=422, detail="La baja debe ser temporal o definitiva")
    reason = reason.strip()
    if reason not in LEAVE_REASONS:
        raise HTTPException(status_code=422,
                            detail="Elige el motivo de la baja: " + ", ".join(LEAVE_REASONS))
    old = _status(student)
    await record_status_change(session, student, old, new, actor=actor, reason=reason)
    student.status = new
    session.add(student)
    audit.record(session, actor=actor, action="student.updated", entity="student",
                 entity_id=str(student.id), detail=f"status: {old} -> {new.value} — motivo: {reason}")
    return student


async def _plan_of(session: AsyncSession, student: Student, last: Group | None) -> uuid.UUID | None:
    if last is not None:
        return last.plan_version_id
    enrollment = (
        await session.exec(
            select(StudentPlanEnrollment)
            .where(StudentPlanEnrollment.student_id == student.id,
                   StudentPlanEnrollment.status == PlanEnrollmentStatus.inscrito)
            .order_by(StudentPlanEnrollment.created_at.desc())  # type: ignore[attr-defined]
        )
    ).first()
    return enrollment.plan_version_id if enrollment else None


async def return_proposal(session: AsyncSession, student: Student) -> dict:
    """Where the student left off, and the groups (open cycles, their plantel and plan)
    they can return to, with the materias each one would give them."""
    if student.status not in ON_LEAVE:
        raise HTTPException(status_code=409, detail="El alumno no está de baja")
    last = await current_group(session, student.id)
    plan_id = await _plan_of(session, student, last)
    if plan_id is None:
        raise HTTPException(status_code=409, detail="El alumno no tiene plan de estudios")
    plan = await session.get(PlanVersion, plan_id)
    rvoe = await session.get(Rvoe, plan.rvoe_id) if plan else None
    settled = await passed_subject_ids(session, student.id)

    in_course = set(
        (
            await session.exec(
                select(GroupSubject.plan_subject_id)
                .join(SubjectEnrollment, SubjectEnrollment.group_subject_id == GroupSubject.id)
                .join(Group, Group.id == GroupSubject.group_id)
                .join(Term, Term.id == Group.term_id)
                .where(SubjectEnrollment.student_id == student.id,
                       SubjectEnrollment.status == SubjectEnrollmentStatus.cursando,
                       Term.is_open == True,  # noqa: E712
                       ~internal_group_clause())
            )
        ).all()
    )
    plan_subjects = (
        await session.exec(
            select(PlanSubject).where(PlanSubject.plan_version_id == plan_id)
            .order_by(PlanSubject.period_number, PlanSubject.code)  # type: ignore[arg-type]
        )
    ).all()
    pending = [s for s in plan_subjects if s.id not in settled]
    pending_by_period: dict[int, list[str]] = {}
    for s in pending:
        pending_by_period.setdefault(s.period_number or 0, []).append(s.name or s.code or "")
    # they continue where they left off: the same cuatrimestre if it still has materias
    # pending, the next one if they finished it. Older pending materias are
    # recursamientos («Cursar en otro grupo» from the kárdex), not where they return.
    if last is None:
        suggested = min(pending_by_period) if pending_by_period else 1
    elif last.period_number in pending_by_period:
        suggested = last.period_number
    else:
        later = [p for p in pending_by_period if p > last.period_number]
        suggested = min(later) if later else last.period_number
    behind = [{"period_number": p, "subjects": names}
              for p, names in sorted(pending_by_period.items()) if p < suggested]

    # already enrolled in a group of an open cycle (enrolled while de baja): returning
    # can be just reactivating them there
    open_enrollment = (
        await session.exec(
            select(Group)
            .join(GroupEnrollment, GroupEnrollment.group_id == Group.id)
            .join(Term, Term.id == Group.term_id)
            .where(GroupEnrollment.student_id == student.id, Term.is_open == True,  # noqa: E712
                   GroupEnrollment.subjects_only == False,  # noqa: E712
                   ~internal_group_clause())
            .order_by(Group.period_number.desc())  # type: ignore[attr-defined]
        )
    ).first()
    enrolled_ids = set(
        (await session.exec(select(GroupEnrollment.group_id).where(GroupEnrollment.student_id == student.id))).all()
    )

    groups = []
    rows = (
        await session.exec(
            select(Group, Term)
            .join(Term, Term.id == Group.term_id)
            .where(Group.plan_version_id == plan_id, Group.campus_id == student.campus_id,
                   Group.is_active == True, Term.is_open == True,  # noqa: E712
                   Group.period_number == suggested,  # the RVOE: no jumping ahead or back
                   ~internal_group_clause())
            .order_by(Term.start_date.desc(), Group.code)  # type: ignore[attr-defined]
        )
    ).all()
    for group, term in rows:
        if group.id in enrolled_ids:
            continue
        subjects = []
        for gs, ps in (
            await session.exec(
                select(GroupSubject, PlanSubject)
                .join(PlanSubject, PlanSubject.id == GroupSubject.plan_subject_id)
                .where(GroupSubject.group_id == group.id)
                .order_by(PlanSubject.code)  # type: ignore[arg-type]
            )
        ).all():
            if ps.id in settled:
                state = "aprobada"
            elif ps.id in in_course:
                state = "cursando"
            elif await check_prerequisites(session, student.id, ps.id):
                state = "seriacion"
            else:
                state = "disponible"
            subjects.append({"plan_subject_id": str(ps.id), "code": ps.code, "name": ps.name, "state": state})
        groups.append({
            "id": str(group.id), "code": group.code, "period_number": group.period_number,
            "term_name": term.name,
            "subjects": subjects,
        })

    return {
        "status": _status(student),
        "last_group": await _group_info(session, last),
        "open_enrollment": await _group_info(session, open_enrollment),
        "plan_label": f"{rvoe.agreement_number if rvoe else ''} · {plan.version_label if plan else ''}".strip(" ·"),
        "suggested_period": suggested,
        "behind": behind,
        "pending_by_period": [{"period_number": p, "subjects": names}
                              for p, names in sorted(pending_by_period.items())],
        "groups": groups,
    }


async def apply_return(
    session: AsyncSession, current_user, student: Student, *, group: Group | None,
    plan_subject_ids: list, waive_enrollment_fee: bool, note: str,
    allow_over_capacity: bool = False,
) -> GroupEnrollment | None:
    """Reactivate the student and, when a group is given, enroll them there — one act.
    Without a group they must already be in a group of an open cycle (alumno siempre
    con grupo)."""
    if student.status not in ON_LEAVE:
        raise HTTPException(status_code=409, detail="El alumno no está de baja")
    old = _status(student)
    student.status = StudentStatus.activo
    session.add(student)
    enrollment = None
    if group is not None:
        enrollment = await enroll_student_core(
            session, current_user, student, group,
            plan_subject_ids=plan_subject_ids, waive_enrollment_fee=waive_enrollment_fee,
            enforce_capacity=True, allow_over_capacity=allow_over_capacity,
        )
        where = f"reingreso al grupo {group.code}"
        proposal_group = None
    else:
        proposal_group = (
            await session.exec(
                select(Group)
                .join(GroupEnrollment, GroupEnrollment.group_id == Group.id)
                .join(Term, Term.id == Group.term_id)
                .where(GroupEnrollment.student_id == student.id, Term.is_open == True,  # noqa: E712
                       GroupEnrollment.subjects_only == False,  # noqa: E712
                       ~internal_group_clause())
            )
        ).first()
        if proposal_group is None:
            raise HTTPException(status_code=409, detail="Elige el grupo al que regresa el alumno")
        where = f"reingreso en su grupo {proposal_group.code}"
    await record_status_change(
        session, student, old, StudentStatus.activo, actor=current_user.email, reason=note,
        detail=where, term_id=(group or proposal_group).term_id)
    detail = f"status: {old} -> activo — motivo: {where}" + (f". {note.strip()}" if note.strip() else "")
    audit.record(session, actor=current_user.email, action="student.updated", entity="student",
                 entity_id=str(student.id), detail=detail)
    return enrollment
