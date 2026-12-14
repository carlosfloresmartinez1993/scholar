"""Catálogo: carreras y su vínculo con el calendario (calendar.inue.online)."""
import uuid


from fastapi import APIRouter, HTTPException
from sqlmodel import or_, select

from app.api.deps import (
    AnyStaff,
    CampusScope,
    CanPlantelesEdit,
    CanProgramas,
    CanProgramasEdit,
    SessionDep,
)
from app.models import (
    CalendarProgramsImport,
    Program,
    ProgramCreate,
    ProgramPublic,
    ProgramUpdate,
    Rvoe,
    Term,
)
from app.services import audit, calendar
from app.services.calendar_sync import (
    import_programs,
    programs_preview,
    sync_campuses,
)
from app.services.levels import require_level
from app.services.rvoe_campuses import (
    campus_map,
    offered_in,
)
from app.api.routes.catalog.common import get_default_institution

router = APIRouter()


# --- Programs ------------------------------------------------------------------

@router.get("/programs")
async def list_programs(
    session: SessionDep, _: AnyStaff, scope: CampusScope
) -> list[ProgramPublic]:
    q = select(Program).order_by(Program.name)
    # Programs carry campus only via their RVOEs: with a campus chosen, a program
    # shows when it has an RVOE there — or none yet (just created or imported: it
    # has to be visible to capture its first RVOE).
    if scope is not None:
        q = q.where(
            or_(
                Program.id.in_(  # type: ignore[attr-defined]
                    select(Rvoe.program_id).where(offered_in(scope))
                ),
                ~Program.id.in_(select(Rvoe.program_id)),  # type: ignore[attr-defined]
            )
        )
    programs = (await session.exec(q)).all()
    rvoes = (await session.exec(select(Rvoe).order_by(Rvoe.created_at))).all()
    campuses = await campus_map(session, rvoes)
    by_program: dict = {}
    for rvoe in rvoes:
        by_program.setdefault(rvoe.program_id, []).append(
            {"id": rvoe.id, "agreement_number": rvoe.agreement_number, "campus_ids": campuses[rvoe.id]}
        )
    return [ProgramPublic(**p.model_dump(), rvoes=by_program.get(p.id, [])) for p in programs]


@router.post("/programs", status_code=201)
async def create_program(
    session: SessionDep, current_user: CanProgramasEdit, body: ProgramCreate
) -> ProgramPublic:
    institution = await get_default_institution(session)
    await require_level(session, institution.id, body.level)
    code = body.code.strip()
    if (await session.exec(
        select(Program.id).where(Program.institution_id == institution.id, Program.code == code)
    )).first():
        raise HTTPException(status_code=409, detail="Ya existe una carrera con esa clave")
    program = Program(**body.model_dump(exclude={"code"}), code=code, institution_id=institution.id)
    session.add(program)
    audit.record(session, actor=current_user.email, action="program.created",
                 entity="program", entity_id=str(program.id), detail=program.name)
    await session.commit()
    await session.refresh(program)
    return program


@router.patch("/programs/{program_id}")
async def update_program(
    session: SessionDep,
    current_user: CanProgramasEdit,
    program_id: uuid.UUID,
    body: ProgramUpdate,
) -> ProgramPublic:
    program = await session.get(Program, program_id)
    if program is None:
        raise HTTPException(status_code=404, detail="Carrera no encontrada")
    changes = body.model_dump(exclude_unset=True)
    if changes.get("level") is not None and changes["level"] != program.level:
        await require_level(session, program.institution_id, changes["level"])
    if changes.get("code") is not None:
        changes["code"] = changes["code"].strip()
        clash = (
            await session.exec(
                select(Program.id).where(
                    Program.institution_id == program.institution_id,
                    Program.code == changes["code"], Program.id != program.id,
                )
            )
        ).first()
        if clash:
            raise HTTPException(status_code=409, detail="Ya existe una carrera con esa clave")
    if changes.get("name") is not None:
        changes["name"] = changes["name"].strip()
    for k, v in changes.items():
        if v is None and k != "calendar_program_id":
            continue  # only the calendar link can be cleared
        setattr(program, k, v)
    session.add(program)
    audit.record(session, actor=current_user.email, action="program.updated",
                 entity="program", entity_id=str(program_id))
    await session.commit()
    await session.refresh(program)
    return program


# --- Calendar system (calendar.inue.online) — linking catalogs ------------------

@router.get("/calendar/campuses")
async def list_calendar_campuses(_: AnyStaff) -> list[dict]:
    """Campuses of the calendar system (to link Campus.calendar_campus_id)."""
    return await calendar.get_campuses()


@router.get("/calendar/programs")
async def list_calendar_programs(_: AnyStaff) -> list[dict]:
    """Programs of the calendar system (to link Program.calendar_program_id)."""
    return await calendar.get_programs()


@router.get("/calendar/terms")
async def list_calendar_terms(session: SessionDep, _: AnyStaff) -> list[dict]:
    """Terms of the calendar system, flagged with whether they're already imported
    into scholar — so staff import a period instead of retyping its dates."""
    terms = await calendar.get_terms()
    imported = set(
        (
            await session.exec(
                select(Term.calendar_term_id).where(Term.calendar_term_id.is_not(None))  # type: ignore[union-attr]
            )
        ).all()
    )
    for t in terms:
        t["imported"] = str(t.get("id")) in {str(i) for i in imported}
    return terms


@router.post("/campuses/sync-calendar")
async def sync_campuses_from_calendar(session: SessionDep, current_user: CanPlantelesEdit) -> dict:
    """Bring the calendar's campuses: create the missing ones, link the matching
    ones; a campus already linked is never overwritten."""
    result = await sync_campuses(session, current_user, await get_default_institution(session))
    await session.commit()
    return result


@router.get("/calendar/programs/preview")
async def calendar_programs_preview(session: SessionDep, _: CanProgramas) -> list[dict]:
    """The calendar's programs and what importing each would do."""
    return await programs_preview(session, await get_default_institution(session))


@router.post("/programs/import-calendar")
async def import_programs_from_calendar(
    session: SessionDep, current_user: CanProgramasEdit, body: CalendarProgramsImport
) -> dict:
    """Copy the chosen calendar programs into scholar (or link the existing ones)."""
    result = await import_programs(
        session, current_user, await get_default_institution(session), body.calendar_program_ids
    )
    await session.commit()
    return result


@router.get("/calendar/groups")
async def list_calendar_groups(
    _: AnyStaff,
    term_id: uuid.UUID | None = None,
    program_id: uuid.UUID | None = None,
) -> list[dict]:
    """Groups of the calendar system (to link Group.calendar_group_id)."""
    return await calendar.get_groups(term_id=term_id, program_id=program_id)
