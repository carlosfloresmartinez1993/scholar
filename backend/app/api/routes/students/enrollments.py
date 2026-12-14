"""Alumnos: inscripción al plan, al grupo y a materias de otro grupo."""
import uuid

from fastapi import APIRouter, HTTPException
from sqlmodel import select

from app.api.deps import (
    CampusScope,
    CanEnrollmentChangesEdit,
    CanInscripcionesEdit,
    CanStudentsRead,
    SessionDep,
    ensure_in_scope,
)

from app.models import (
    Group,
    GroupEnrollment,
    GroupEnrollmentCreate,
    GroupEnrollmentSubjectsAdd,
    OtherGroupEnrollment,
    GroupEnrollmentPublic,
    PlanEnrollmentCreate,
    PlanEnrollmentPublic,
    Student,
    StudentPlanEnrollment,
    SubjectEnrollmentPublic,
    Term,
)
from app.services import audit
from app.services.academics import internal_group_clause, require_operable_rvoe
from app.services.enrollment import (
    add_subjects_core,
    enroll_in_other_group,
    enroll_student_core,
    other_group_options,
)
from app.api.routes.students.common import _student_and_group

router = APIRouter()


# --- Plan enrollment (RF-C04) ---------------------------------------------------

@router.get("/{student_id}/plan-enrollments")
async def list_plan_enrollments(
    session: SessionDep, _: CanStudentsRead, student_id: uuid.UUID
) -> list[PlanEnrollmentPublic]:
    return (
        await session.exec(
            select(StudentPlanEnrollment).where(StudentPlanEnrollment.student_id == student_id)
        )
    ).all()


@router.post("/plan-enrollments", status_code=201)
async def enroll_in_plan(
    session: SessionDep, current_user: CanInscripcionesEdit, body: PlanEnrollmentCreate
) -> PlanEnrollmentPublic:
    student = await session.get(Student, body.student_id)
    if student is None:
        raise HTTPException(status_code=404, detail="Alumno no encontrado")
    await require_operable_rvoe(session, body.plan_version_id)  # RT-03
    if await session.get(Term, body.start_term_id) is None:
        raise HTTPException(status_code=404, detail="Ciclo no encontrado")
    dup = (
        await session.exec(
            select(StudentPlanEnrollment).where(
                StudentPlanEnrollment.student_id == body.student_id,
                StudentPlanEnrollment.plan_version_id == body.plan_version_id,
            )
        )
    ).first()
    if dup:
        raise HTTPException(status_code=409, detail="El alumno ya está inscrito en ese plan")
    enrollment = StudentPlanEnrollment(**body.model_dump())
    session.add(enrollment)
    audit.record(session, actor=current_user.email, action="plan_enrollment.created",
                 entity="plan_enrollment", entity_id=str(enrollment.id))
    await session.commit()
    await session.refresh(enrollment)
    return enrollment


# --- Group + subject enrollment (RF-C07, RT-03) ------------------------------------

@router.get("/{student_id}/group-enrollments")
async def list_group_enrollments(
    session: SessionDep, _: CanStudentsRead, student_id: uuid.UUID
) -> list[GroupEnrollmentPublic]:
    # internal EQ/REV/CONV groups are not a group the student attends
    return (
        await session.exec(
            select(GroupEnrollment)
            .join(Group, Group.id == GroupEnrollment.group_id)
            .where(GroupEnrollment.student_id == student_id, ~internal_group_clause())
        )
    ).all()


@router.post("/group-enrollments", status_code=201)
async def enroll_in_group(
    session: SessionDep, current_user: CanEnrollmentChangesEdit, scope: CampusScope,
    body: GroupEnrollmentCreate,
) -> GroupEnrollmentPublic:
    student = await session.get(Student, body.student_id)
    # Out-of-scope students are 404, matching get_student/update_student.
    if student is None or (scope is not None and student.campus_id not in scope):
        raise HTTPException(status_code=404, detail="Alumno no encontrado")
    group = await session.get(Group, body.group_id)
    if group is None:
        raise HTTPException(status_code=404, detail="Grupo no encontrado")
    ensure_in_scope(scope, group.campus_id)
    enrollment = await enroll_student_core(
        session, current_user, student, group,
        plan_subject_ids=body.plan_subject_ids,
        override_prerequisites=body.override_prerequisites,
        waive_enrollment_fee=body.waive_enrollment_fee,
        enforce_capacity=True, allow_over_capacity=body.allow_over_capacity,
    )
    await session.commit()
    await session.refresh(enrollment)
    return enrollment


@router.get("/{student_id}/other-groups")
async def other_groups_for_subject(
    session: SessionDep, _: CanStudentsRead, scope: CampusScope, student_id: uuid.UUID,
    plan_subject_id: uuid.UUID,
) -> list[dict]:
    """Groups where the student could take this (pending) subject."""
    student = await session.get(Student, student_id)
    if student is None or (scope is not None and student.campus_id not in scope):
        raise HTTPException(status_code=404, detail="Alumno no encontrado")
    return await other_group_options(session, student, plan_subject_id)


@router.post("/group-enrollments/other-group", status_code=201)
async def enroll_subjects_in_other_group(
    session: SessionDep, current_user: CanEnrollmentChangesEdit, scope: CampusScope,
    body: OtherGroupEnrollment,
) -> list[SubjectEnrollmentPublic]:
    """«Cursar materia en otro grupo»: no charges; the student keeps their group."""
    student, group = await _student_and_group(session, scope, body.student_id, body.group_id)
    added = await enroll_in_other_group(
        session, current_user, student, group,
        plan_subject_ids=body.plan_subject_ids,
        override_prerequisites=body.override_prerequisites,
    )
    await session.commit()
    for subject_enrollment in added:
        await session.refresh(subject_enrollment)
    return added


@router.post("/group-enrollments/subjects", status_code=201)
async def add_subjects_to_group_enrollment(
    session: SessionDep, current_user: CanEnrollmentChangesEdit, scope: CampusScope,
    body: GroupEnrollmentSubjectsAdd,
) -> list[SubjectEnrollmentPublic]:
    """Add plan subjects to a student already enrolled in the group (no billing)."""
    student = await session.get(Student, body.student_id)
    if student is None or (scope is not None and student.campus_id not in scope):
        raise HTTPException(status_code=404, detail="Alumno no encontrado")
    group = await session.get(Group, body.group_id)
    if group is None:
        raise HTTPException(status_code=404, detail="Grupo no encontrado")
    ensure_in_scope(scope, group.campus_id)
    added = await add_subjects_core(
        session, current_user, student, group,
        plan_subject_ids=body.plan_subject_ids,
        override_prerequisites=body.override_prerequisites,
    )
    await session.commit()
    for subject_enrollment in added:
        await session.refresh(subject_enrollment)
    return added
