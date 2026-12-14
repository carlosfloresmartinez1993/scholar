"""Catálogo de reportes: each report declares its columns, the parameters it asks
(ciclo, fechas, grupo, mínimo) and how its rows are built. The screen, the filters,
the Excel and the PDF all come from that one declaration (GET /reports/r/<id>).

Rows are dicts of ready-to-show values (numbers stay numbers so Excel can add
them up). A row that is about a student carries ``student_id`` so the screen can
open their ficha.
"""
import uuid
from collections import defaultdict
from dataclasses import dataclass
from datetime import date, datetime
from typing import Awaitable, Callable

from fastapi import HTTPException
from sqlmodel import func, select
from sqlmodel.ext.asyncio.session import AsyncSession

from app.models import (
    AttendanceRecord,
    AuditLog,
    Charge,
    ChargeStatus,
    ClassSession,
    DocumentRequirement,
    Group,
    GroupEnrollment,
    GroupEnrollmentKind,
    GroupEnrollmentStatus,
    GroupSubject,
    IssuedDocument,
    Payment,
    PlanChange,
    PlanSubject,
    PlanVersion,
    Program,
    Rvoe,
    Scholarship,
    Student,
    StudentDocument,
    StudentPlanEnrollment,
    StudentStatusChange,
    SubjectEnrollment,
    SubjectEnrollmentStatus,
    Term,
    User,
)
from app.models.grades import GradeActa
from app.services import treasury
from app.services.academics import internal_group_clause
from app.services.enrollment_report import STATUS_LABELS, _Catalog, _last_groups
from app.services.report_export import Column
from app.core.clock import day_end_utc, day_start_utc, local_date, local_today


@dataclass
class ReportQuery:
    term_id: uuid.UUID | None = None
    date_from: date | None = None
    date_to: date | None = None
    group_id: uuid.UUID | None = None
    threshold: float | None = None


@dataclass
class ReportResult:
    rows: list[dict]
    columns: list[Column] | None = None  # only when they depend on the data
    subtitle: str = ""


Builder = Callable[[AsyncSession, list | None, ReportQuery], Awaitable[ReportResult]]


@dataclass
class ReportSpec:
    id: str
    title: str
    columns: list[Column]
    build: Builder
    # what the screen asks before showing it: term (optional), term! (required),
    # dates, group! (required, of the chosen term), threshold
    params: tuple[str, ...] = ()
    threshold_label: str = ""
    threshold_default: float | None = None
    permission: str | None = None  # a view permission on top of «reportes»
    count_label: str = "registros"


REPORTS: dict[str, ReportSpec] = {}


def report(spec: ReportSpec) -> ReportSpec:
    REPORTS[spec.id] = spec
    return spec


# --- shared pieces ------------------------------------------------------------

SEX = {"F": "Mujer", "M": "Hombre"}
KIND_LABELS = {
    "constancia_estudios": "Constancia de estudios",
    "constancia_no_adeudo": "Constancia de no adeudo",
    "carta_pasante": "Carta de pasante",
    "kardex": "Kárdex",
    "certificado_parcial": "Certificado parcial",
    "certificado_total": "Certificado total",
}
METHOD_LABELS = {"efectivo": "Efectivo", "transferencia": "Transferencia",
                 "deposito": "Depósito", "tarjeta": "Tarjeta"}


def _v(x) -> str:
    return x.value if hasattr(x, "value") else str(x)


def _in_range(column, q: ReportQuery):
    conds = []
    if q.date_from:
        conds.append(column >= day_start_utc(q.date_from))
    if q.date_to:
        conds.append(column < day_end_utc(q.date_to))
    return conds


def _fmt_date(d) -> str:
    if d is None:
        return ""
    if isinstance(d, datetime):  # a record in UTC: its day in Ensenada
        d = local_date(d)
    return d.strftime("%d/%m/%Y")


def _require_term(q: ReportQuery) -> uuid.UUID:
    if q.term_id is None:
        raise HTTPException(status_code=422, detail="Elige el ciclo escolar")
    return q.term_id


def _user_name(u: User | None) -> str:
    return (u.display_name or u.full_name) if u else ""


async def _users(session) -> dict:
    return {u.id: u for u in (await session.exec(select(User))).all()}


def _where(group: Group | None, cat: _Catalog) -> dict:
    """Carrera, cuatrimestre, grupo and plantel of a group, as shown."""
    program = cat.plan.get(group.plan_version_id) if group else None
    term = cat.terms.get(group.term_id) if group else None
    return {
        "program": program.name if program else "",
        "level": program.level if program else "",
        "period": f"{group.period_number}.º" if group else "",
        "group": group.code if group else "",
        "campus": cat.campus.get(group.campus_id, "") if group else "",
        "term": term.name if term else "",
    }


def _student(s: Student) -> dict:
    return {"student_id": str(s.id), "enrollment_number": s.enrollment_number,
            "control_number": s.control_number or "", "full_name": s.full_name}


def _scoped(scope, campus_id) -> bool:
    return scope is None or campus_id in scope


async def _term_groups(session, scope, term_id) -> list[Group]:
    query = select(Group).where(Group.term_id == term_id, ~internal_group_clause())
    if scope is not None:
        query = query.where(Group.campus_id.in_(scope))  # type: ignore[attr-defined]
    return list((await session.exec(query)).all())


async def _term_subjects(session, scope, term_id):
    """(GroupSubject, Group, PlanSubject) of every group of the ciclo."""
    query = (
        select(GroupSubject, Group, PlanSubject)
        .join(Group, Group.id == GroupSubject.group_id)
        .join(PlanSubject, PlanSubject.id == GroupSubject.plan_subject_id)
        .where(Group.term_id == term_id, ~internal_group_clause())
    )
    if scope is not None:
        query = query.where(Group.campus_id.in_(scope))  # type: ignore[attr-defined]
    return (await session.exec(query)).all()


# common columns
C_MAT = Column("enrollment_number", "Matrícula", 13, pdf_width=16)
C_CTRL = Column("control_number", "Número de control", 14, pdf=False)
C_NAME = Column("full_name", "Nombre", 32, pdf_width=32)
C_PROGRAM = Column("program", "Carrera", 30, pdf_width=28, filter=True)
C_PERIOD = Column("period", "Cuatrimestre", 10, align="C", pdf_width=8, pdf_label="Cuatr.",
                  filter=True)
C_GROUP = Column("group", "Grupo", 10, pdf_width=11, filter=True)
C_CAMPUS = Column("campus", "Plantel", 18, pdf_width=16, filter=True)
C_SUBJECT = Column("subject", "Materia", 32, pdf_width=30, filter=True)
C_TEACHER = Column("teacher", "Profesor", 26, pdf_width=24, filter=True)


