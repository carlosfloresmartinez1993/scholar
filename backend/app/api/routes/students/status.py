"""Alumnos: resumen, baja, reingreso, historia, grupo actual y cambio de RVOE."""
import uuid

from fastapi import APIRouter, HTTPException
from sqlmodel import SQLModel

from app.api.deps import (
    CampusScope,
    CanAlumnosEdit,
    CanEnrollmentChangesEdit,
    CanRvoeCambio,
    CanStudentsRead,
    SessionDep,
    ensure_in_scope,
)

from app.models import (
    Group,
    GroupPublic,
    RvoeChangeIn,
    Student,
    StudentPublic,
)
from app.services.academics import current_group
from app.services.plan_change import (
    apply_change,
    change_proposal,
)
from app.services.leave import apply_leave, apply_return, leave_preview, return_proposal
from app.services.roles import access_of
from app.services.student_overview import student_overview
from app.api.routes.students.common import _student_and_group, _student_in_scope

router = APIRouter()


class LeaveIn(SQLModel):
    kind: str = "temporal"  # la pantalla ya no pregunta: toda baja es «Baja»
    reason: str  # uno de leave.LEAVE_REASONS


class ReturnIn(SQLModel):
    group_id: uuid.UUID | None = None  # None: they are already in a group of an open cycle
    plan_subject_ids: list[uuid.UUID] = []
    waive_enrollment_fee: bool = False
    allow_over_capacity: bool = False
    note: str = ""


@router.get("/{student_id}/overview")
async def overview_view(
    session: SessionDep, current_user: CanStudentsRead, scope: CampusScope, student_id: uuid.UUID
) -> dict:
    """The ficha «de un vistazo»: grupo, avance, promedio, asistencia and — for who
    sees Tesorería — the saldo."""
    student = await _student_in_scope(session, scope, student_id)
    permissions, _, _ = await access_of(session, current_user)
    return await student_overview(session, student, with_money="tesoreria" in permissions)


@router.get("/{student_id}/baja/preview")
async def leave_preview_view(
    session: SessionDep, _: CanStudentsRead, scope: CampusScope, student_id: uuid.UUID
) -> dict:
    """«Dar de baja», paso 2: what the baja changes for this student."""
    return await leave_preview(session, await _student_in_scope(session, scope, student_id))


@router.post("/{student_id}/baja")
async def leave_apply(
    session: SessionDep, current_user: CanAlumnosEdit, scope: CampusScope,
    student_id: uuid.UUID, body: LeaveIn,
) -> StudentPublic:
    student = await _student_in_scope(session, scope, student_id)
    await apply_leave(session, current_user.email, student, body.kind, body.reason)
    await session.commit()
    await session.refresh(student)
    return student


@router.get("/{student_id}/reingreso/proposal")
async def return_proposal_view(
    session: SessionDep, _: CanStudentsRead, scope: CampusScope, student_id: uuid.UUID
) -> dict:
    """«Reingresar»: where the student left off and the groups they can return to."""
    return await return_proposal(session, await _student_in_scope(session, scope, student_id))


@router.post("/{student_id}/reingreso")
async def return_apply(
    session: SessionDep, current_user: CanEnrollmentChangesEdit, scope: CampusScope,
    student_id: uuid.UUID, body: ReturnIn,
) -> StudentPublic:
    """Reactivate and enroll in one act."""
    student = await _student_in_scope(session, scope, student_id)
    group = None
    if body.group_id is not None:
        group = await session.get(Group, body.group_id)
        if group is None:
            raise HTTPException(status_code=404, detail="Grupo no encontrado")
        ensure_in_scope(scope, group.campus_id)
    await apply_return(session, current_user, student, group=group,
                       plan_subject_ids=body.plan_subject_ids,
                       waive_enrollment_fee=body.waive_enrollment_fee, note=body.note,
                       allow_over_capacity=body.allow_over_capacity)
    await session.commit()
    await session.refresh(student)
    return student


@router.get("/{student_id}/history")
async def student_history_view(
    session: SessionDep, _: CanStudentsRead, scope: CampusScope, student_id: uuid.UUID
) -> dict:
    """Historia del alumno: where they are now and what happened, in order."""
    from app.services.student_history import student_history

    student = await session.get(Student, student_id)
    if student is None or (scope is not None and student.campus_id not in scope):
        raise HTTPException(status_code=404, detail="Alumno no encontrado")
    return await student_history(session, student)


@router.get("/{student_id}/current-group")
async def student_current_group(
    session: SessionDep, _: CanStudentsRead, student_id: uuid.UUID
) -> GroupPublic | None:
    """The group the student really is in: the active one of the highest cuatrimestre."""
    return await current_group(session, student_id)


@router.get("/{student_id}/rvoe-change/proposal")
async def rvoe_change_proposal(
    session: SessionDep, _: CanRvoeCambio, scope: CampusScope, student_id: uuid.UUID,
    from_plan_version_id: uuid.UUID, target_group_id: uuid.UUID,
) -> dict:
    """Cambio de RVOE, step 2: the proposed decision for every subject of the new
    plan below the destination group's cuatrimestre."""
    student, group = await _student_and_group(session, scope, student_id, target_group_id)
    return await change_proposal(session, student, from_plan_version_id, group)


@router.post("/{student_id}/rvoe-change")
async def rvoe_change(
    session: SessionDep, current_user: CanRvoeCambio, scope: CampusScope,
    student_id: uuid.UUID, body: RvoeChangeIn,
) -> dict:
    """Cambio de RVOE: close the current plan, enroll into the destination group and
    apply each subject's decision (convalidar, EQ, REV, cursar ahora, pendiente)."""
    student, group = await _student_and_group(session, scope, student_id, body.target_group_id)
    result = await apply_change(
        session, current_user, student, body.from_plan_version_id, group,
        [d.model_dump() for d in body.decisions],
    )
    await session.commit()
    return result
