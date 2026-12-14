"""Alumnos: inscripción con el asistente, alta masiva y promoción de ciclo."""

from fastapi import APIRouter, BackgroundTasks, HTTPException, UploadFile

from app.api.deps import (
    CampusScope,
    CanInscripcionesEdit,
    CanPromocionCiclo,
    SessionDep,
    ensure_in_scope,
)
from app.api.routes.catalog import get_default_institution
from pydantic import ValidationError
from sqlalchemy.exc import IntegrityError, SQLAlchemyError

from app.models import (
    BulkIntakeError,
    BulkIntakeIn,
    BulkIntakeResult,
    Group,
    GroupEnrollmentPublic,
    RosterParseResult,
    StudentCreate,
    StudentPublic,
    WizardIntakeIn,
    WizardIntakeResult,
)
from app.services import audit
from app.services.email import send_email
from app.services.enrollment import (
    create_student_core,
    enroll_student_core,
)
from app.services.portal import credentials_email, grant_portal_access
from app.services.promotion import promote_cycle
from app.services.roster_import import normalize_date, normalize_sex, parse_roster

router = APIRouter()


# what the inscripción asks for (INUE): besides the CURP and the name. The photo is
# required by the wizard too, but it is uploaded right after this call.
INTAKE_REQUIRED = (
    ("sex", "sexo"), ("birth_date", "fecha de nacimiento"),
    ("birth_state", "estado de nacimiento"), ("street", "calle"), ("email", "email"),
    ("phone", "teléfono móvil"), ("previous_school", "escuela de procedencia"),
)


@router.post("/intake", status_code=201)
async def wizard_intake(
    session: SessionDep,
    current_user: CanInscripcionesEdit,
    scope: CampusScope,
    body: WizardIntakeIn,
    background: BackgroundTasks,
) -> WizardIntakeResult:
    """One submit from the inscripciones wizard: create the student (full
    capture, relatives included) and enroll them into the group — matrícula,
    plan enrollment and auto-billing reuse the existing service logic. With
    enable_portal_access the alumno account is created in the same
    transaction and the credentials are emailed after commit."""
    institution = await get_default_institution(session)
    group = await session.get(Group, body.group_id)
    if group is None:
        raise HTTPException(status_code=404, detail="Grupo no encontrado")
    ensure_in_scope(scope, group.campus_id)
    missing = [label for field, label in INTAKE_REQUIRED
               if not str(getattr(body.student, field, "") or "").strip()]
    if missing:
        raise HTTPException(status_code=422, detail=f"Faltan datos obligatorios: {', '.join(missing)}")
    student = await create_student_core(session, institution, body.student, current_user.email)
    enrollment = await enroll_student_core(
        session, current_user, student, group,
        override_prerequisites=body.override_prerequisites,
        waive_enrollment_fee=body.waive_enrollment_fee,
        enforce_capacity=True, allow_over_capacity=body.allow_over_capacity,
    )
    portal_message: tuple[str, dict] | None = None
    if body.enable_portal_access:
        user, password = await grant_portal_access(session, student, current_user.email)
        portal_message = (user.email, credentials_email(student.full_name, user.email, password))
    await session.commit()
    if portal_message:
        to, message = portal_message
        background.add_task(send_email, to=to, **message)
    await session.refresh(student)
    await session.refresh(enrollment)
    return WizardIntakeResult(
        student=StudentPublic.model_validate(student),
        enrollment=GroupEnrollmentPublic.model_validate(enrollment),
    )


def _opt(value: str | None) -> str | None:
    """Blank roster cells mean 'not provided', not an empty value."""
    if value is None:
        return None
    value = value.strip()
    return value or None


ROSTER_MAX_BYTES = 10 * 1024 * 1024


@router.post("/bulk-intake/parse")
async def parse_bulk_intake_file(
    _: CanInscripcionesEdit, file: UploadFile
) -> RosterParseResult:
    """Parse a roster export (servoescolar.mx .xlsx, or any .xlsx/.csv) into a
    cell grid plus the detected column→field mapping, without touching the DB.
    The UI previews it, lets staff fix the mapping, then posts the rows to
    /bulk-intake."""
    data = await file.read(ROSTER_MAX_BYTES + 1)
    if len(data) > ROSTER_MAX_BYTES:
        raise HTTPException(status_code=413, detail="Archivo demasiado grande (máx. 10 MB)")
    if not data:
        raise HTTPException(status_code=400, detail="Archivo vacío")
    return RosterParseResult(**parse_roster(data, file.filename, file.content_type))