# --- Calificaciones -------------------------------------------------------------

async def _riesgo(session, scope, q: ReportQuery) -> ReportResult:
    minimum = int(q.threshold or 2)
    failed = (
        await session.exec(
            select(SubjectEnrollment, GroupSubject, PlanSubject)
            .join(GroupSubject, GroupSubject.id == SubjectEnrollment.group_subject_id)
            .join(PlanSubject, PlanSubject.id == GroupSubject.plan_subject_id)
            .join(Group, Group.id == GroupSubject.group_id)
            .where(SubjectEnrollment.status == SubjectEnrollmentStatus.reprobada,
                   ~internal_group_clause())
        )
    ).all()
    passed = set(
        (await session.exec(
            select(SubjectEnrollment.student_id, GroupSubject.plan_subject_id)
            .join(GroupSubject, GroupSubject.id == SubjectEnrollment.group_subject_id)
            .where(SubjectEnrollment.status == SubjectEnrollmentStatus.aprobada)
        )).all()
    )
    owed: dict = defaultdict(dict)  # student -> plan subject -> name
    for se, _gs, ps in failed:
        if (se.student_id, ps.id) not in passed:
            owed[se.student_id][ps.id] = ps.name
    ids = [sid for sid, subjects in owed.items() if len(subjects) >= minimum]
    if not ids:
        return ReportResult([])
    students = (await session.exec(select(Student).where(
        Student.id.in_(ids), Student.status == "activo"))).all()  # type: ignore[attr-defined]
    cat = await _Catalog().load(session)
    last = await _last_groups(session, [s.id for s in students])
    rows = []
    for s in students:
        if not _scoped(scope, s.campus_id):
            continue
        group = last.get(s.id, (None, None))[1]
        subjects = sorted(owed[s.id].values())
        rows.append({**_student(s), **_where(group, cat), "count": len(subjects),
                     "subjects": ", ".join(subjects)})
    rows.sort(key=lambda r: (-r["count"], r["full_name"]))
    return ReportResult(rows)


report(ReportSpec(
    "riesgo", "Alumnos en riesgo",
    [C_MAT, C_NAME, C_PROGRAM, C_PERIOD, C_GROUP,
     Column("count", "Materias que debe", 10, align="C", pdf_width=9, pdf_label="Debe", fmt="number"),
     Column("subjects", "Materias reprobadas sin acreditar", 50, pdf_width=50)],
    _riesgo, params=("threshold",), threshold_label="Mínimo de materias que debe",
    threshold_default=2, count_label="alumnos",
))


async def _actas(session, scope, q: ReportQuery) -> ReportResult:
    term_id = _require_term(q)
    cat = await _Catalog().load(session)
    users = await _users(session)
    subjects = await _term_subjects(session, scope, term_id)
    counts: dict = defaultdict(lambda: defaultdict(int))
    for gs_id, status in (
        await session.exec(
            select(SubjectEnrollment.group_subject_id, SubjectEnrollment.status).where(
                SubjectEnrollment.group_subject_id.in_([gs.id for gs, *_ in subjects])  # type: ignore[attr-defined]
            )
        )
    ).all() if subjects else []:
        counts[gs_id][_v(status)] += 1
    actas = {
        a.group_subject_id: a for a in (
            await session.exec(select(GradeActa).where(
                GradeActa.group_subject_id.in_([gs.id for gs, *_ in subjects])))  # type: ignore[attr-defined]
        ).all()
    } if subjects else {}
    rows = []
    for gs, group, ps in subjects:
        c = counts[gs.id]
        enrolled = c["cursando"] + c["aprobada"] + c["reprobada"]
        if not enrolled:
            continue
        acta = actas.get(gs.id)
        missing = c["cursando"]
        if not missing and acta:
            continue
        rows.append({
            **_where(group, cat), "subject": ps.name,
            "teacher": _user_name(users.get(gs.teacher_user_id)) or "Sin asignar",
            "enrolled": enrolled, "graded": c["aprobada"] + c["reprobada"], "missing": missing,
            "state": ("Faltan calificaciones" if missing else "Falta generar el acta"),
        })
    rows.sort(key=lambda r: (r["program"], r["group"], r["subject"]))
    return ReportResult(rows)


report(ReportSpec(
    "actas-pendientes", "Actas pendientes",
    [C_PROGRAM, C_PERIOD, C_GROUP, C_SUBJECT, C_TEACHER,
     Column("enrolled", "Inscritos", 9, align="C", pdf_width=8, fmt="number"),
     Column("graded", "Con calificación final", 12, align="C", pdf_width=10,
            pdf_label="Calificados", fmt="number"),
     Column("missing", "Sin calificación final", 12, align="C", pdf_width=10,
            pdf_label="Sin calif.", fmt="number"),
     Column("state", "Qué falta", 22, pdf_width=20, filter=True)],
    _actas, params=("term!",), count_label="materias",
))


async def _final_grades(session, scope, term_id):
    query = (
        select(SubjectEnrollment, Group)
        .join(GroupSubject, GroupSubject.id == SubjectEnrollment.group_subject_id)
        .join(Group, Group.id == GroupSubject.group_id)
        .where(
            SubjectEnrollment.status.in_(  # type: ignore[attr-defined]
                [SubjectEnrollmentStatus.aprobada, SubjectEnrollmentStatus.reprobada]),
            SubjectEnrollment.final_grade.is_not(None),  # type: ignore[union-attr]
            ~internal_group_clause(),
        )
    )
    if term_id:
        query = query.where(Group.term_id == term_id)
    if scope is not None:
        query = query.where(Group.campus_id.in_(scope))  # type: ignore[attr-defined]
    return (await session.exec(query)).all()


async def _promedios(session, scope, q: ReportQuery) -> ReportResult:
    graded = await _final_grades(session, scope, q.term_id)
    per: dict = defaultdict(list)
    failed: dict = defaultdict(int)
    for se, _g in graded:
        per[se.student_id].append(se.final_grade)
        if se.status == SubjectEnrollmentStatus.reprobada:
            failed[se.student_id] += 1
    if not per:
        return ReportResult([])
    students = (await session.exec(select(Student).where(Student.id.in_(list(per))))).all()  # type: ignore[attr-defined]
    cat = await _Catalog().load(session)
    last = await _last_groups(session, list(per))
    rows = []
    for s in students:
        grades = per[s.id]
        group = last.get(s.id, (None, None))[1]
        rows.append({**_student(s), **_where(group, cat), "subjects": len(grades),
                     "failed": failed[s.id], "average": round(sum(grades) / len(grades), 2),
                     "status": STATUS_LABELS.get(_v(s.status), _v(s.status))})
    rows.sort(key=lambda r: (-r["average"], r["full_name"]))
    for i, r in enumerate(rows, start=1):
        r["rank"] = i
    return ReportResult(rows)


