"""Alumnos: reconocimiento de estudios, calificación oficial, correcciones, bajas de materias y cambio de grupo."""
import uuid

from fastapi import APIRouter, HTTPException

from app.api.deps import (
    CampusScope,
    CanEnrollmentChangesEdit,
    CanKardexCorregir,
    CanRvoeCambio,
    SessionDep,
    ensure_in_scope,
)

from app.models import (
    Group,
    OfficialGradeIn,
    SubjectDropIn,
    RecognitionUpdateIn,
    RecognitionUndoIn,
    RvoeChangeRevertIn,
    GroupChangeIn,
    RecognitionsIn,
    GroupEnrollmentPublic,
    SubjectEnrollment,
    SubjectEnrollmentPublic,
)
from app.services.enrollment_changes import change_group, drop_subjects
from app.services.plan_change import (
    revert_change,
    undo_recognition,
    update_recognition,
    recognition_candidates,
    recognize_prior_studies,
    set_official_grade,
)
from app.api.routes.students.common import _student_and_group, _student_in_scope

router = APIRouter()


@router.get("/{student_id}/recognitions/candidates")
async def recognitions_candidates(
    session: SessionDep, _: CanKardexCorregir, scope: CampusScope, student_id: uuid.UUID,
    plan_version_id: uuid.UUID,
) -> dict:
    """Subjects below the student's current cuatrimestre with nothing recorded yet."""
    student = await _student_in_scope(session, scope, student_id)
    return await recognition_candidates(session, student, plan_version_id)


@router.post("/{student_id}/recognitions", status_code=201)
async def recognize_studies(
    session: SessionDep, current_user: CanKardexCorregir, scope: CampusScope,
    student_id: uuid.UUID, body: RecognitionsIn,
) -> list[SubjectEnrollmentPublic]:
    """Reconocer estudios previos: EQ/REV/CONV, pending until the authority's grade."""
    student = await _student_in_scope(session, scope, student_id)
    created = await recognize_prior_studies(
        session, current_user, student, body.plan_version_id, [i.model_dump() for i in body.items]
    )
    await session.commit()
    for enrollment in created:
        await session.refresh(enrollment)
    return created


@router.post("/subject-enrollments/{subject_enrollment_id}/official-grade")
async def official_grade(
    session: SessionDep, current_user: CanKardexCorregir, scope: CampusScope,
    subject_enrollment_id: uuid.UUID, body: OfficialGradeIn,
) -> SubjectEnrollmentPublic:
    """The authority's grade for a subject recognized by EQ/REV/CONV."""
    enrollment = await session.get(SubjectEnrollment, subject_enrollment_id)
    if enrollment is None:
        raise HTTPException(status_code=404, detail="Materia no encontrada")
    await _student_in_scope(session, scope, enrollment.student_id)
    enrollment = await set_official_grade(session, current_user, enrollment, body.grade)
    await session.commit()
    await session.refresh(enrollment)
    return enrollment


@router.patch("/subject-enrollments/{subject_enrollment_id}/recognition")
async def correct_recognition(
    session: SessionDep, current_user: CanKardexCorregir, scope: CampusScope,
    subject_enrollment_id: uuid.UUID, body: RecognitionUpdateIn,
) -> SubjectEnrollmentPublic:
    """Corregir una EQ/REV/CONV: tipo, calificación (o pendiente) y origen."""
    enrollment = await session.get(SubjectEnrollment, subject_enrollment_id)
    if enrollment is None:
        raise HTTPException(status_code=404, detail="Materia no encontrada")
    await _student_in_scope(session, scope, enrollment.student_id)
    enrollment = await update_recognition(
        session, current_user, enrollment, kind=body.kind, grade=body.grade,
        origin=body.origin, reason=body.reason,
    )
    await session.commit()
    await session.refresh(enrollment)
    return enrollment


@router.post("/subject-enrollments/{subject_enrollment_id}/recognition/undo", status_code=204)
async def undo_subject_recognition(
    session: SessionDep, current_user: CanKardexCorregir, scope: CampusScope,
    subject_enrollment_id: uuid.UUID, body: RecognitionUndoIn,
) -> None:
    """La materia no debía reconocerse: sigue en su periodo del RVOE, pendiente."""
    enrollment = await session.get(SubjectEnrollment, subject_enrollment_id)
    if enrollment is None:
        raise HTTPException(status_code=404, detail="Materia no encontrada")
    await _student_in_scope(session, scope, enrollment.student_id)
    await undo_recognition(session, current_user, enrollment, body.reason)
    await session.commit()


@router.post("/{student_id}/rvoe-change/revert")
async def rvoe_change_revert(
    session: SessionDep, current_user: CanRvoeCambio, scope: CampusScope,
    student_id: uuid.UUID, body: RvoeChangeRevertIn,
) -> dict:
    """Revertir un cambio de RVOE: el alumno regresa a su plan y grupo anteriores."""
    student = await _student_in_scope(session, scope, student_id)
    result = await revert_change(session, current_user, student, body.change_id, body.reason)
    await session.commit()
    return result


@router.post("/subject-enrollments/drop")
async def drop_subject_enrollments(
    session: SessionDep, current_user: CanEnrollmentChangesEdit, scope: CampusScope,
    body: SubjectDropIn,
) -> list[SubjectEnrollmentPublic]:
    """Baja de materias en curso: salen de las listas del grupo y del kárdex."""
    for se_id in body.subject_enrollment_ids:
        enrollment = await session.get(SubjectEnrollment, se_id)
        if enrollment is None:
            raise HTTPException(status_code=404, detail="Materia no encontrada")
        await _student_in_scope(session, scope, enrollment.student_id)
    dropped = await drop_subjects(session, current_user, body.subject_enrollment_ids, body.reason)
    await session.commit()
    for enrollment in dropped:
        await session.refresh(enrollment)
    return dropped


@router.post("/{student_id}/group-change")
async def group_change(
    session: SessionDep, current_user: CanEnrollmentChangesEdit, scope: CampusScope,
    student_id: uuid.UUID, body: GroupChangeIn,
) -> GroupEnrollmentPublic:
    """Cambio de grupo (mismo ciclo y plan): las materias en curso se mueven con
    sus calificaciones; los cargos siguen al alumno."""
    student, from_group = await _student_and_group(session, scope, student_id, body.from_group_id)
    to_group = await session.get(Group, body.to_group_id)
    if to_group is None:
        raise HTTPException(status_code=404, detail="Grupo no encontrado")
    ensure_in_scope(scope, to_group.campus_id)
    enrollment = await change_group(session, current_user, student, from_group, to_group, body.reason)
    await session.commit()
    await session.refresh(enrollment)
    return enrollment
