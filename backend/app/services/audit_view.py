"""Auditoría con filtros: by alumno (every movement about them — their ficha, materias,
grades, pagos, becas, documents…), by who did it, by kind of movement, by dates
and by text; and each row says which alumno it was about."""
import uuid
from datetime import date, datetime, time, timedelta

from sqlalchemy import and_, false, or_
from sqlmodel import func, select
from sqlmodel.ext.asyncio.session import AsyncSession

from app.models import (
    AbsenceJustification,
    AuditLog,
    Charge,
    DegreeRecord,
    Grade,
    GroupEnrollment,
    IssuedDocument,
    Payment,
    PlanChange,
    Scholarship,
    Student,
    StudentDocument,
    StudentPlanEnrollment,
    SubjectEnrollment,
)

# kind of movement → the actions it covers (an action matches by prefix)
CATEGORIES: dict[str, tuple[str, list[str]]] = {
    "alumnos": ("Alumnos y bajas", [
        "student.", "student_relative.", "student_document.", "portal_access.", "bulk_intake.",
        "regulation.accepted"]),
    "inscripciones": ("Inscripciones y grupos", [
        "group_enrollment.", "subject_enrollment.added", "subject_enrollment.dropped",
        "plan_enrollment.created", "cycle.promoted", "group.", "group_subject."]),
    "calificaciones": ("Calificaciones y kárdex", [
        "grade.", "subject_enrollment.corrected", "subject_enrollment.official_grade",
        "subject_enrollment.recogni", "plan_enrollment.rvoe_change", "acta.", "document.issued",
        "degree."]),
    "asistencias": ("Asistencias y justificantes", ["attendance.", "justification."]),
    "pagos": ("Pagos y becas", [
        "charge", "payment", "scholarship", "late_fees.", "group_charges.", "fiscal_profile."]),
    "catalogo": ("Carreras, planes y ciclos", [
        "program.", "rvoe.", "plan_version.", "plan_subject.", "education_level.",
        "evaluation_component.", "term.", "campus.", "institution.", "doc_requirement.",
        "regulation.published"]),
    "usuarios": ("Usuarios, roles y profesores", ["user.", "role.", "teacher"]),
}

# audit entity → (table, the column its entity_id holds); all have student_id
_BY_ID = {
    "subject_enrollment": SubjectEnrollment, "group_enrollment": GroupEnrollment,
    "plan_enrollment": StudentPlanEnrollment, "plan_change": PlanChange, "charge": Charge,
    "payment": Payment, "scholarship": Scholarship, "student_document": StudentDocument,
    "justification": AbsenceJustification,
}
_BY_FOLIO = {"issued_document": IssuedDocument, "degree_record": DegreeRecord}


def _uuid(value: str | None) -> uuid.UUID | None:
    try:
        return uuid.UUID(value) if value else None
    except ValueError:
        return None


async def _entity_ids_of_student(session: AsyncSession, student_id: uuid.UUID) -> dict[str, list[str]]:
    """Every audited thing that belongs to the student, as the entity_id it is logged with."""
    ids: dict[str, list[str]] = {"student": [str(student_id)]}
    for entity, model in _BY_ID.items():
        ids[entity] = [str(i) for i in (await session.exec(
            select(model.id).where(model.student_id == student_id))).all()]  # type: ignore[attr-defined]
    for entity, model in _BY_FOLIO.items():
        ids[entity] = list((await session.exec(
            select(model.folio).where(model.student_id == student_id))).all())  # type: ignore[attr-defined]
    ids["grade"] = [str(i) for i in (await session.exec(
        select(Grade.id).join(SubjectEnrollment, SubjectEnrollment.id == Grade.subject_enrollment_id)
        .where(SubjectEnrollment.student_id == student_id))).all()]
    return ids