report(ReportSpec(
    "promedios", "Promedios y cuadro de honor",
    [Column("rank", "Lugar", 6, align="C", pdf_width=6, fmt="number"),
     C_MAT, C_NAME, C_PROGRAM, C_PERIOD, C_GROUP,
     Column("subjects", "Materias evaluadas", 10, align="C", pdf_width=9, pdf_label="Materias",
            fmt="number"),
     Column("failed", "Reprobadas", 10, align="C", pdf_width=9, fmt="number"),
     Column("average", "Promedio", 9, align="C", pdf_width=9, fmt="number"),
     Column("status", "Estatus", 14, pdf_width=13, filter=True)],
    _promedios, params=("term",), count_label="alumnos",
))


async def _concentrado(session, scope, q: ReportQuery) -> ReportResult:
    if q.group_id is None:
        raise HTTPException(status_code=422, detail="Elige el grupo")
    group = await session.get(Group, q.group_id)
    if group is None or not _scoped(scope, group.campus_id):
        raise HTTPException(status_code=404, detail="Grupo no encontrado")
    subjects = (await session.exec(
        select(GroupSubject, PlanSubject)
        .join(PlanSubject, PlanSubject.id == GroupSubject.plan_subject_id)
        .where(GroupSubject.group_id == group.id)
        .order_by(PlanSubject.code)
    )).all()
    columns = [Column("n", "No.", 5, align="C", pdf_width=5), C_MAT,
               Column("full_name", "Nombre", 32, pdf_width=30)]
    for gs, ps in subjects:
        columns.append(Column(f"s_{gs.id}", f"{ps.name} ({ps.code})", 12, align="C",
                              pdf_width=9, pdf_label=ps.code))
    columns.append(Column("average", "Promedio", 9, align="C", pdf_width=8, pdf_label="Prom."))
    enrolled = (await session.exec(
        select(Student, GroupEnrollment)
        .join(GroupEnrollment, GroupEnrollment.student_id == Student.id)
        .where(GroupEnrollment.group_id == group.id)
        .order_by(Student.full_name)
    )).all()
    grades = {
        (se.student_id, se.group_subject_id): se for se in (
            await session.exec(select(SubjectEnrollment).where(
                SubjectEnrollment.group_subject_id.in_([gs.id for gs, _ in subjects])))  # type: ignore[attr-defined]
        ).all()
    } if subjects else {}
    rows = []
    for i, (s, ge) in enumerate(enrolled, start=1):
        row = {"n": i, **_student(s)}
        if ge.status == GroupEnrollmentStatus.baja:
            row["full_name"] += " (salió del grupo)"
        finals = []
        for gs, _ps in subjects:
            se = grades.get((s.id, gs.id))
            if se is None:
                value = ""
            elif se.status == SubjectEnrollmentStatus.baja:
                value = "Baja"
            elif se.final_grade is None:
                value = "Cursando"
            else:
                value = f"{se.final_grade:g}"
                finals.append(se.final_grade)
            row[f"s_{gs.id}"] = value
        row["average"] = round(sum(finals) / len(finals), 2) if finals else ""
        rows.append(row)
    cat = await _Catalog().load(session)
    where = _where(group, cat)
    return ReportResult(rows, columns,
                        f"Grupo {group.code} · {where['program']}")


report(ReportSpec(
    "concentrado", "Concentrado de calificaciones por grupo", [], _concentrado,
    params=("term!", "group!"), count_label="alumnos",
))


# --- Expedientes ---------------------------------------------------------------

_FIELDS = [
    ("control_number", "Número de control"), ("photo_path", "Fotografía"), ("email", "Correo"),
    ("phone", "Teléfono móvil"), ("sex", "Sexo"), ("birth_date", "Fecha de nacimiento"),
    ("birth_state", "Estado de nacimiento"), ("street", "Calle"),
    ("previous_school", "Escuela de procedencia"),
]


async def _expedientes(session, scope, q: ReportQuery) -> ReportResult:
    query = select(Student).where(Student.status == "activo")
    if scope is not None:
        query = query.where(Student.campus_id.in_(scope))  # type: ignore[attr-defined]
    students = (await session.exec(query)).all()
    cat = await _Catalog().load(session)
    last = await _last_groups(session, [s.id for s in students])
    requirements = (await session.exec(select(DocumentRequirement).where(
        DocumentRequirement.is_active == True, DocumentRequirement.required == True))).all()  # noqa: E712
    delivered = set(
        (await session.exec(
            select(StudentDocument.student_id, StudentDocument.requirement_id)
            .where(StudentDocument.status != "rechazado")
        )).all()
    )
    rows = []
    for s in students:
        group = last.get(s.id, (None, None))[1]
        where = _where(group, cat)
        missing = [label for attr, label in _FIELDS if not getattr(s, attr)]
        for req in requirements:
            if req.level and req.level != where["level"]:
                continue
            if req.admission_type and _v(req.admission_type) != _v(s.admission_type):
                continue
            if (s.id, req.id) not in delivered:
                missing.append(f"Documento: {req.name}")
        for label in missing:
            rows.append({**_student(s), **where, "missing": label})
    rows.sort(key=lambda r: (r["full_name"], r["missing"]))
    return ReportResult(rows)


report(ReportSpec(
    "expedientes", "Expedientes incompletos",
    [C_MAT, C_NAME, C_PROGRAM, C_PERIOD, C_GROUP,
     Column("missing", "Dato o documento que falta", 34, pdf_width=34, filter=True)],
    _expedientes,
))


# --- Alumnos y movimientos --------------------------------------------------------

async def _term_enrollments(session, scope, term_id):
    """(Student, GroupEnrollment, Group) of the ciclo, one per student (highest cuatr.)."""
    found = (await session.exec(
        select(Student, GroupEnrollment, Group)
        .join(GroupEnrollment, GroupEnrollment.student_id == Student.id)
        .join(Group, Group.id == GroupEnrollment.group_id)
        .where(Group.term_id == term_id, GroupEnrollment.subjects_only == False,  # noqa: E712
               ~internal_group_clause())
    )).all()
    best: dict = {}
    for s, ge, g in found:
        if not _scoped(scope, g.campus_id):
            continue
        if s.id not in best or g.period_number > best[s.id][2].period_number:
            best[s.id] = (s, ge, g)
    return list(best.values())


