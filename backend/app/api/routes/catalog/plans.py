"""Catálogo: RVOE, versiones del plan, materias con seriación y esquema de evaluación."""
import uuid


from fastapi import APIRouter, HTTPException
from sqlmodel import func, select

from app.api.deps import (
    AnyStaff,
    CampusScope,
    CanProgramasEdit,
    SessionDep,
    StaffOrTeacher,
    ensure_in_scope,
)
from app.models import (
    Campus,
    PlanVersionUpdate,
    EvaluationComponent,
    EvaluationComponentCreate,
    EvaluationComponentPublic,
    REPLACEMENT_KINDS,
    PlanSubject,
    PlanSubjectCreate,
    PlanSubjectUpdate,
    PlanSubjectPublic,
    PlanVersion,
    PlanVersionCreate,
    PlanVersionPublic,
    Program,
    Rvoe,
    RvoeCreate,
    RvoePublic,
    RvoeUpdate,
    SubjectPrerequisite,
)
from app.services import audit
from app.services.rvoe_campuses import (
    campus_ids_of,
    campus_map,
    offered_in,
    set_extra_campuses,
)

router = APIRouter()


# --- RVOE (RT-01/02/03) ---------------------------------------------------------

@router.get("/rvoes")
async def list_rvoes(
    session: SessionDep, _: AnyStaff, scope: CampusScope, program_id: uuid.UUID | None = None
) -> list[RvoePublic]:
    q = select(Rvoe).order_by(Rvoe.created_at)
    if scope is not None:
        q = q.where(offered_in(scope))
    if program_id:
        q = q.where(Rvoe.program_id == program_id)
    rvoes = (await session.exec(q)).all()
    campuses = await campus_map(session, rvoes)
    return [RvoePublic(**r.model_dump(), campus_ids=campuses[r.id]) for r in rvoes]


@router.post("/rvoes", status_code=201)
async def create_rvoe(
    session: SessionDep, current_user: CanProgramasEdit, scope: CampusScope, body: RvoeCreate
) -> RvoePublic:
    ensure_in_scope(scope, body.campus_id)  # RVOE lives in a specific campus
    if await session.get(Program, body.program_id) is None:
        raise HTTPException(status_code=404, detail="Carrera no encontrada")
    if await session.get(Campus, body.campus_id) is None:
        raise HTTPException(status_code=404, detail="Plantel no encontrado")
    dup = (
        await session.exec(select(Rvoe).where(Rvoe.agreement_number == body.agreement_number))
    ).first()
    if dup:
        raise HTTPException(status_code=409, detail="Ya existe un RVOE con ese número de acuerdo")
    rvoe = Rvoe(**body.model_dump(exclude={"extra_campus_ids"}))
    session.add(rvoe)
    await session.flush()
    for campus_id in body.extra_campus_ids:
        ensure_in_scope(scope, campus_id)
    await set_extra_campuses(session, rvoe, body.extra_campus_ids)
    audit.record(session, actor=current_user.email, action="rvoe.created",
                 entity="rvoe", entity_id=str(rvoe.id), detail=rvoe.agreement_number)
    await session.commit()
    await session.refresh(rvoe)
    return RvoePublic(**rvoe.model_dump(), campus_ids=await campus_ids_of(session, rvoe))


@router.patch("/rvoes/{rvoe_id}")
async def update_rvoe(
    session: SessionDep, current_user: CanProgramasEdit, rvoe_id: uuid.UUID, body: RvoeUpdate
) -> RvoePublic:
    rvoe = await session.get(Rvoe, rvoe_id)
    if rvoe is None:
        raise HTTPException(status_code=404, detail="RVOE no encontrado")
    changes = body.model_dump(exclude_unset=True)
    extra = changes.pop("extra_campus_ids", None)
    old_status = rvoe.status
    for k, v in changes.items():
        setattr(rvoe, k, v)
    session.add(rvoe)
    if extra is not None:
        await set_extra_campuses(session, rvoe, extra)
    if "status" in changes and changes["status"] != old_status:
        audit.record(session, actor=current_user.email, action="rvoe.status_changed",
                     entity="rvoe", entity_id=str(rvoe.id),
                     detail=f"{old_status} -> {rvoe.status}")
    else:
        audit.record(session, actor=current_user.email, action="rvoe.updated",
                     entity="rvoe", entity_id=str(rvoe.id))
    await session.commit()
    await session.refresh(rvoe)
    return RvoePublic(**rvoe.model_dump(), campus_ids=await campus_ids_of(session, rvoe))


# --- Plan versions (RT-04) -------------------------------------------------------

@router.get("/plan-versions")
async def list_plan_versions(
    session: SessionDep, _: AnyStaff, rvoe_id: uuid.UUID | None = None
) -> list[PlanVersionPublic]:
    q = select(PlanVersion).order_by(PlanVersion.created_at)
    if rvoe_id:
        q = q.where(PlanVersion.rvoe_id == rvoe_id)
    return (await session.exec(q)).all()


