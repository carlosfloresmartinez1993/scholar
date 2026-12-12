"""Reporte de matrícula: alumnos por estatus, dados de baja e inscritos en un ciclo.

Three lists of one shape (one row per student), so the screen, the totals and the
Excel share the same columns:

- ``estatus``: students in a status (``activo`` by default) with the group they
  are in — or, for those no longer active, the last group they were in.
- ``bajas``: every move to baja temporal/definitiva in a date range, with its
  motivo. It is read from the audit trail, the only place a baja is dated, so a
  student who later came back still shows up for that period.
- ``inscritos``: everyone who had a group in a ciclo, whatever happened to them
  afterwards — split into nuevo ingreso and reinscripción.

Filters by plantel, nivel, carrera, cuatrimestre and grupo apply to the group of
each row. Recognition groups (internal) and «materia en otro grupo» never count.
"""
import re
import uuid
from datetime import date, datetime, time, timedelta

from fastapi import HTTPException
from sqlmodel import select
from sqlmodel.ext.asyncio.session import AsyncSession

from app.models import (
    AuditLog,
    Campus,
    Group,
    GroupEnrollment,
    GroupEnrollmentKind,
    GroupEnrollmentStatus,
    PlanVersion,
    Program,
    Rvoe,
    Student,
    Term,
)
from app.services.academics import internal_group_clause
from app.services.report_export import Column

VIEWS = ("estatus", "bajas", "inscritos")
STATUS_LABELS = {
    "activo": "Activo",
    "baja_temporal": "Baja temporal",
    "baja_definitiva": "Baja definitiva",
    "egresado": "Egresado",
}
SEX_LABELS = {"F": "Mujer", "M": "Hombre"}
_TO_LEAVE = re.compile(r"status: (?:StudentStatus\.)?(\w+) -> (?:StudentStatus\.)?(baja_\w+)")


def _value(v) -> str:
    return v.value if hasattr(v, "value") else str(v)


def _age(birth: date | None, on: date) -> int | None:
    if birth is None:
        return None
    return on.year - birth.year - ((on.month, on.day) < (birth.month, birth.day))


class _Catalog:
    """Plantel, carrera and nivel of each plan version / campus, loaded once."""

    def __init__(self) -> None:
        self.campus: dict[uuid.UUID, str] = {}
        self.plan: dict[uuid.UUID, Program] = {}
        self.terms: dict[uuid.UUID, Term] = {}

    async def load(self, session: AsyncSession) -> "_Catalog":
        self.campus = {c.id: c.name for c in (await session.exec(select(Campus))).all()}
        for plan_id, program in (
            await session.exec(
                select(PlanVersion.id, Program)
                .join(Rvoe, Rvoe.id == PlanVersion.rvoe_id)
                .join(Program, Program.id == Rvoe.program_id)
            )
        ).all():
            self.plan[plan_id] = program
        self.terms = {t.id: t for t in (await session.exec(select(Term))).all()}
        return self


async def _last_groups(session: AsyncSession, student_ids: list) -> dict:
    """student -> (group enrollment, group): the group they are in now, or the last
    one they were in. An active enrollment wins; then the latest ciclo; then the
    highest cuatrimestre (a lower group of the same ciclo is a recursamiento)."""
    if not student_ids:
        return {}
    rows = (
        await session.exec(
            select(GroupEnrollment, Group, Term.start_date)
            .join(Group, Group.id == GroupEnrollment.group_id)
            .join(Term, Term.id == Group.term_id)
            .where(
                GroupEnrollment.student_id.in_(student_ids),  # type: ignore[attr-defined]
                GroupEnrollment.subjects_only == False,  # noqa: E712
                ~internal_group_clause(),
            )
        )
    ).all()
    rows = sorted(
        rows,
        key=lambda r: (r[0].status == GroupEnrollmentStatus.activa, r[2], r[1].period_number,
                       r[0].created_at),
        reverse=True,
    )
    out: dict = {}
    for ge, group, _ in rows:
        out.setdefault(ge.student_id, (ge, group))
    return out


def _keep(group: Group | None, cat: _Catalog, f: dict) -> bool:
    """The row passes the plantel/nivel/carrera/cuatrimestre/grupo filters."""
    if not any(f.values()):
        return True
    if group is None:
        # without a group only the plantel filter can apply — by the student's campus,
        # which the caller already did
        return not any(f[k] for k in ("level", "program_id", "period_number", "group_id"))
    program = cat.plan.get(group.plan_version_id)
    if f["campus_id"] and group.campus_id != f["campus_id"]:
        return False
    if f["group_id"] and group.id != f["group_id"]:
        return False
    if f["period_number"] and group.period_number != f["period_number"]:
        return False
    if f["program_id"] and (program is None or program.id != f["program_id"]):
        return False
    if f["level"] and (program is None or program.level != f["level"]):
        return False
    return True