async def _altas(session, scope, q: ReportQuery) -> ReportResult:
    term_id = _require_term(q)
    cat = await _Catalog().load(session)
    rows = []
    for s, ge, g in await _term_enrollments(session, scope, term_id):
        if ge.kind != GroupEnrollmentKind.inscripcion:
            continue
        rows.append({**_student(s), **_where(g, cat), "sex": SEX.get(_v(s.sex), "") if s.sex else "",
                     "date": _fmt_date(ge.created_at),
                     "status": STATUS_LABELS.get(_v(s.status), _v(s.status))})
    rows.sort(key=lambda r: (r["program"], r["group"], r["full_name"]))
    return ReportResult(rows)


report(ReportSpec(
    "altas", "Nuevo ingreso",
    [C_MAT, C_NAME, Column("sex", "Sexo", 8, pdf_width=8, filter=True), C_PROGRAM, C_PERIOD,
     C_GROUP, C_CAMPUS, Column("date", "Fecha de inscripción", 12, pdf_width=11, pdf_label="Inscrito"),
     Column("status", "Estatus actual", 14, pdf_width=13, filter=True)],
    _altas, params=("term!",), count_label="alumnos",
))


async def _reingresos(session, scope, q: ReportQuery) -> ReportResult:
    changes = (await session.exec(
        select(StudentStatusChange).where(
            StudentStatusChange.to_status == "activo",
            StudentStatusChange.from_status.in_(["baja_temporal", "baja_definitiva"]),  # type: ignore[attr-defined]
            *_in_range(StudentStatusChange.changed_at, q))
        .order_by(StudentStatusChange.changed_at.desc())  # type: ignore[attr-defined]
    )).all()
    if not changes:
        return ReportResult([])
    students = {s.id: s for s in (await session.exec(
        select(Student).where(Student.id.in_({c.student_id for c in changes})))).all()}  # type: ignore[attr-defined]
    cat = await _Catalog().load(session)
    last = await _last_groups(session, list(students))
    rows = []
    for c in changes:
        s = students.get(c.student_id)
        if s is None or not _scoped(scope, s.campus_id):
            continue
        detail = " · ".join(p for p in (c.detail, c.reason) if p)
        rows.append({**_student(s), **_where(last.get(s.id, (None, None))[1], cat),
                     "date": _fmt_date(c.changed_at),
                     "from": STATUS_LABELS.get(c.from_status, c.from_status),
                     "detail": detail, "actor": c.changed_by})
    return ReportResult(rows)


report(ReportSpec(
    "reingresos", "Reingresos",
    [Column("date", "Fecha", 11, pdf_width=11), C_MAT, C_NAME, C_PROGRAM, C_PERIOD, C_GROUP,
     Column("from", "Regresó de", 14, pdf_width=13, filter=True),
     Column("detail", "Detalle", 34, pdf_width=30), Column("actor", "Registró", 24, pdf=False)],
    _reingresos, params=("dates",), count_label="reingresos",
))


async def _reinscripcion(session, scope, q: ReportQuery) -> ReportResult:
    term_id = _require_term(q)
    target = await session.get(Term, term_id)
    if target is None:
        raise HTTPException(status_code=404, detail="Ciclo no encontrado")
    terms_with_groups = set((await session.exec(select(Group.term_id))).all())
    previous = (await session.exec(
        select(Term).where(Term.start_date < target.start_date, Term.id.in_(terms_with_groups))  # type: ignore[attr-defined]
        .order_by(Term.start_date.desc())  # type: ignore[attr-defined]
    )).first()
    if previous is None:
        return ReportResult([], subtitle="No hay un ciclo anterior con grupos")
    cat = await _Catalog().load(session)
    now = {s.id: g for s, _ge, g in await _term_enrollments(session, scope, term_id)}
    rows = []
    for s, ge, g in await _term_enrollments(session, scope, previous.id):
        if _v(s.status) == "egresado":
            continue
        new = now.get(s.id)
        rows.append({**_student(s), **_where(g, cat),
                     "done": "Sí" if new else "No", "new_group": new.code if new else "",
                     "status": STATUS_LABELS.get(_v(s.status), _v(s.status))})
    rows.sort(key=lambda r: (r["done"], r["program"], r["group"], r["full_name"]))
    return ReportResult(rows, subtitle=f"Alumnos del ciclo {previous.name} y si ya se inscribieron "
                                       f"en {target.name}")


report(ReportSpec(
    "reinscripcion", "Reinscritos y no reinscritos",
    [C_MAT, C_NAME, C_PROGRAM, Column("period", "Cuatrimestre anterior", 10, align="C",
                                      pdf_width=8, pdf_label="Cuatr.", filter=True),
     Column("group", "Grupo anterior", 10, pdf_width=11, pdf_label="Grupo ant.", filter=True),
     Column("done", "¿Ya se reinscribió?", 12, align="C", pdf_width=11, pdf_label="Reinscrito",
            filter=True),
     Column("new_group", "Grupo nuevo", 10, pdf_width=11),
     Column("status", "Estatus", 14, pdf_width=13, filter=True)],
    _reinscripcion, params=("term!",), count_label="alumnos",
))


async def _plans_with_start(session, students: list[Student]):
    """student -> (program of their first plan, generación, its start date). The
    generación is the one saved on the student; lacking it, the ciclo their first
    plan started."""
    out: dict = {}
    if not students:
        return out
    generations = {s.id: s.generation_term_id for s in students if s.generation_term_id}
    terms = {t.id: t for t in (await session.exec(
        select(Term).where(Term.id.in_(set(generations.values()))))).all()} if generations else {}  # type: ignore[attr-defined]
    ids = [s.id for s in students]
    rows = (await session.exec(
        select(StudentPlanEnrollment, Program, Term)
        .join(PlanVersion, PlanVersion.id == StudentPlanEnrollment.plan_version_id)
        .join(Rvoe, Rvoe.id == PlanVersion.rvoe_id)
        .join(Program, Program.id == Rvoe.program_id)
        .join(Term, Term.id == StudentPlanEnrollment.start_term_id)
        .where(StudentPlanEnrollment.student_id.in_(ids))  # type: ignore[attr-defined]
        .order_by(Term.start_date)
    )).all()
    for pe, program, term in rows:
        if pe.student_id in out:
            continue
        own = terms.get(generations.get(pe.student_id))
        start = own or term
        out[pe.student_id] = (program.name, start.name, start.start_date)
    return out


async def _egresados(session, scope, q: ReportQuery) -> ReportResult:
    query = select(Student).where(Student.status == "egresado")
    if scope is not None:
        query = query.where(Student.campus_id.in_(scope))  # type: ignore[attr-defined]
    students = (await session.exec(query)).all()
    plans = await _plans_with_start(session, students)
    cat = await _Catalog().load(session)
    rows = []
    for s in students:
        program, generation, _start = plans.get(s.id, ("", "", None))
        rows.append({**_student(s), "program": program, "generation": generation,
                     "campus": cat.campus.get(s.campus_id, ""), "email": s.email,
                     "phone": s.phone})
    rows.sort(key=lambda r: (r["generation"], r["program"], r["full_name"]))
    return ReportResult(rows)