@router.post("/plan-versions", status_code=201)
async def create_plan_version(
    session: SessionDep, current_user: CanProgramasEdit, body: PlanVersionCreate
) -> PlanVersionPublic:
    if await session.get(Rvoe, body.rvoe_id) is None:
        raise HTTPException(status_code=404, detail="RVOE no encontrado")
    plan = PlanVersion(**body.model_dump())
    session.add(plan)
    audit.record(session, actor=current_user.email, action="plan_version.created",
                 entity="plan_version", entity_id=str(plan.id), detail=plan.version_label)
    await session.commit()
    await session.refresh(plan)
    return plan


# --- Plan subjects + seriación (RF-C07) -------------------------------------------

async def _subject_public(session: SessionDep, subject: PlanSubject) -> PlanSubjectPublic:
    prereqs = (
        await session.exec(
            select(SubjectPrerequisite.prerequisite_id).where(
                SubjectPrerequisite.subject_id == subject.id
            )
        )
    ).all()
    return PlanSubjectPublic(**subject.model_dump(), prerequisite_ids=list(prereqs))


@router.patch("/plan-versions/{plan_version_id}")
async def update_plan_version(
    session: SessionDep, current_user: CanProgramasEdit, plan_version_id: uuid.UUID,
    body: PlanVersionUpdate,
) -> PlanVersionPublic:
    plan = await session.get(PlanVersion, plan_version_id)
    if plan is None:
        raise HTTPException(status_code=404, detail="Plan de estudios no encontrado")
    changes = {k: v for k, v in body.model_dump(exclude_unset=True).items() if v is not None}
    if "periods_count" in changes:
        top = (
            await session.exec(
                select(func.max(PlanSubject.period_number)).where(PlanSubject.plan_version_id == plan.id)
            )
        ).one()
        if top and changes["periods_count"] < top:
            raise HTTPException(
                status_code=409, detail=f"El plan tiene materias hasta el cuatrimestre {top}"
            )
    if "version_label" in changes:
        changes["version_label"] = changes["version_label"].strip()
        clash = (
            await session.exec(
                select(PlanVersion.id).where(
                    PlanVersion.rvoe_id == plan.rvoe_id,
                    PlanVersion.version_label == changes["version_label"],
                    PlanVersion.id != plan.id,
                )
            )
        ).first()
        if clash:
            raise HTTPException(status_code=409, detail="Ese RVOE ya tiene un plan con esa etiqueta")
    for k, v in changes.items():
        setattr(plan, k, v)
    session.add(plan)
    audit.record(session, actor=current_user.email, action="plan_version.updated",
                 entity="plan_version", entity_id=str(plan.id))
    await session.commit()
    await session.refresh(plan)
    return plan


@router.get("/plan-versions/{plan_version_id}/subjects")
async def list_plan_subjects(
    session: SessionDep, _: StaffOrTeacher, plan_version_id: uuid.UUID
) -> list[PlanSubjectPublic]:
    subjects = (
        await session.exec(
            select(PlanSubject)
            .where(PlanSubject.plan_version_id == plan_version_id)
            .order_by(PlanSubject.period_number, PlanSubject.code)
        )
    ).all()
    return [await _subject_public(session, s) for s in subjects]


@router.post("/plan-subjects", status_code=201)
async def create_plan_subject(
    session: SessionDep, current_user: CanProgramasEdit, body: PlanSubjectCreate
) -> PlanSubjectPublic:
    if await session.get(PlanVersion, body.plan_version_id) is None:
        raise HTTPException(status_code=404, detail="Plan de estudios no encontrado")
    subject = PlanSubject(**body.model_dump(exclude={"prerequisite_ids"}))
    session.add(subject)
    await session.flush()
    for prereq_id in body.prerequisite_ids:
        prereq = await session.get(PlanSubject, prereq_id)
        if prereq is None or prereq.plan_version_id != body.plan_version_id:
            raise HTTPException(status_code=400, detail="Materia seriada inválida")
        session.add(SubjectPrerequisite(subject_id=subject.id, prerequisite_id=prereq_id))
    audit.record(session, actor=current_user.email, action="plan_subject.created",
                 entity="plan_subject", entity_id=str(subject.id), detail=subject.name)
    await session.commit()
    await session.refresh(subject)
    return await _subject_public(session, subject)


