"""Reporte de reprobados: every failed subject, by materia, grupo, carrera and profesor.

One row per failed subject (a student who failed two subjects is two rows), with
the final grade and whether they already passed it later (extraordinario or
recursamiento) — «pendientes» keeps only those who still owe it.

Next to the list goes the índice de reprobación per subject of a group: how many
were evaluated (aprobada + reprobada) and how many failed.
"""
import uuid

from sqlmodel import select
from sqlmodel.ext.asyncio.session import AsyncSession

from app.models import (
    Group,
    GroupSubject,
    PlanSubject,
    Student,
    SubjectEnrollment,
    SubjectEnrollmentStatus,
    User,
)
from app.services.academics import internal_group_clause
from app.services.enrollment_report import STATUS_LABELS, _Catalog
from app.services.report_export import Column

FILTER_KEYS = ("level", "program_id", "period_number", "group_id", "plan_subject_id", "teacher_id")


def _teacher_name(user: User | None) -> str | None:
    return (user.display_name or user.full_name) if user else None


def _passes(item: dict, filters: dict) -> bool:
    for key in FILTER_KEYS:
        want = filters.get(key)
        if want not in (None, "") and str(item.get(key)) != str(want):
            return False
    return True


async def failed_report(
    session: AsyncSession,
    scope: list[uuid.UUID] | None,
    *,
    term_id: uuid.UUID | None = None,
    only_pending: bool = False,
    **filters,
) -> dict:
    cat = await _Catalog().load(session)
    teachers = {u.id: u for u in (await session.exec(select(User))).all()}

    base = (
        select(SubjectEnrollment, GroupSubject, Group, PlanSubject)
        .join(GroupSubject, GroupSubject.id == SubjectEnrollment.group_subject_id)
        .join(Group, Group.id == GroupSubject.group_id)
        .join(PlanSubject, PlanSubject.id == GroupSubject.plan_subject_id)
        .where(
            SubjectEnrollment.status.in_(  # type: ignore[attr-defined]
                [SubjectEnrollmentStatus.aprobada, SubjectEnrollmentStatus.reprobada]
            ),
            ~internal_group_clause(),
        )
    )
    if term_id:
        base = base.where(Group.term_id == term_id)
    if scope is not None:
        base = base.where(Group.campus_id.in_(scope))  # type: ignore[attr-defined]
    evaluated = (await session.exec(base)).all()

    def where(gs: GroupSubject, group: Group, ps: PlanSubject) -> dict:
        program = cat.plan.get(group.plan_version_id)
        term = cat.terms.get(group.term_id)
        teacher = teachers.get(gs.teacher_user_id) if gs.teacher_user_id else None
        return {
            "group_subject_id": str(gs.id),
            "plan_subject_id": str(ps.id),
            "subject_code": ps.code,
            "subject": ps.name,
            "teacher_id": str(teacher.id) if teacher else None,
            "teacher": _teacher_name(teacher),
            "group_id": str(group.id),
            "group": group.code,
            "period_number": group.period_number,
            "program_id": str(program.id) if program else None,
            "program": program.name if program else None,
            "level": program.level if program else None,
            "campus": cat.campus.get(group.campus_id, ""),
            "term": term.name if term else None,
        }

    # índice de reprobación per subject of a group
    per_subject: dict = {}
    failed = []
    for se, gs, group, ps in evaluated:
        entry = per_subject.get(gs.id)
        if entry is None:
            entry = per_subject[gs.id] = {**where(gs, group, ps), "evaluated": 0, "failed": 0}
        entry["evaluated"] += 1
        if se.status == SubjectEnrollmentStatus.reprobada:
            entry["failed"] += 1
            failed.append((se, gs, group, ps))

    students = {
        s.id: s for s in (
            await session.exec(
                select(Student).where(Student.id.in_({se.student_id for se, *_ in failed}))  # type: ignore[attr-defined]
            )
        ).all()
    } if failed else {}

    # which of those subjects the student passed afterwards (any group, any ciclo)
    passed: set = set()
    if failed:
        for sid, ps_id in (
            await session.exec(
                select(SubjectEnrollment.student_id, GroupSubject.plan_subject_id)
                .join(GroupSubject, GroupSubject.id == SubjectEnrollment.group_subject_id)
                .where(
                    SubjectEnrollment.student_id.in_(list(students)),  # type: ignore[attr-defined]
                    SubjectEnrollment.status == SubjectEnrollmentStatus.aprobada,
                )
            )
        ).all():
            passed.add((sid, ps_id))

    rows = []
    for se, gs, group, ps in failed:
        student = students.get(se.student_id)
        if student is None:
            continue
        later = (student.id, ps.id) in passed
        if only_pending and later:
            continue
        row = {
            **where(gs, group, ps),
            "student_id": str(student.id),
            "enrollment_number": student.enrollment_number,
            "control_number": student.control_number,
            "full_name": student.full_name,
            "status": student.status.value if hasattr(student.status, "value") else student.status,
            "final_grade": se.final_grade,
            "attempt_number": se.attempt_number,
            "passed_later": later,
        }
        if _passes(row, filters):
            rows.append(row)
    rows.sort(key=lambda r: (r["program"] or "", r["period_number"], r["group"], r["subject"],
                             r["full_name"]))
    subjects = sorted(
        (s for s in per_subject.values() if _passes(s, filters)),
        key=lambda s: (-(s["failed"] / s["evaluated"]), s["subject"], s["group"]),
    )
    return {"rows": rows, "subjects": subjects}


# --- Excel / PDF --------------------------------------------------------------

COLUMNS = [
    Column("enrollment_number", "Matrícula", 13, pdf_width=17),
    Column("control_number", "Número de control", 14, pdf=False),
    Column("full_name", "Nombre", 32, pdf_width=32),
    Column("program", "Carrera", 30, pdf_width=28),
    Column("period_number", "Cuatrimestre", 7, align="C", pdf_width=8, pdf_label="Cuatr."),
    Column("group", "Grupo", 10, pdf_width=11),
    Column("subject_code", "Clave", 10, pdf=False),
    Column("subject", "Materia", 32, pdf_width=32),
    Column("teacher", "Profesor", 26, pdf_width=24),
    Column("final_grade", "Calificación", 10, align="C", pdf_width=8, pdf_label="Calif."),
    Column("attempt_number", "Intento", 8, align="C", pdf=False),
    Column("passed_later", "¿Ya la acreditó?", 12, align="C", pdf_width=12,
           pdf_label="Acreditada"),
    Column("status", "Estatus del alumno", 14, pdf_width=14, pdf_label="Estatus"),
    Column("campus", "Plantel", 18, pdf=False),
    Column("term", "Ciclo escolar", 16, pdf=False),
]


def failed_table(rows: list[dict]) -> list[dict]:
    out = []
    for row in rows:
        shown = dict(row)
        shown["period_number"] = f"{row['period_number']}.º"
        shown["final_grade"] = f"{row['final_grade']:g}" if row["final_grade"] is not None else ""
        shown["passed_later"] = "Sí" if row["passed_later"] else "No"
        shown["status"] = STATUS_LABELS.get(row["status"], row["status"])
        shown["teacher"] = row["teacher"] or "Sin asignar"
        out.append(shown)
    return out