async def _students_of_rows(session: AsyncSession, rows: list[AuditLog]) -> dict[uuid.UUID, Student]:
    """Audit row id → the alumno it was about (when it was about one)."""
    wanted: dict[str, set[str]] = {}
    for r in rows:
        if r.entity and r.entity_id:
            wanted.setdefault(r.entity, set()).add(r.entity_id)
    owner: dict[tuple[str, str], uuid.UUID] = {}
    for entity, values in wanted.items():
        if entity == "student":
            for v in values:
                if (u := _uuid(v)) is not None:
                    owner[(entity, v)] = u
        elif entity in _BY_ID:
            model = _BY_ID[entity]
            keys = [u for v in values if (u := _uuid(v)) is not None]
            for key, sid in (await session.exec(
                    select(model.id, model.student_id).where(model.id.in_(keys)))).all():  # type: ignore[attr-defined]
                owner[(entity, str(key))] = sid
        elif entity in _BY_FOLIO:
            model = _BY_FOLIO[entity]
            for folio, sid in (await session.exec(
                    select(model.folio, model.student_id).where(model.folio.in_(list(values))))).all():  # type: ignore[attr-defined]
                owner[(entity, folio)] = sid
        elif entity == "grade":
            keys = [u for v in values if (u := _uuid(v)) is not None]
            for key, sid in (await session.exec(
                    select(Grade.id, SubjectEnrollment.student_id)
                    .join(SubjectEnrollment, SubjectEnrollment.id == Grade.subject_enrollment_id)
                    .where(Grade.id.in_(keys)))).all():  # type: ignore[attr-defined]
                owner[(entity, str(key))] = sid
    student_ids = set(owner.values())
    students = {s.id: s for s in (await session.exec(
        select(Student).where(Student.id.in_(list(student_ids))))).all()} if student_ids else {}  # type: ignore[attr-defined]
    result = {}
    for r in rows:
        sid = owner.get((r.entity or "", r.entity_id or ""))
        if sid is not None and sid in students:
            result[r.id] = students[sid]
    return result


async def search_audit(
    session: AsyncSession, *, student_id: uuid.UUID | None = None, actor: str = "",
    category: str = "", date_from: date | None = None, date_to: date | None = None,
    text: str = "", limit: int = 100, offset: int = 0,
) -> tuple[list[dict], int]:
    """(this page's movements, how many match in all)."""
    query = select(AuditLog)
    if student_id is not None:
        ids = await _entity_ids_of_student(session, student_id)
        clauses = [and_(AuditLog.entity == entity, AuditLog.entity_id.in_(values))  # type: ignore[union-attr]
                   for entity, values in ids.items() if values]
        query = query.where(or_(*clauses) if clauses else false())
    if actor.strip():
        query = query.where(AuditLog.actor.ilike(f"%{actor.strip()}%"))  # type: ignore[attr-defined]
    if category in CATEGORIES:
        query = query.where(or_(*[AuditLog.action.startswith(p) for p in CATEGORIES[category][1]]))  # type: ignore[attr-defined]
    if date_from is not None:
        query = query.where(AuditLog.created_at >= datetime.combine(date_from, time.min))
    if date_to is not None:
        query = query.where(AuditLog.created_at < datetime.combine(date_to + timedelta(days=1), time.min))
    if text.strip():
        query = query.where(AuditLog.detail.ilike(f"%{text.strip()}%"))  # type: ignore[union-attr]
    total = (await session.exec(select(func.count()).select_from(query.subquery()))).one()
    rows = list((await session.exec(
        query.order_by(AuditLog.created_at.desc()).offset(offset).limit(limit)  # type: ignore[attr-defined]
    )).all())
    about = await _students_of_rows(session, rows)
    page = [
        {**r.model_dump(), "student": (
            {"id": str(s.id), "full_name": s.full_name, "enrollment_number": s.enrollment_number}
            if (s := about.get(r.id)) else None)}
        for r in rows
    ]
    return page, total


def category_options() -> list[dict]:
    return [{"code": code, "label": label} for code, (label, _) in CATEGORIES.items()]