def _row(student: Student, group: Group | None, cat: _Catalog, today: date) -> dict:
    program = cat.plan.get(group.plan_version_id) if group else None
    term = cat.terms.get(group.term_id) if group else None
    sex = _value(student.sex) if student.sex else None
    return {
        "student_id": str(student.id),
        "enrollment_number": student.enrollment_number,
        "control_number": student.control_number,
        "full_name": student.full_name,
        "curp": student.curp,
        "sex": sex,
        "age": _age(student.birth_date, today),
        "email": student.email,
        "phone": student.phone,
        "campus": cat.campus.get(group.campus_id if group else student.campus_id, ""),
        "level": program.level if program else None,
        "program_id": str(program.id) if program else None,
        "program": program.name if program else None,
        "period_number": group.period_number if group else None,
        "group_id": str(group.id) if group else None,
        "group": group.code if group else None,
        "term": term.name if term else None,
        "status": _value(student.status),
    }


async def matricula_report(
    session: AsyncSession,
    scope: list[uuid.UUID] | None,
    *,
    view: str = "estatus",
    status: str | None = "activo",
    term_id: uuid.UUID | None = None,
    date_from: date | None = None,
    date_to: date | None = None,
    campus_id: uuid.UUID | None = None,
    level: str | None = None,
    program_id: uuid.UUID | None = None,
    period_number: int | None = None,
    group_id: uuid.UUID | None = None,
) -> list[dict]:
    if view not in VIEWS:
        raise HTTPException(status_code=422, detail="Reporte desconocido")
    filters = {"campus_id": campus_id, "level": level, "program_id": program_id,
               "period_number": period_number, "group_id": group_id}
    cat = await _Catalog().load(session)
    today = date.today()

    def in_scope(campus: uuid.UUID) -> bool:
        return scope is None or campus in scope

    if view == "inscritos":
        if term_id is None:
            raise HTTPException(status_code=422, detail="Elige el ciclo escolar")
        if await session.get(Term, term_id) is None:
            raise HTTPException(status_code=404, detail="Ciclo no encontrado")
        found = (
            await session.exec(
                select(Student, GroupEnrollment, Group)
                .join(GroupEnrollment, GroupEnrollment.student_id == Student.id)
                .join(Group, Group.id == GroupEnrollment.group_id)
                .where(
                    Group.term_id == term_id,
                    GroupEnrollment.subjects_only == False,  # noqa: E712
                    ~internal_group_clause(),
                )
            )
        ).all()
        # one row per student: the highest cuatrimestre (a lower one is a recursamiento)
        best: dict = {}
        for student, ge, group in found:
            prev = best.get(student.id)
            if prev is None or group.period_number > prev[2].period_number:
                best[student.id] = (student, ge, group)
        rows = []
        for student, ge, group in best.values():
            if not in_scope(group.campus_id) or not _keep(group, cat, filters):
                continue
            row = _row(student, group, cat, today)
            row["kind"] = ("nuevo_ingreso" if ge.kind == GroupEnrollmentKind.inscripcion
                           else "reinscripcion")
            row["enrollment_status"] = _value(ge.status)
            rows.append(row)
        return sorted(rows, key=lambda r: r["full_name"])

    if view == "bajas":
        query = select(AuditLog).where(
            AuditLog.action == "student.updated",
            AuditLog.entity == "student",
            AuditLog.detail.contains("-> "),  # type: ignore[union-attr]
        )
        if date_from:
            query = query.where(AuditLog.created_at >= datetime.combine(date_from, time.min))
        if date_to:
            query = query.where(
                AuditLog.created_at < datetime.combine(date_to + timedelta(days=1), time.min)
            )
        leaves = []
        for log in (await session.exec(query.order_by(AuditLog.created_at))).all():  # type: ignore[arg-type]
            m = _TO_LEAVE.search(log.detail or "")
            if not m or m.group(1) == m.group(2):
                continue
            try:
                leaves.append((uuid.UUID(log.entity_id or ""), log, m.group(2)))
            except ValueError:
                continue
        students = {
            s.id: s for s in (
                await session.exec(
                    select(Student).where(
                        Student.id.in_({sid for sid, _, _ in leaves})  # type: ignore[attr-defined]
                    )
                )
            ).all()
        } if leaves else {}
        last = await _last_groups(session, list(students))
        rows = []
        for sid, log, kind in leaves:
            student = students.get(sid)
            if student is None or not in_scope(student.campus_id):
                continue
            if campus_id and student.campus_id != campus_id:
                continue
            group = last.get(sid, (None, None))[1]
            if not _keep(group, cat, {**filters, "campus_id": None}):
                continue
            row = _row(student, group, cat, today)
            parts = (log.detail or "").split(" — motivo: ", 1)
            row["leave_date"] = log.created_at.date().isoformat()
            row["leave_kind"] = kind
            row["reason"] = parts[1].strip() if len(parts) == 2 else ""
            row["actor"] = log.actor
            rows.append(row)
        return sorted(rows, key=lambda r: (r["leave_date"], r["full_name"]), reverse=True)

    # estatus
    query = select(Student)
    if scope is not None:
        query = query.where(Student.campus_id.in_(scope))  # type: ignore[attr-defined]
    if campus_id:
        query = query.where(Student.campus_id == campus_id)
    if status:
        if status not in STATUS_LABELS:
            raise HTTPException(status_code=422, detail="Estatus desconocido")
        query = query.where(Student.status == status)
    students = (await session.exec(query)).all()
    last = await _last_groups(session, [s.id for s in students])
    rows = []
    for student in students:
        group = last.get(student.id, (None, None))[1]
        # the plantel filter already went by the student's campus
        if not _keep(group, cat, {**filters, "campus_id": None}):
            continue
        rows.append(_row(student, group, cat, today))
    return sorted(rows, key=lambda r: r["full_name"])


