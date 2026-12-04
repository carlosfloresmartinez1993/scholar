"""The student «de un vistazo»: group and cuatrimestre, avance and promedio of their
plan, the materias they take now with their asistencia, and — for who handles
money — what they owe. Everything here is read from what is already recorded."""
import uuid

from sqlmodel import select
from sqlmodel.ext.asyncio.session import AsyncSession

from app.models import (
    Group,
    GroupSubject,
    PlanEnrollmentStatus,
    PlanSubject,
    PlanVersion,
    Program,
    Rvoe,
    Student,
    StudentPlanEnrollment,
    SubjectEnrollment,
    SubjectEnrollmentStatus,
    Term,
)
from app.services.academics import (
    attendance_summary,
    current_group,
    curricular_progress,
    internal_group_clause,
)
from app.services.treasury import build_account_statement


async def _plan_id(session: AsyncSession, student: Student, group: Group | None) -> uuid.UUID | None:
    if group is not None:
        return group.plan_version_id
    enrollment = (
        await session.exec(
            select(StudentPlanEnrollment)
            .where(StudentPlanEnrollment.student_id == student.id,
                   StudentPlanEnrollment.status == PlanEnrollmentStatus.inscrito)
            .order_by(StudentPlanEnrollment.created_at.desc())  # type: ignore[attr-defined]
        )
    ).first()
    return enrollment.plan_version_id if enrollment else None


async def student_overview(session: AsyncSession, student: Student, *, with_money: bool) -> dict:
    group = await current_group(session, student.id)
    term = await session.get(Term, group.term_id) if group else None
    plan_id = await _plan_id(session, student, group)
    plan = await session.get(PlanVersion, plan_id) if plan_id else None
    rvoe = await session.get(Rvoe, plan.rvoe_id) if plan else None
    program = await session.get(Program, rvoe.program_id) if rvoe else None
    progress = await curricular_progress(session, student.id, plan_id) if plan_id else None

    # materias en curso, in cycles that are open, with how their asistencia goes
    in_course = []
    sessions_total = attended_total = 0
    for se, gs, ps, g, t in (
        await session.exec(
            select(SubjectEnrollment, GroupSubject, PlanSubject, Group, Term)
            .join(GroupSubject, GroupSubject.id == SubjectEnrollment.group_subject_id)
            .join(PlanSubject, PlanSubject.id == GroupSubject.plan_subject_id)
            .join(Group, Group.id == GroupSubject.group_id)
            .join(Term, Term.id == Group.term_id)
            .where(SubjectEnrollment.student_id == student.id,
                   SubjectEnrollment.status == SubjectEnrollmentStatus.cursando,
                   Term.is_open == True,  # noqa: E712
                   ~internal_group_clause())
            .order_by(PlanSubject.code)  # type: ignore[arg-type]
        )
    ).all():
        summary = await attendance_summary(session, student.id, gs.id)
        sessions_total += summary["sessions"]
        attended_total += summary["attended"]
        in_course.append({
            "code": ps.code, "name": ps.name, "group_code": g.code, "term_name": t.name,
            "sessions": summary["sessions"], "attendance_pct": summary["attendance_pct"],
            "min_attendance_pct": summary["min_attendance_pct"],
            "at_risk": summary["sessions"] > 0 and not summary["right_to_exam"],
        })

    money = None
    if with_money:
        statement = await build_account_statement(session, student.id)
        money = {"balance": statement.balance, "overdue_balance": statement.overdue_balance,
                 "next_due_date": statement.next_due_date}

    return {
        "program": program.name if program else None,
        "plan_label": (f"{rvoe.agreement_number} · {plan.version_label}" if rvoe and plan else None),
        "group": ({"code": group.code, "period_number": group.period_number,
                   "term_name": term.name if term else ""} if group else None),
        "progress": progress,
        "in_course": in_course,
        "attendance_pct": round(attended_total / sessions_total * 100, 1) if sessions_total else None,
        "at_risk": sum(1 for s in in_course if s["at_risk"]),
        "money": money,
    }