report(ReportSpec(
    "egresados", "Egresados por generación",
    [C_MAT, C_NAME, C_PROGRAM, Column("generation", "Generación (ciclo de ingreso)", 18,
                                      pdf_width=16, pdf_label="Generación", filter=True),
     C_CAMPUS, Column("email", "Correo", 28, pdf_width=24), Column("phone", "Teléfono", 14,
                                                                      pdf_width=12)],
    _egresados, count_label="egresados",
))


async def _desercion(session, scope, q: ReportQuery) -> ReportResult:
    query = select(Student)
    if scope is not None:
        query = query.where(Student.campus_id.in_(scope))  # type: ignore[attr-defined]
    students = (await session.exec(query)).all()
    plans = await _plans_with_start(session, students)
    agg: dict = {}
    for s in students:
        if s.id not in plans:
            continue
        program, generation, start = plans[s.id]
        key = (program, generation)
        a = agg.setdefault(key, {"program": program, "generation": generation, "start": start,
                                 "total": 0, "activo": 0, "baja": 0, "egresado": 0})
        a["total"] += 1
        status = _v(s.status)
        key_ = "baja" if status.startswith("baja") else status
        a[key_] = a.get(key_, 0) + 1
    rows = []
    for a in agg.values():
        kept = a["activo"] + a["egresado"]
        a["retention"] = round(100 * kept / a["total"], 1) if a["total"] else 0
        a["dropout"] = round(100 * a["baja"] / a["total"], 1) \
            if a["total"] else 0
        rows.append(a)
    rows.sort(key=lambda r: (r["start"], r["program"]))
    for r in rows:
        r.pop("start")
    return ReportResult(rows)


report(ReportSpec(
    "desercion", "Deserción y retención por generación",
    [C_PROGRAM, Column("generation", "Generación", 16, pdf_width=16, filter=True),
     Column("total", "Ingresaron", 10, align="C", fmt="number"),
     Column("activo", "Siguen activos", 10, align="C", pdf_label="Activos", fmt="number"),
     Column("baja", "Bajas", 10, align="C", fmt="number"),
     Column("egresado", "Egresados", 10, align="C", fmt="number"),
     Column("retention", "Retención", 10, align="C", fmt="pct"),
     Column("dropout", "Deserción", 10, align="C", fmt="pct")],
    _desercion, count_label="generaciones",
))


async def _cambios(session, scope, q: ReportQuery) -> ReportResult:
    cat = await _Catalog().load(session)
    events = []
    plan_names: dict = {}
    for pe, plan, program in (await session.exec(
        select(StudentPlanEnrollment, PlanVersion, Program)
        .join(PlanVersion, PlanVersion.id == StudentPlanEnrollment.plan_version_id)
        .join(Rvoe, Rvoe.id == PlanVersion.rvoe_id)
        .join(Program, Program.id == Rvoe.program_id)
    )).all():
        plan_names[pe.id] = f"{program.name} (plan {plan.version_label})"
    for change in (await session.exec(
        select(PlanChange).where(PlanChange.reverted_at.is_(None),  # type: ignore[union-attr]
                                 *_in_range(PlanChange.created_at, q))
    )).all():
        events.append((change.student_id, change.created_at, "Cambio de RVOE o carrera",
                       f"{plan_names.get(change.from_plan_enrollment_id, '?')} → "
                       f"{plan_names.get(change.to_plan_enrollment_id, '?')}", change.changed_by))
    moves = (await session.exec(
        select(AuditLog).where(AuditLog.action == "group_enrollment.group_changed",
                               *_in_range(AuditLog.created_at, q))
    )).all()
    ge_ids = set()
    for log in moves:
        try:
            ge_ids.add(uuid.UUID(log.entity_id or ""))
        except ValueError:
            pass
    owners = {ge.id: ge.student_id for ge in (await session.exec(
        select(GroupEnrollment).where(GroupEnrollment.id.in_(ge_ids)))).all()} if ge_ids else {}  # type: ignore[attr-defined]
    for log in moves:
        try:
            sid = owners.get(uuid.UUID(log.entity_id or ""))
        except ValueError:
            sid = None
        if sid:
            events.append((sid, log.created_at, "Cambio de grupo", log.detail or "", log.actor))
    if not events:
        return ReportResult([])
    students = {s.id: s for s in (await session.exec(
        select(Student).where(Student.id.in_({e[0] for e in events})))).all()}  # type: ignore[attr-defined]
    rows = []
    for sid, when, kind, detail, actor in sorted(events, key=lambda e: e[1], reverse=True):
        s = students.get(sid)
        if s is None or not _scoped(scope, s.campus_id):
            continue
        rows.append({"date": _fmt_date(when), "kind": kind, **_student(s), "detail": detail,
                     "actor": actor, "campus": cat.campus.get(s.campus_id, "")})
    return ReportResult(rows)


report(ReportSpec(
    "cambios", "Cambios de grupo, carrera o RVOE",
    [Column("date", "Fecha", 11, pdf_width=11), Column("kind", "Tipo de cambio", 20, pdf_width=18,
                                                       filter=True),
     C_MAT, C_NAME, Column("detail", "Detalle", 50, pdf_width=50),
     Column("actor", "Registró", 24, pdf=False)],
    _cambios, params=("dates",), count_label="cambios",
))


# --- Asistencia --------------------------------------------------------------------

async def _attendance(session, scope, term_id):
    subjects = await _term_subjects(session, scope, term_id)
    by_gs = {gs.id: (gs, g, ps) for gs, g, ps in subjects}
    sessions = (await session.exec(select(ClassSession).where(
        ClassSession.group_subject_id.in_(list(by_gs))))).all() if by_gs else []  # type: ignore[attr-defined]
    session_gs = {cs.id: cs.group_subject_id for cs in sessions}
    held: dict = defaultdict(int)
    for cs in sessions:
        held[cs.group_subject_id] += 1
    records = (await session.exec(select(AttendanceRecord).where(
        AttendanceRecord.session_id.in_(list(session_gs))))).all() if session_gs else []  # type: ignore[attr-defined]
    return by_gs, held, records, session_gs


