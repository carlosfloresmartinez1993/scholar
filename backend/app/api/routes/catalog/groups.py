"""Catálogo: grupos, sus materias y profesores, e importación de grupos del calendario."""
import uuid


from fastapi import APIRouter, HTTPException
from sqlmodel import select

from app.api.deps import (
    AnyStaff,
    CampusScope,
    CanGrupos,
    CanGruposEdit,
    CanStudentsRead,
    SessionDep,
    StaffOrTeacher,
    ensure_in_scope,
    is_teacher,
)
from app.models import (
    CalendarGroupsImport,
    Group,
    GroupCreate,
    GroupPublic,
    GroupSubject,
    GroupSubjectCreate,
    GroupSubjectPublic,
    GroupUpdate,
    PlanSubject,
    PlanVersion,
    Term,
)
from app.services import audit
from app.services.calendar_sync import (
    groups_preview,
    import_groups,
    seed_group_subjects,
)
from app.services.rvoe_campuses import (
    group_campus,
)
from app.services.academics import internal_group_clause, require_operable_rvoe

router = APIRouter()


# --- Groups (RT-03) ------------------------------------------------------------------

@router.get("/groups")
async def list_groups(
    session: SessionDep,
    current_user: StaffOrTeacher,
    scope: CampusScope,
    term_id: uuid.UUID | None = None,
    plan_version_id: uuid.UUID | None = None,
    campus_id: uuid.UUID | None = None,
    include_internal: bool = False,
) -> list[GroupPublic]:
    q = select(Group).order_by(Group.code)
    if not include_internal:  # equivalencia/convalidación groups: nobody attends them
        q = q.where(~internal_group_clause())
    teacher = is_teacher(current_user)  # a role limited to its own materias
    if teacher:
        # a profesor may teach in any plantel: they see the groups where they have a
        # materia assigned, wherever it is (not the planteles of their account)
        q = q.where(Group.id.in_(  # type: ignore[attr-defined]
            select(GroupSubject.group_id).where(GroupSubject.teacher_user_id == current_user.id)
        ))
    elif scope is not None:
        q = q.where(Group.campus_id.in_(scope))  # type: ignore[attr-defined]
    if term_id:
        q = q.where(Group.term_id == term_id)
    if plan_version_id:
        q = q.where(Group.plan_version_id == plan_version_id)
    if campus_id:
        if not teacher:
            ensure_in_scope(scope, campus_id)  # a ?campus_id outside membership is 403
        q = q.where(Group.campus_id == campus_id)
    return (await session.exec(q)).all()


@router.get("/groups/{group_id}")
async def get_group(session: SessionDep, _: AnyStaff, group_id: uuid.UUID) -> GroupPublic:
    group = await session.get(Group, group_id)
    if group is None:
        raise HTTPException(status_code=404, detail="Grupo no encontrado")
    return group


async def _validate_promotion_source(
    session: SessionDep, source_id: uuid.UUID, *,
    plan_version_id: uuid.UUID, campus_id: uuid.UUID, period_number: int,
) -> None:
    """A promotion source must be the same plan + plantel and an EARLIER period —
    not an arbitrary/future/unrelated group."""
    source = await session.get(Group, source_id)
    if source is None:
        raise HTTPException(status_code=404, detail="Grupo de origen no encontrado")
    if (
        source.plan_version_id != plan_version_id
        or source.campus_id != campus_id
        or source.period_number >= period_number
    ):
        raise HTTPException(
            status_code=422,
            detail="El grupo de origen debe ser del mismo plan y plantel, de un cuatrimestre anterior",
        )


@router.post("/groups", status_code=201)
async def create_group(
    session: SessionDep, current_user: CanGruposEdit, scope: CampusScope, body: GroupCreate
) -> GroupPublic:
    rvoe = await require_operable_rvoe(session, body.plan_version_id)  # RT-03
    # campus is derived from the plan's RVOE — enforce it is one you belong to
    campus_id = await group_campus(session, rvoe, body.campus_id)
    ensure_in_scope(scope, campus_id)
    if await session.get(Term, body.term_id) is None:
        raise HTTPException(status_code=404, detail="Ciclo no encontrado")
    if body.promotes_from_group_id is not None:
        await _validate_promotion_source(
            session, body.promotes_from_group_id,
            plan_version_id=body.plan_version_id, campus_id=campus_id,
            period_number=body.period_number,
        )
    # a plantel where the plan's RVOE is offered (its main one by default)
    group = Group(**body.model_dump(exclude={"campus_id"}), campus_id=campus_id)
    session.add(group)
    await session.flush()
    seeded = await seed_group_subjects(session, group)
    audit.record(session, actor=current_user.email, action="group.created",
                 entity="group", entity_id=str(group.id),
                 detail=f"{group.code} · {seeded} materias")
    await session.commit()
    await session.refresh(group)
    return group