@router.post("/bulk-intake", status_code=201)
async def bulk_intake(
    session: SessionDep, current_user: CanInscripcionesEdit, scope: CampusScope, body: BulkIntakeIn
) -> BulkIntakeResult:
    """Onboard a whole cohort of NEW students into one group: create + enroll +
    auto-bill each row. Existing CURPs are rejected (enroll them via the group
    flow). Each row commits on its own, so a bad row never rolls back the good
    ones; failures come back with a reason."""
    institution = await get_default_institution(session)
    group = await session.get(Group, body.group_id)
    if group is None:
        raise HTTPException(status_code=404, detail="Grupo no encontrado")
    ensure_in_scope(scope, group.campus_id)
    enrolled = 0
    errors: list[BulkIntakeError] = []
    seen: set[str] = set()
    for i, row in enumerate(body.rows, start=1):
        curp = row.curp.strip().upper()
        if curp in seen:
            errors.append(BulkIntakeError(row=i, curp=curp, detail="CURP duplicada en el archivo"))
            continue
        seen.add(curp)
        try:
            # SAVEPOINT per row: a bad row rolls back only its own work, and the
            # shared objects (institution/group) stay live — no per-row commit that
            # would expire them mid-loop. One commit at the end persists the good rows.
            async with session.begin_nested():
                student_in = StudentCreate(
                    curp=curp, full_name=row.full_name.strip(),
                    email=row.email.strip(), phone=(row.phone or "").strip(),
                    first_names=_opt(row.first_names),
                    last_name_p=_opt(row.last_name_p),
                    last_name_m=_opt(row.last_name_m),
                    sex=normalize_sex(row.sex, curp),
                    birth_date=normalize_date(row.birth_date),
                    campus_id=group.campus_id,
                )
                student = await create_student_core(
                    session, institution, student_in, current_user.email,
                    enrollment_number=_opt(row.enrollment_number),
                )
                await enroll_student_core(
                    session, current_user, student, group,
                    override_prerequisites=body.override_prerequisites,
                    waive_enrollment_fee=body.waive_enrollment_fee,
                    enforce_capacity=True, allow_over_capacity=body.allow_over_capacity,
                )
            enrolled += 1
        except IntegrityError:
            # concurrent request won a uq_student_curp / uq_student_matricula race;
            # the SAVEPOINT rolled this row back, so the good rows are untouched
            errors.append(BulkIntakeError(
                row=i, curp=curp,
                detail="Conflicto de integridad (CURP o matrícula duplicada)",
            ))
        except (HTTPException, ValidationError, ValueError) as e:
            detail = e.detail if isinstance(e, HTTPException) else str(e)
            errors.append(BulkIntakeError(row=i, curp=curp, detail=detail))
        except SQLAlchemyError:
            # any other DB-level rejection (a value too long for its column…):
            # the SAVEPOINT rolled this row back, so it must not take the batch
            errors.append(BulkIntakeError(
                row=i, curp=curp, detail="La fila fue rechazada por la base de datos",
            ))
    audit.record(
        session, actor=current_user.email, action="bulk_intake.completed",
        entity="group", entity_id=str(group.id),
        detail=f"{enrolled} inscritos, {len(errors)} errores",
    )
    await session.commit()
    return BulkIntakeResult(enrolled=enrolled, errors=errors)


@router.post("/promote-cycle")
async def promote_cycle_endpoint(
    session: SessionDep, current_user: CanPromocionCiclo, dry_run: bool = True
) -> dict:
    """Preview (dry_run=true, default) or run cycle promotion: enroll + bill each
    linked next-term group's passing, continuing students (reinscripción). Scoped
    to the caller's institution (the cron runs it globally)."""
    institution = await get_default_institution(session)
    return await promote_cycle(
        session, current_user, institution_id=institution.id, dry_run=dry_run
    )