async def _faltas(session, scope, q: ReportQuery) -> ReportResult:
    term_id = _require_term(q)
    limit = q.threshold if q.threshold is not None else 20
    by_gs, held, records, session_gs = await _attendance(session, scope, term_id)
    per: dict = defaultdict(lambda: defaultdict(int))
    for r in records:
        per[(r.student_id, session_gs[r.session_id])][_v(r.status)] += 1
    flagged = []
    for (sid, gs_id), c in per.items():
        total = held[gs_id]
        pct = round(100 * c["falta"] / total, 1) if total else 0
        if pct >= limit and c["falta"]:
            flagged.append((sid, gs_id, c, total, pct))
    if not flagged:
        return ReportResult([])
    students = {s.id: s for s in (await session.exec(
        select(Student).where(Student.id.in_({f[0] for f in flagged})))).all()}  # type: ignore[attr-defined]
    users = await _users(session)
    cat = await _Catalog().load(session)
    rows = []
    for sid, gs_id, c, total, pct in flagged:
        s = students.get(sid)
        gs, g, ps = by_gs[gs_id]
        if s is None:
            continue
        rows.append({**_student(s), **_where(g, cat), "subject": ps.name,
                     "teacher": _user_name(users.get(gs.teacher_user_id)) or "Sin asignar",
                     "sessions": total, "absences": c["falta"], "justified": c["justificado"],
                     "pct": pct})
    rows.sort(key=lambda r: (-r["pct"], r["full_name"]))
    return ReportResult(rows, subtitle=f"Alumnos con {limit:g} % de faltas o más en una materia")


report(ReportSpec(
    "faltas", "Alumnos con exceso de faltas",
    [C_MAT, C_NAME, C_PROGRAM, C_GROUP, C_SUBJECT, C_TEACHER,
     Column("sessions", "Clases registradas", 10, align="C", pdf_width=8, pdf_label="Clases",
            fmt="number"),
     Column("absences", "Faltas", 8, align="C", pdf_width=7, fmt="number"),
     Column("justified", "Justificadas", 10, align="C", pdf_width=9, pdf_label="Justif.",
            fmt="number"),
     Column("pct", "% de faltas", 9, align="C", pdf_width=8, pdf_label="% faltas", fmt="pct")],
    _faltas, params=("term!", "threshold"), threshold_label="Porcentaje de faltas (%)",
    threshold_default=20, count_label="casos",
))


async def _asistencia(session, scope, q: ReportQuery) -> ReportResult:
    term_id = _require_term(q)
    by_gs, held, records, session_gs = await _attendance(session, scope, term_id)
    per: dict = defaultdict(lambda: defaultdict(int))
    for r in records:
        per[session_gs[r.session_id]][_v(r.status)] += 1
    users = await _users(session)
    cat = await _Catalog().load(session)
    rows = []
    for gs_id, (gs, g, ps) in by_gs.items():
        c = per[gs_id]
        present = c["presente"] + c["retardo"] + c["participacion"]
        marked = present + c["falta"] + c["justificado"]
        rows.append({**_where(g, cat), "subject": ps.name,
                     "teacher": _user_name(users.get(gs.teacher_user_id)) or "Sin asignar",
                     "sessions": held[gs_id], "present": present, "late": c["retardo"],
                     "absences": c["falta"], "justified": c["justificado"],
                     "pct": round(100 * present / marked, 1) if marked else ""})
    rows.sort(key=lambda r: (r["program"], r["group"], r["subject"]))
    return ReportResult(rows)


report(ReportSpec(
    "asistencia", "Asistencia por grupo y materia",
    [C_PROGRAM, C_PERIOD, C_GROUP, C_SUBJECT, C_TEACHER,
     Column("sessions", "Clases registradas", 10, align="C", pdf_width=8, pdf_label="Clases",
            fmt="number"),
     Column("present", "Asistencias", 10, align="C", pdf_width=9, pdf_label="Asist.", fmt="number"),
     Column("late", "Retardos", 9, align="C", pdf_width=8, fmt="number"),
     Column("absences", "Faltas", 8, align="C", pdf_width=7, fmt="number"),
     Column("justified", "Justificadas", 10, align="C", pdf_width=8, pdf_label="Justif.",
            fmt="number"),
     Column("pct", "% de asistencia", 10, align="C", pdf_width=8, pdf_label="% asist.", fmt="pct")],
    _asistencia, params=("term!",), count_label="materias",
))


# --- Profesores y grupos ------------------------------------------------------------

async def _enrolled_per_subject(session, gs_ids) -> dict:
    out: dict = defaultdict(int)
    if not gs_ids:
        return out
    for gs_id, status in (await session.exec(
        select(SubjectEnrollment.group_subject_id, SubjectEnrollment.status)
        .where(SubjectEnrollment.group_subject_id.in_(gs_ids))  # type: ignore[attr-defined]
    )).all():
        if status != SubjectEnrollmentStatus.baja:
            out[gs_id] += 1
    return out


async def _carga(session, scope, q: ReportQuery) -> ReportResult:
    term_id = _require_term(q)
    subjects = await _term_subjects(session, scope, term_id)
    users = await _users(session)
    cat = await _Catalog().load(session)
    enrolled = await _enrolled_per_subject(session, [gs.id for gs, *_ in subjects])
    rows = []
    for gs, g, ps in subjects:
        if gs.teacher_user_id is None:
            continue
        rows.append({"teacher": _user_name(users.get(gs.teacher_user_id)), **_where(g, cat),
                     "subject": ps.name, "code": ps.code,
                     "hours": (ps.theory_hours or 0) + (ps.practice_hours or 0),
                     "students": enrolled[gs.id]})
    rows.sort(key=lambda r: (r["teacher"], r["group"], r["subject"]))
    return ReportResult(rows)


report(ReportSpec(
    "carga-docente", "Carga académica por profesor",
    [Column("teacher", "Profesor", 28, pdf_width=26, filter=True), C_PROGRAM, C_PERIOD, C_GROUP,
     Column("code", "Clave", 10, pdf_width=9), Column("subject", "Materia", 32, pdf_width=30),
     Column("hours", "Horas (teoría + práctica)", 12, align="C", pdf_width=9, pdf_label="Horas",
            fmt="number"),
     Column("students", "Alumnos", 9, align="C", pdf_width=8, fmt="number")],
    _carga, params=("term!",), count_label="materias asignadas",
))


async def _sin_profesor(session, scope, q: ReportQuery) -> ReportResult:
    term_id = _require_term(q)
    subjects = [x for x in await _term_subjects(session, scope, term_id) if x[0].teacher_user_id is None]
    cat = await _Catalog().load(session)
    enrolled = await _enrolled_per_subject(session, [gs.id for gs, *_ in subjects])
    rows = [{**_where(g, cat), "code": ps.code, "subject": ps.name, "students": enrolled[gs.id]}
            for gs, g, ps in subjects]
    rows.sort(key=lambda r: (r["program"], r["group"], r["subject"]))
    return ReportResult(rows)