@router.patch("/groups/{group_id}")
async def update_group(
    session: SessionDep, current_user: CanGruposEdit, group_id: uuid.UUID, body: GroupUpdate
) -> GroupPublic:
    group = await session.get(Group, group_id)
    if group is None:
        raise HTTPException(status_code=404, detail="Grupo no encontrado")
    changes = body.model_dump(exclude_unset=True)
    for key in ("code", "period_number", "is_active"):
        if key in changes and changes[key] is None:
            del changes[key]
    if "code" in changes:
        changes["code"] = changes["code"].strip()
        clash = (
            await session.exec(
                select(Group.id).where(
                    Group.term_id == group.term_id, Group.campus_id == group.campus_id,
                    Group.code == changes["code"], Group.id != group.id,
                )
            )
        ).first()
        if clash:
            raise HTTPException(status_code=409, detail="Ya hay un grupo con esa clave en el ciclo y plantel")
    reseed = False
    if "period_number" in changes and changes["period_number"] != group.period_number:
        if await _group_in_use(session, group):
            raise HTTPException(
                status_code=409,
                detail="El grupo ya tiene alumnos o clases: su cuatrimestre no se puede cambiar",
            )
        plan = await session.get(PlanVersion, group.plan_version_id)
        if plan and changes["period_number"] > plan.periods_count:
            raise HTTPException(status_code=422, detail=f"El plan tiene {plan.periods_count} cuatrimestres")
        reseed = True
    if changes.get("promotes_from_group_id") is not None:
        await _validate_promotion_source(
            session, changes["promotes_from_group_id"],
            plan_version_id=group.plan_version_id, campus_id=group.campus_id,
            period_number=changes.get("period_number", group.period_number),
        )
    for k, v in changes.items():
        setattr(group, k, v)
    session.add(group)
    if reseed:  # the materias of the new cuatrimestre
        for gs in (await session.exec(select(GroupSubject).where(GroupSubject.group_id == group.id))).all():
            await session.delete(gs)
        await session.flush()
        await seed_group_subjects(session, group)
    audit.record(session, actor=current_user.email, action="group.updated",
                 entity="group", entity_id=str(group_id))
    await session.commit()
    await session.refresh(group)
    return group


async def _group_in_use(session: SessionDep, group: Group) -> bool:
    """Students enrolled (in any status), class sessions or actas."""
    from app.models import ClassSession, GradeActa, GroupEnrollment

    if (await session.exec(select(GroupEnrollment.id).where(GroupEnrollment.group_id == group.id))).first():
        return True
    subjects = select(GroupSubject.id).where(GroupSubject.group_id == group.id)
    if (await session.exec(select(ClassSession.id).where(ClassSession.group_subject_id.in_(subjects)))).first():  # type: ignore[attr-defined]
        return True
    return (await session.exec(select(GradeActa.id).where(GradeActa.group_subject_id.in_(subjects)))).first() is not None  # type: ignore[attr-defined]


@router.delete("/groups/{group_id}", status_code=204)
async def delete_group(
    session: SessionDep, current_user: CanGruposEdit, scope: CampusScope, group_id: uuid.UUID
) -> None:
    """Borrar un grupo creado por error. Con alumnos, clases o actas no se puede:
    se desactiva."""
    group = await session.get(Group, group_id)
    if group is None:
        raise HTTPException(status_code=404, detail="Grupo no encontrado")
    ensure_in_scope(scope, group.campus_id)
    if await _group_in_use(session, group):
        raise HTTPException(
            status_code=409, detail="El grupo tiene alumnos, clases o actas: desactívalo en lugar de borrarlo"
        )
    for later in (await session.exec(select(Group).where(Group.promotes_from_group_id == group.id))).all():
        later.promotes_from_group_id = None
        session.add(later)
    for gs in (await session.exec(select(GroupSubject).where(GroupSubject.group_id == group.id))).all():
        await session.delete(gs)
    await session.flush()
    await session.delete(group)
    audit.record(session, actor=current_user.email, action="group.deleted",
                 entity="group", entity_id=str(group_id), detail=group.code)
    await session.commit()


@router.get("/terms/{term_id}/calendar-groups/preview")
async def calendar_groups_preview(
    session: SessionDep, _: CanGrupos, term_id: uuid.UUID
) -> dict:
    """The calendar's groups of this term and what importing each would do."""
    term = await session.get(Term, term_id)
    if term is None:
        raise HTTPException(status_code=404, detail="Ciclo no encontrado")
    return await groups_preview(session, term)


