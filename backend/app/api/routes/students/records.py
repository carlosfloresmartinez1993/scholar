"""Alumnos: lista, alta, consulta y edición."""
import uuid

from fastapi import APIRouter, HTTPException, Response
from sqlmodel import func, select

from app.api.deps import (
    CampusScope,
    CanAlumnosEdit,
    CanStudentsRead,
    SessionDep,
    can_read_debt,
    ensure_in_scope,
)
from app.api.routes.catalog import get_default_institution

from app.models import (
    PlanVersion,
    Rvoe,
    Student,
    StudentStatus,
    StudentCreate,
    StudentPlanEnrollment,
    StudentPublic,
    StudentUpdate,
)
from app.services import audit, treasury
from app.services.student_status import record_status_change
from app.services.enrollment import (
    ensure_control_number_free,
    create_student_core,
)
from app.services.search import student_search_clause

router = APIRouter()


@router.get("")
async def list_students(
    session: SessionDep,
    current_user: CanStudentsRead,
    scope: CampusScope,
    response: Response,
    q: str | None = None,
    status: str | None = None,
    campus_id: uuid.UUID | None = None,
    carrera_of_plan_version_id: uuid.UUID | None = None,
    with_debt: bool = False,
    only_debtors: bool = False,
    limit: int = 100,
    offset: int = 0,
) -> list[StudentPublic]:
    """`carrera_of_plan_version_id` keeps the students enrolled in any plan of that
    plan's carrera (any of its RVOE): enrolling into a group only offers students
    of the group's carrera. A new student always arrives with a group, through
    Inscripciones, so nobody is left out.

    `with_debt` adds each student's balance and overdue balance (two extra
    grouped queries for the whole page, not one per row); `only_debtors` keeps
    just those with an overdue balance — filtered inside the query, before the
    LIMIT, so it means "debtors in the institution" and not "debtors on this
    page".

    Both are gated: the list itself is AnyStaff, which includes docente, and a
    teacher can read a student's balance nowhere else in the system."""
    if (with_debt or only_debtors) and not can_read_debt(current_user):
        raise HTTPException(
            status_code=403, detail="No tienes acceso a la información de adeudo"
        )
    query = select(Student)
    # Enforced campus scope: members only ever see their campuses' students.
    if scope is not None:
        query = query.where(Student.campus_id.in_(scope))  # type: ignore[attr-defined]
    if campus_id:
        ensure_in_scope(scope, campus_id)  # a ?campus_id outside membership is 403
        query = query.where(Student.campus_id == campus_id)
    if (match := student_search_clause(q)) is not None:
        query = query.where(match)
    if status == "baja":  # en pantalla hay una sola «Baja»
        query = query.where(Student.status.in_(  # type: ignore[attr-defined]
            [StudentStatus.baja_temporal, StudentStatus.baja_definitiva]))
    elif status:
        query = query.where(Student.status == status)
    if carrera_of_plan_version_id:
        plan = await session.get(PlanVersion, carrera_of_plan_version_id)
        rvoe = plan and await session.get(Rvoe, plan.rvoe_id)
        if rvoe is None:
            raise HTTPException(status_code=404, detail="Plan de estudios no encontrado")
        query = query.where(
            Student.id.in_(  # type: ignore[attr-defined]
                select(StudentPlanEnrollment.student_id)
                .join(PlanVersion, PlanVersion.id == StudentPlanEnrollment.plan_version_id)
                .join(Rvoe, Rvoe.id == PlanVersion.rvoe_id)
                .where(Rvoe.program_id == rvoe.program_id)
            )
        )
    if only_debtors:
        query = query.where(
            Student.id.in_(treasury.overdue_debtor_ids_select())  # type: ignore[attr-defined]
        )
    # the paginator's total: every match, not just this page (X-Total-Count)
    total = (await session.exec(select(func.count()).select_from(query.subquery()))).one()
    response.headers["X-Total-Count"] = str(total)
    query = query.order_by(Student.full_name).limit(min(limit, 1000)).offset(offset)
    students = (await session.exec(query)).all()
    if not with_debt:
        return students
    debts = await treasury.students_debt_map(session, [s.id for s in students])
    out: list[StudentPublic] = []
    for student in students:
        public = StudentPublic.model_validate(student, from_attributes=True)
        public.balance, public.overdue_balance = debts.get(student.id, (0.0, 0.0))
        out.append(public)
    return out


@router.post("", status_code=201)
async def create_student(
    session: SessionDep, current_user: CanAlumnosEdit, scope: CampusScope, body: StudentCreate
) -> StudentPublic:
    ensure_in_scope(scope, body.campus_id)  # can only create in a campus you belong to
    institution = await get_default_institution(session)
    student = await create_student_core(session, institution, body, current_user.email)
    await session.commit()
    await session.refresh(student)
    return student


@router.get("/{student_id}")
async def get_student(
    session: SessionDep, _: CanStudentsRead, scope: CampusScope, student_id: uuid.UUID
) -> StudentPublic:
    student = await session.get(Student, student_id)
    if student is None or (scope is not None and student.campus_id not in scope):
        # out-of-scope students read as not-found (don't leak other campuses)
        raise HTTPException(status_code=404, detail="Alumno no encontrado")
    return student


@router.patch("/{student_id}")
async def update_student(
    session: SessionDep,
    current_user: CanAlumnosEdit,
    scope: CampusScope,
    student_id: uuid.UUID,
    body: StudentUpdate,
) -> StudentPublic:
    student = await session.get(Student, student_id)
    if student is None or (scope is not None and student.campus_id not in scope):
        raise HTTPException(status_code=404, detail="Alumno no encontrado")
    changes = body.model_dump(exclude_unset=True)
    if changes.get("campus_id") is not None:
        ensure_in_scope(scope, changes["campus_id"])  # can't move into a foreign campus
    if "control_number" in changes:
        await ensure_control_number_free(
            session, student.institution_id, changes["control_number"], except_id=student.id
        )
    old = {k: str(getattr(student, k)) for k in changes}
    if changes.get("status") is not None:
        await record_status_change(session, student, student.status, changes["status"],
                                   actor=current_user.email, detail="Cambio de estatus en la ficha")
    for k, v in changes.items():
        setattr(student, k, v)
    session.add(student)
    audit.record(session, actor=current_user.email, action="student.updated",
                 entity="student", entity_id=str(student_id),
                 detail="; ".join(f"{k}: {old[k]} -> {v}" for k, v in changes.items()))
    await session.commit()
    await session.refresh(student)
    return student