report(ReportSpec(
    "sin-profesor", "Materias sin profesor asignado",
    [C_PROGRAM, C_PERIOD, C_GROUP, C_CAMPUS, Column("code", "Clave", 10, pdf_width=9),
     Column("subject", "Materia", 34, pdf_width=32),
     Column("students", "Alumnos", 9, align="C", pdf_width=8, fmt="number")],
    _sin_profesor, params=("term!",), count_label="materias",
))


async def _ocupacion(session, scope, q: ReportQuery) -> ReportResult:
    term_id = _require_term(q)
    groups = await _term_groups(session, scope, term_id)
    cat = await _Catalog().load(session)
    counts: dict = defaultdict(lambda: defaultdict(int))
    sexes: dict = defaultdict(lambda: defaultdict(int))
    if groups:
        # the database counts: one row per group, estatus and sexo
        for group_id, status, sex, n in (await session.exec(
            select(GroupEnrollment.group_id, GroupEnrollment.status, Student.sex, func.count())
            .join(Student, Student.id == GroupEnrollment.student_id)
            .where(GroupEnrollment.group_id.in_([g.id for g in groups]),  # type: ignore[attr-defined]
                   GroupEnrollment.subjects_only == False)  # noqa: E712
            .group_by(GroupEnrollment.group_id, GroupEnrollment.status, Student.sex)
        )).all():
            counts[group_id][_v(status)] += n
            if _v(status) == "activa" and sex:
                sexes[group_id][_v(sex)] += n
    subjects = await _term_subjects(session, scope, term_id)
    no_teacher: dict = defaultdict(int)
    total_subjects: dict = defaultdict(int)
    for gs, g, _ps in subjects:
        total_subjects[g.id] += 1
        if gs.teacher_user_id is None:
            no_teacher[g.id] += 1
    rows = []
    for g in groups:
        active = counts[g.id]["activa"]
        rows.append({**_where(g, cat), "active": active, "capacity": g.capacity or "",
                     "occupancy": round(100 * active / g.capacity, 1) if g.capacity else "",
                     "full": ("Lleno" if g.capacity and active >= g.capacity else
                              "Con lugar" if g.capacity else "Sin cupo definido"),
                     "women": sexes[g.id]["F"], "men": sexes[g.id]["M"],
                     "left": counts[g.id]["baja"], "subjects": total_subjects[g.id],
                     "no_teacher": no_teacher[g.id]})
    rows.sort(key=lambda r: (r["program"], r["period"], r["group"]))
    return ReportResult(rows)


report(ReportSpec(
    "ocupacion", "Alumnos por grupo",
    [C_PROGRAM, C_PERIOD, C_GROUP, C_CAMPUS,
     Column("active", "Inscritos", 9, align="C", pdf_width=8, fmt="number"),
     Column("capacity", "Cupo", 7, align="C", pdf_width=7, fmt="number"),
     Column("occupancy", "Ocupación", 9, align="C", pdf_width=8, pdf_label="% ocup.", fmt="pct"),
     Column("full", "¿Hay lugar?", 14, pdf_width=13, filter=True),
     Column("women", "Mujeres", 8, align="C", pdf_width=8, fmt="number"),
     Column("men", "Hombres", 8, align="C", pdf_width=8, fmt="number"),
     Column("left", "Salieron del grupo", 10, align="C", pdf_width=9, pdf_label="Salieron",
            fmt="number"),
     Column("subjects", "Materias", 9, align="C", pdf_width=8, fmt="number"),
     Column("no_teacher", "Materias sin profesor", 10, align="C", pdf_width=9,
            pdf_label="Sin prof.", fmt="number")],
    _ocupacion, params=("term!",), count_label="grupos",
))


async def _lista(session, scope, q: ReportQuery) -> ReportResult:
    if q.group_id is None:
        raise HTTPException(status_code=422, detail="Elige el grupo")
    group = await session.get(Group, q.group_id)
    if group is None or not _scoped(scope, group.campus_id):
        raise HTTPException(status_code=404, detail="Grupo no encontrado")
    enrolled = (await session.exec(
        select(Student).join(GroupEnrollment, GroupEnrollment.student_id == Student.id)
        .where(GroupEnrollment.group_id == group.id,
               GroupEnrollment.status == GroupEnrollmentStatus.activa)
        .order_by(Student.full_name)
    )).all()
    rows = [{"n": i, **_student(s), "sign": ""} for i, s in enumerate(enrolled, start=1)]
    cat = await _Catalog().load(session)
    where = _where(group, cat)
    return ReportResult(rows, subtitle=f"Grupo {group.code} · {where['program']} · "
                                       f"{where['period']} cuatrimestre")


report(ReportSpec(
    "lista-grupo", "Lista de alumnos del grupo",
    [Column("n", "No.", 5, align="C", pdf_width=5), C_MAT, C_CTRL,
     Column("full_name", "Nombre", 36, pdf_width=40),
     Column("sign", "Firma", 30, pdf_width=40)],
    _lista, params=("term!", "group!"), count_label="alumnos",
))


# --- Documentos --------------------------------------------------------------------

async def _documentos(session, scope, q: ReportQuery) -> ReportResult:
    found = (await session.exec(
        select(IssuedDocument, Student).join(Student, Student.id == IssuedDocument.student_id)
        .where(*_in_range(IssuedDocument.issued_at, q))
        .order_by(IssuedDocument.issued_at.desc())  # type: ignore[attr-defined]
    )).all()
    users = await _users(session)
    cat = await _Catalog().load(session)
    rows = [{"date": _fmt_date(d.issued_at), "folio": d.folio,
             "kind": KIND_LABELS.get(_v(d.kind), _v(d.kind)), **_student(s),
             "campus": cat.campus.get(s.campus_id, ""), "by": _user_name(users.get(d.issued_by))}
            for d, s in found if _scoped(scope, s.campus_id)]
    return ReportResult(rows)


report(ReportSpec(
    "documentos-emitidos", "Documentos emitidos",
    [Column("date", "Fecha", 11, pdf_width=11), Column("folio", "Folio", 14, pdf_width=13),
     Column("kind", "Documento", 24, pdf_width=22, filter=True), C_MAT, C_NAME, C_CAMPUS,
     Column("by", "Emitió", 24, pdf_width=20)],
    _documentos, params=("dates",), count_label="documentos",
))


# --- Tesorería ------------------------------------------------------------------------