@router.patch("/plan-subjects/{subject_id}")
async def update_plan_subject(
    session: SessionDep, current_user: CanProgramasEdit, subject_id: uuid.UUID,
    body: PlanSubjectUpdate,
) -> PlanSubjectPublic:
    """Edit a materia of the plan (name, clave, cuatrimestre, créditos, horas). The
    history keeps pointing at it, so kárdex and actas show the new values."""
    subject = await session.get(PlanSubject, subject_id)
    if subject is None:
        raise HTTPException(status_code=404, detail="Materia no encontrada")
    changes = body.model_dump(exclude_unset=True, exclude_none=True)
    if "code" in changes:
        changes["code"] = changes["code"].strip()
        clash = (
            await session.exec(
                select(PlanSubject).where(
                    PlanSubject.plan_version_id == subject.plan_version_id,
                    PlanSubject.code == changes["code"],
                    PlanSubject.id != subject_id,
                )
            )
        ).first()
        if clash:
            raise HTTPException(status_code=409, detail="Ya existe una materia con esa clave en el plan")
    if "name" in changes:
        changes["name"] = changes["name"].strip()
        if not changes["name"]:
            raise HTTPException(status_code=400, detail="El nombre no puede quedar vacío")
    before = f"{subject.code} — {subject.name}"
    for field, value in changes.items():
        setattr(subject, field, value)
    session.add(subject)
    audit.record(session, actor=current_user.email, action="plan_subject.updated",
                 entity="plan_subject", entity_id=str(subject_id),
                 detail=f"{before} -> {subject.code} — {subject.name}")
    await session.commit()
    await session.refresh(subject)
    return await _subject_public(session, subject)


@router.put("/plan-subjects/{subject_id}/prerequisites")
async def set_prerequisites(
    session: SessionDep,
    current_user: CanProgramasEdit,
    subject_id: uuid.UUID,
    prerequisite_ids: list[uuid.UUID],
) -> PlanSubjectPublic:
    subject = await session.get(PlanSubject, subject_id)
    if subject is None:
        raise HTTPException(status_code=404, detail="Materia no encontrada")
    if subject_id in prerequisite_ids:
        raise HTTPException(status_code=400, detail="Una materia no puede seriarse consigo misma")
    existing = (
        await session.exec(
            select(SubjectPrerequisite).where(SubjectPrerequisite.subject_id == subject_id)
        )
    ).all()
    for link in existing:
        await session.delete(link)
    for prereq_id in prerequisite_ids:
        prereq = await session.get(PlanSubject, prereq_id)
        if prereq is None or prereq.plan_version_id != subject.plan_version_id:
            raise HTTPException(status_code=400, detail="Materia seriada inválida")
        session.add(SubjectPrerequisite(subject_id=subject_id, prerequisite_id=prereq_id))
    audit.record(session, actor=current_user.email, action="plan_subject.prerequisites_set",
                 entity="plan_subject", entity_id=str(subject_id))
    await session.commit()
    return await _subject_public(session, subject)


# --- Evaluation scheme (RF-C02) -----------------------------------------------------

@router.get("/plan-subjects/{subject_id}/evaluation-components")
async def list_evaluation_components(
    session: SessionDep, _: AnyStaff, subject_id: uuid.UUID
) -> list[EvaluationComponentPublic]:
    return (
        await session.exec(
            select(EvaluationComponent)
            .where(EvaluationComponent.plan_subject_id == subject_id)
            .order_by(EvaluationComponent.sequence)
        )
    ).all()


@router.post("/evaluation-components", status_code=201)
async def create_evaluation_component(
    session: SessionDep, current_user: CanProgramasEdit, body: EvaluationComponentCreate
) -> EvaluationComponentPublic:
    if await session.get(PlanSubject, body.plan_subject_id) is None:
        raise HTTPException(status_code=404, detail="Materia no encontrada")
    if body.kind in REPLACEMENT_KINDS:
        # extraordinario / título de suficiencia replace the final, never weigh in it
        body.counts_towards_final = False
        body.weight_pct = 0
    if body.counts_towards_final:
        existing = (
            await session.exec(
                select(EvaluationComponent).where(
                    EvaluationComponent.plan_subject_id == body.plan_subject_id,
                )
            )
        ).all()
        if sum(c.weight_pct for c in existing if c.weighs_in_final) + body.weight_pct > 100.001:
            raise HTTPException(
                status_code=400, detail="La ponderación total excedería el 100%"
            )
    component = EvaluationComponent(**body.model_dump())
    session.add(component)
    audit.record(session, actor=current_user.email, action="evaluation_component.created",
                 entity="evaluation_component", entity_id=str(component.id), detail=component.label)
    await session.commit()
    await session.refresh(component)
    return component


@router.delete("/evaluation-components/{component_id}")
async def delete_evaluation_component(
    session: SessionDep, current_user: CanProgramasEdit, component_id: uuid.UUID
) -> dict:
    component = await session.get(EvaluationComponent, component_id)
    if component is None:
        raise HTTPException(status_code=404, detail="Componente no encontrado")
    await session.delete(component)
    audit.record(session, actor=current_user.email, action="evaluation_component.deleted",
                 entity="evaluation_component", entity_id=str(component_id))
    await session.commit()
    return {"ok": True}