@router.post("/terms/{term_id}/calendar-groups/import")
async def import_calendar_groups(
    session: SessionDep, current_user: CanGruposEdit, scope: CampusScope, term_id: uuid.UUID,
    body: CalendarGroupsImport,
) -> dict:
    """Create the chosen calendar groups in this term (plan and cuatrimestre as
    confirmed in the preview); each stays editable and deletable here."""
    term = await session.get(Term, term_id)
    if term is None:
        raise HTTPException(status_code=404, detail="Ciclo no encontrado")
    result = await import_groups(session, current_user, term, [i.model_dump() for i in body.items], scope)
    await session.commit()
    return result


@router.get("/groups/{group_id}/students")
async def list_group_students(
    session: SessionDep, _: CanStudentsRead, group_id: uuid.UUID
) -> list[dict]:
    """Enrolled students of a group (staff view; the integration API has its own)."""
    from app.models import GroupEnrollment, Student

    rows = (
        await session.exec(
            select(Student, GroupEnrollment)
            .join(GroupEnrollment, GroupEnrollment.student_id == Student.id)
            .where(GroupEnrollment.group_id == group_id)
            .order_by(Student.full_name)
        )
    ).all()
    return [
        {
            "student_id": str(s.id),
            "full_name": s.full_name,
            "curp": s.curp,
            "enrollment_number": s.enrollment_number,
            "kind": e.kind,
            "status": e.status,
            "subjects_only": e.subjects_only,
        }
        for s, e in rows
    ]


@router.get("/groups/{group_id}/subjects")
async def list_group_subjects(
    session: SessionDep, current_user: StaffOrTeacher, group_id: uuid.UUID
) -> list[GroupSubjectPublic]:
    q = select(GroupSubject).where(GroupSubject.group_id == group_id)
    if is_teacher(current_user):
        q = q.where(GroupSubject.teacher_user_id == current_user.id)  # only their materias
    return (await session.exec(q)).all()


@router.post("/group-subjects", status_code=201)
async def create_group_subject(
    session: SessionDep, current_user: CanGruposEdit, body: GroupSubjectCreate
) -> GroupSubjectPublic:
    group = await session.get(Group, body.group_id)
    if group is None:
        raise HTTPException(status_code=404, detail="Grupo no encontrado")
    subject = await session.get(PlanSubject, body.plan_subject_id)
    if subject is None or subject.plan_version_id != group.plan_version_id:
        raise HTTPException(status_code=400, detail="La materia no pertenece al plan del grupo")
    # upsert: groups are seeded with their period's subjects on creation, so
    # "add materia" (e.g. to assign a teacher) updates the existing row.
    group_subject = (
        await session.exec(
            select(GroupSubject).where(
                GroupSubject.group_id == body.group_id,
                GroupSubject.plan_subject_id == body.plan_subject_id,
            )
        )
    ).first()
    if group_subject:
        group_subject.teacher_user_id = body.teacher_user_id
        group_subject.schedule_text = body.schedule_text
    else:
        group_subject = GroupSubject(**body.model_dump())
    session.add(group_subject)
    audit.record(session, actor=current_user.email, action="group_subject.created",
                 entity="group_subject", entity_id=str(group_subject.id))
    await session.commit()
    await session.refresh(group_subject)
    return group_subject


@router.patch("/group-subjects/{group_subject_id}")
async def update_group_subject(
    session: SessionDep,
    current_user: CanGruposEdit,
    group_subject_id: uuid.UUID,
    body: GroupSubjectCreate,
) -> GroupSubjectPublic:
    group_subject = await session.get(GroupSubject, group_subject_id)
    if group_subject is None:
        raise HTTPException(status_code=404, detail="Materia de grupo no encontrada")
    if body.plan_subject_id != group_subject.plan_subject_id:
        group = await session.get(Group, group_subject.group_id)
        subject = await session.get(PlanSubject, body.plan_subject_id)
        if subject is None or group is None or subject.plan_version_id != group.plan_version_id:
            raise HTTPException(status_code=400, detail="La materia no pertenece al plan del grupo")
        group_subject.plan_subject_id = body.plan_subject_id
    group_subject.teacher_user_id = body.teacher_user_id
    group_subject.schedule_text = body.schedule_text
    session.add(group_subject)
    audit.record(session, actor=current_user.email, action="group_subject.updated",
                 entity="group_subject", entity_id=str(group_subject_id))
    await session.commit()
    await session.refresh(group_subject)
    return group_subject