async def _adeudos(session, scope, q: ReportQuery) -> ReportResult:
    query = select(Student).where(Student.status == "activo")
    if scope is not None:
        query = query.where(Student.campus_id.in_(scope))  # type: ignore[attr-defined]
    students = (await session.exec(query)).all()
    debts = await treasury.students_debt_map(session, [s.id for s in students])
    owing = [s for s in students if debts.get(s.id, (0, 0))[1] > 0]
    cat = await _Catalog().load(session)
    last = await _last_groups(session, [s.id for s in owing])
    rows = []
    for s in owing:
        balance, overdue = debts[s.id]
        rows.append({**_student(s), **_where(last.get(s.id, (None, None))[1], cat),
                     "balance": round(balance, 2), "overdue": round(overdue, 2)})
    rows.sort(key=lambda r: (r["program"], r["group"], r["full_name"]))
    return ReportResult(rows)


report(ReportSpec(
    "adeudos-grupo", "Alumnos con adeudo por grupo",
    [C_PROGRAM, C_PERIOD, C_GROUP, C_MAT, C_NAME,
     Column("overdue", "Adeudo vencido", 12, align="R", pdf_width=12, fmt="money"),
     Column("balance", "Saldo total", 12, align="R", pdf_width=12, fmt="money")],
    _adeudos, permission="tesoreria", count_label="alumnos",
))


async def _cobranza(session, scope, q: ReportQuery) -> ReportResult:
    found = (await session.exec(
        select(Payment, Student).join(Student, Student.id == Payment.student_id)
        .where(Payment.cancelled == False, *_in_range(Payment.received_at, q))  # noqa: E712
        .order_by(Payment.received_at)
    )).all()
    cat = await _Catalog().load(session)
    rows = [{"date": _fmt_date(p.received_at), "folio": p.receipt_folio, **_student(s),
             "campus": cat.campus.get(s.campus_id, ""),
             "method": METHOD_LABELS.get(_v(p.method), _v(p.method)), "reference": p.bank_reference,
             "amount": round(p.amount, 2)}
            for p, s in found if _scoped(scope, s.campus_id)]
    total = sum(r["amount"] for r in rows)
    return ReportResult(rows, subtitle=f"Total cobrado: ${total:,.2f}")


report(ReportSpec(
    "cobranza", "Cobranza",
    [Column("date", "Fecha", 11, pdf_width=11), Column("folio", "Folio", 13, pdf_width=12),
     C_MAT, C_NAME, C_CAMPUS, Column("method", "Forma de pago", 14, pdf_width=13, filter=True),
     Column("reference", "Referencia", 16, pdf_width=14),
     Column("amount", "Monto", 12, align="R", pdf_width=12, fmt="money")],
    _cobranza, params=("dates",), permission="tesoreria", count_label="pagos",
))


async def _cartera(session, scope, q: ReportQuery) -> ReportResult:
    today = local_today()
    found = (await session.exec(
        select(Charge, Student).join(Student, Student.id == Charge.student_id)
        .where(Charge.due_date < today,
               Charge.status.in_([ChargeStatus.pendiente, ChargeStatus.parcial]))  # type: ignore[attr-defined]
        .order_by(Charge.due_date)
    )).all()
    paid = await treasury.charges_paid_map(session, [c.id for c, _ in found]) if found else {}
    rows = []
    for charge, s in found:
        if not _scoped(scope, s.campus_id):
            continue
        balance = max(treasury.charge_net(charge) - paid.get(charge.id, 0.0), 0.0)
        if balance <= 0:
            continue
        days = (today - charge.due_date).days
        bucket = ("1 a 30 días" if days <= 30 else "31 a 60 días" if days <= 60
                  else "61 a 90 días" if days <= 90 else "Más de 90 días")
        rows.append({**_student(s), "description": charge.description,
                     "due": _fmt_date(charge.due_date), "days": days, "bucket": bucket,
                     "balance": round(balance, 2)})
    total = sum(r["balance"] for r in rows)
    return ReportResult(rows, subtitle=f"Total vencido: ${total:,.2f}")


report(ReportSpec(
    "cartera-vencida", "Cartera vencida",
    [C_MAT, C_NAME, Column("description", "Concepto", 32, pdf_width=30),
     Column("due", "Vencimiento", 11, pdf_width=11),
     Column("days", "Días de atraso", 9, align="C", pdf_width=8, pdf_label="Días", fmt="number"),
     Column("bucket", "Antigüedad", 14, pdf_width=13, filter=True),
     Column("balance", "Saldo", 12, align="R", pdf_width=12, fmt="money")],
    _cartera, permission="tesoreria", count_label="cargos vencidos",
))

SCHOLARSHIP_LABELS = {"solicitada": "Solicitada", "activa": "Activa", "rechazada": "Rechazada",
                      "cancelada": "Cancelada", "vencida": "Vencida"}


async def _becas(session, scope, q: ReportQuery) -> ReportResult:
    found = (await session.exec(
        select(Scholarship, Student).join(Student, Student.id == Scholarship.student_id)
        .order_by(Student.full_name)
    )).all()
    rows = []
    for b, s in found:
        if not _scoped(scope, s.campus_id):
            continue
        amount = f"{b.pct:g} %" if b.pct is not None else (
            f"${b.fixed_amount:,.2f}" if b.fixed_amount is not None else "")
        rows.append({**_student(s), "name": b.name, "amount": amount,
                     "valid_from": _fmt_date(b.valid_from),
                     "valid_to": _fmt_date(b.valid_to) or "Sin fin",
                     "status": SCHOLARSHIP_LABELS.get(_v(b.status), _v(b.status))})
    return ReportResult(rows)


report(ReportSpec(
    "becas", "Becas",
    [C_MAT, C_NAME, Column("name", "Beca o convenio", 28, pdf_width=26),
     Column("amount", "Porcentaje o monto", 12, align="C", pdf_width=11, pdf_label="Beca"),
     Column("valid_from", "Desde", 11, pdf_width=10), Column("valid_to", "Hasta", 11, pdf_width=10),
     Column("status", "Estatus", 12, pdf_width=11, filter=True)],
    _becas, permission="tesoreria", count_label="becas",
))


async def _resumen(session, scope, q: ReportQuery) -> ReportResult:
    rows = [{"term": r["term_name"], "expected": r["expected"], "collected": r["collected"],
             "pending": r["pending"], "pct": r["collection_pct"]}
            for r in await treasury.term_billing_summary(session)]
    return ReportResult(rows)


report(ReportSpec(
    "resumen-cuatrimestre", "Resumen por cuatrimestre",
    [Column("term", "Ciclo escolar", 24, pdf_width=24),
     Column("expected", "Esperado", 14, align="R", fmt="money"),
     Column("collected", "Cobrado", 14, align="R", fmt="money"),
     Column("pending", "Pendiente", 14, align="R", fmt="money"),
     Column("pct", "% cobrado", 10, align="C", fmt="pct")],
    _resumen, permission="tesoreria", count_label="ciclos",
))