# --- Excel / PDF --------------------------------------------------------------

_COLUMNS = [
    Column("enrollment_number", "Matrícula", 13, pdf_width=17),
    Column("control_number", "Número de control", 14, pdf_width=15, pdf_label="No. control"),
    Column("full_name", "Nombre", 34, pdf_width=34),
    Column("curp", "CURP", 20, pdf=False),
    Column("sex", "Sexo", 8, pdf_width=9),
    Column("age", "Edad", 6, align="C", pdf_width=8),
    Column("campus", "Plantel", 18, pdf_width=18),
    Column("level", "Nivel", 14, pdf=False),
    Column("program", "Carrera", 32, pdf_width=30),
    Column("period_number", "Cuatrimestre", 10, align="C", pdf_width=8, pdf_label="Cuatr."),
    Column("group", "Grupo", 10, pdf_width=11),
    Column("term", "Ciclo escolar", 16, pdf=False),
    Column("status", "Estatus actual", 14, pdf_width=16),
    Column("email", "Correo", 28, pdf=False),
    Column("phone", "Teléfono", 14, pdf=False),
]
_EXTRA = {
    "inscritos": [Column("kind", "Tipo", 14, pdf_width=16),
                  Column("enrollment_status", "Situación en el grupo", 16, pdf_width=16,
                         pdf_label="En el grupo")],
    "bajas": [Column("leave_date", "Fecha de baja", 11, pdf_width=14, pdf_label="Fecha"),
              Column("leave_kind", "Tipo de baja", 14, pdf_width=16, pdf_label="Baja"),
              Column("reason", "Motivo", 40, pdf_width=34),
              Column("actor", "Registró", 24, pdf=False)],
}
# the PDF of the bajas has no room for everything: the motivo matters more
_BAJAS_PDF_HIDDEN = {"sex", "age", "campus"}
_VALUE_LABELS = {
    "sex": SEX_LABELS,
    "status": STATUS_LABELS,
    "leave_kind": STATUS_LABELS,
    "kind": {"nuevo_ingreso": "Nuevo ingreso", "reinscripcion": "Reinscripción"},
    "enrollment_status": {"activa": "Inscrito", "baja": "Salió del grupo"},
}


def matricula_table(rows: list[dict], view: str,
                    level_labels: dict[str, str]) -> tuple[list[Column], list[dict]]:
    """The columns of the view and its rows as they read (labels, dd/mm/aaaa)."""
    columns = _COLUMNS + _EXTRA.get(view, [])
    if view == "bajas":
        columns = [Column(**{**c.__dict__, "pdf": False}) if c.key in _BAJAS_PDF_HIDDEN else c
                   for c in columns]
    out = []
    for row in rows:
        shown = dict(row)
        if row.get("level"):
            shown["level"] = level_labels.get(row["level"], row["level"])
        if row.get("leave_date"):
            shown["leave_date"] = date.fromisoformat(row["leave_date"]).strftime("%d/%m/%Y")
        if row.get("period_number"):
            shown["period_number"] = f"{row['period_number']}.º"
        for key, labels in _VALUE_LABELS.items():
            if row.get(key):
                shown[key] = labels.get(row[key], row[key])
        out.append(shown)
    return columns, out
