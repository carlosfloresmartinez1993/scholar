"""Academic catalog: institution, campus, programs, RVOE, plan versions, subjects, terms, groups.

RVOE is the master entity (RT-01/RT-02): one per Program + Modality + Campus.
Plan versions hang off an RVOE (RT-04) so old generations keep their curriculum.
"""
import uuid
from datetime import date, datetime
from enum import Enum

from sqlalchemy import JSON, Column
from sqlmodel import Field, SQLModel, UniqueConstraint

from app.models.common import utcnow


class Modality(str, Enum):
    escolarizada = "escolarizada"
    no_escolarizada = "no_escolarizada"
    mixta = "mixta"


# Niveles educativos: an editable catalog (each school offers its own). These
# are the ones a new institution starts with; a program stores the level's code.
DEFAULT_EDUCATION_LEVELS = [
    ("preescolar", "Preescolar", 10),
    ("primaria", "Primaria", 20),
    ("secundaria", "Secundaria", 30),
    ("bachillerato", "Bachillerato", 40),
    ("tsu", "TSU", 50),
    ("licenciatura", "Licenciatura", 60),
    ("especialidad", "Especialidad", 70),
    ("maestria", "Maestría", 80),
    ("doctorado", "Doctorado", 90),
]


class EducationLevelBase(SQLModel):
    name: str = Field(min_length=1, max_length=64)
    sort_order: int = Field(default=0, ge=0, le=10000)
    is_active: bool = True


class EducationLevel(EducationLevelBase, table=True):
    __tablename__ = "education_levels"
    __table_args__ = (UniqueConstraint("institution_id", "code", name="uq_education_level_code"),)
    id: uuid.UUID = Field(default_factory=uuid.uuid4, primary_key=True)
    institution_id: uuid.UUID = Field(foreign_key="institutions.id", index=True)
    code: str = Field(max_length=32)  # what programs store; fixed once created


class EducationLevelCreate(SQLModel):
    code: str = Field(min_length=1, max_length=32)
    name: str = Field(min_length=1, max_length=64)
    sort_order: int = Field(default=0, ge=0, le=10000)


class EducationLevelUpdate(SQLModel):
    name: str | None = Field(default=None, min_length=1, max_length=64)
    sort_order: int | None = Field(default=None, ge=0, le=10000)
    is_active: bool | None = None


class EducationLevelPublic(EducationLevelBase):
    id: uuid.UUID
    code: str


class RvoeAuthority(str, Enum):
    federal = "federal"
    estatal = "estatal"


class RvoeStatus(str, Enum):
    vigente = "vigente"
    en_tramite_modificacion = "en_tramite_modificacion"
    cancelado = "cancelado"
    no_autorizado = "no_autorizado"


class PeriodType(str, Enum):
    semestral = "semestral"
    cuatrimestral = "cuatrimestral"
    anual = "anual"


# --- Institution / Campus (RT-05, RNF-02: multi-tenant ready) ---------------

class InstitutionBase(SQLModel):
    name: str = Field(max_length=255)
    short_name: str = Field(max_length=64)
    # Datos fiscales para recibos/comprobantes (encabezado del ticket)
    rfc: str = Field(default="", max_length=13)
    fiscal_address: str = Field(default="", max_length=512)
    # Treasury config (RF-T06/T07)
    late_fee_pct: float = Field(default=0.0, ge=0)
    late_fee_grace_days: int = Field(default=0, ge=0)
    block_documents_on_debt: bool = True
    # Reglamento: subjects of the cuatrimestre that ends a student may have failed and
    # still be promoted to the next one (0 = must pass them all)
    max_failed_to_promote: int = Field(default=0, ge=0, le=20)
    # Beca percentages pre-authorized by Dirección (RF-T05): a beca created with
    # one of these activates immediately — no per-scholarship sign-off at caja.
    # Edited only via PUT /treasury/scholarship-pcts (Authorizer), not the
    # institution PATCH.
    scholarship_pcts: list[float] = Field(
        default_factory=list, sa_column=Column(JSON, nullable=False, server_default="[]")
    )


class Institution(InstitutionBase, table=True):
    __tablename__ = "institutions"
    id: uuid.UUID = Field(default_factory=uuid.uuid4, primary_key=True)
    created_at: datetime = Field(default_factory=utcnow)


class InstitutionPublic(InstitutionBase):
    id: uuid.UUID


class InstitutionUpdate(SQLModel):
    name: str | None = None
    short_name: str | None = None
    rfc: str | None = None
    fiscal_address: str | None = None
    late_fee_pct: float | None = None
    late_fee_grace_days: int | None = None
    block_documents_on_debt: bool | None = None
    max_failed_to_promote: int | None = Field(default=None, ge=0, le=20)


class CampusBase(SQLModel):
    name: str = Field(max_length=255)
    address: str = Field(default="", max_length=512)
    is_active: bool = True


class Campus(CampusBase, table=True):
    __tablename__ = "campuses"
    id: uuid.UUID = Field(default_factory=uuid.uuid4, primary_key=True)
    institution_id: uuid.UUID = Field(foreign_key="institutions.id", index=True)
    # id of the matching campus in the calendar system (no FK: other database)
    calendar_campus_id: uuid.UUID | None = Field(default=None)
    created_at: datetime = Field(default_factory=utcnow)
    # logo printed on the kárdex of this campus' students (file in UPLOADS_DIR)
    logo_path: str | None = Field(default=None, max_length=1024)
    logo_content_type: str | None = Field(default=None, max_length=64)
    logo_updated_at: datetime | None = None


class CampusSigner(SQLModel, table=True):
    """Who signs this plantel's documents (director, jefe de Servicios Escolares…).
    Those marked «firma constancias» sign the constancia de estudios."""
    __tablename__ = "campus_signers"
    id: uuid.UUID = Field(default_factory=uuid.uuid4, primary_key=True)
    campus_id: uuid.UUID = Field(foreign_key="campuses.id", index=True)
    name: str = Field(max_length=255)
    position: str = Field(max_length=128)  # cargo: «Director», «Jefa de Servicios Escolares»
    signs_constancias: bool = True
    sort_order: int = 0


class CampusSignerIn(SQLModel):
    name: str = Field(min_length=1, max_length=255)
    position: str = Field(min_length=1, max_length=128)
    signs_constancias: bool = True


class CampusCreate(CampusBase):
    institution_id: uuid.UUID | None = None  # defaults to the single institution


class CampusUpdate(SQLModel):
    name: str | None = Field(default=None, min_length=1, max_length=255)
    address: str | None = Field(default=None, max_length=512)
    is_active: bool | None = None
    calendar_campus_id: uuid.UUID | None = None


class CalendarProgramsImport(SQLModel):
    """Carreras del calendario a copiar (o vincular) en scholar."""
    calendar_program_ids: list[uuid.UUID]


class CampusPublic(CampusBase):
    id: uuid.UUID
    institution_id: uuid.UUID
    calendar_campus_id: uuid.UUID | None = None
    logo_updated_at: datetime | None = None  # set when it has a logo


# --- Program / RVOE (RT-01, RT-02, RT-03) ------------------------------------

class ProgramBase(SQLModel):
    code: str = Field(max_length=32)
    name: str = Field(max_length=255)
    level: str = Field(max_length=32)  # code of an EducationLevel


class Program(ProgramBase, table=True):
    __tablename__ = "programs"
    __table_args__ = (UniqueConstraint("institution_id", "code", name="uq_program_code"),)
    id: uuid.UUID = Field(default_factory=uuid.uuid4, primary_key=True)
    institution_id: uuid.UUID = Field(foreign_key="institutions.id", index=True)
    is_active: bool = True
    # id of the matching program in the calendar system (no FK: other database)
    calendar_program_id: uuid.UUID | None = Field(default=None)
    created_at: datetime = Field(default_factory=utcnow)


class ProgramCreate(ProgramBase):
    pass


class ProgramUpdate(SQLModel):
    code: str | None = Field(default=None, min_length=1, max_length=32)
    name: str | None = Field(default=None, min_length=1, max_length=255)
    level: str | None = Field(default=None, min_length=1, max_length=32)
    is_active: bool | None = None
    calendar_program_id: uuid.UUID | None = None


class ProgramPublic(ProgramBase):
    id: uuid.UUID
    institution_id: uuid.UUID
    is_active: bool
    calendar_program_id: uuid.UUID | None = None
    rvoes: list["ProgramRvoeSummary"] = []  # its RVOE and their planteles (list only)


class RvoeBase(SQLModel):
    agreement_number: str = Field(max_length=64)  # número de acuerdo/oficio
    authority: RvoeAuthority
    modality: Modality
    issue_date: date
    valid_until: date | None = None  # vigencia, si aplica
    status: RvoeStatus = RvoeStatus.vigente
    notes: str = Field(default="", max_length=1024)


class Rvoe(RvoeBase, table=True):
    __tablename__ = "rvoes"
    __table_args__ = (
        UniqueConstraint("agreement_number", name="uq_rvoe_agreement"),
    )
    id: uuid.UUID = Field(default_factory=uuid.uuid4, primary_key=True)
    program_id: uuid.UUID = Field(foreign_key="programs.id", index=True)
    campus_id: uuid.UUID = Field(foreign_key="campuses.id", index=True)
    created_at: datetime = Field(default_factory=utcnow)

    def is_operable(self) -> bool:
        """RT-03: only a 'vigente' RVOE allows groups, enrollments and official documents."""
        return self.status == RvoeStatus.vigente


class RvoeCampus(SQLModel, table=True):
    """Other planteles where the same RVOE (same plan) is offered."""
    __tablename__ = "rvoe_campuses"
    rvoe_id: uuid.UUID = Field(foreign_key="rvoes.id", primary_key=True)
    campus_id: uuid.UUID = Field(foreign_key="campuses.id", primary_key=True, index=True)


class RvoeCreate(RvoeBase):
    program_id: uuid.UUID
    campus_id: uuid.UUID  # main plantel
    extra_campus_ids: list[uuid.UUID] = []  # other planteles with the same RVOE


class RvoeUpdate(SQLModel):
    extra_campus_ids: list[uuid.UUID] | None = None  # replaces the other planteles
    agreement_number: str | None = None
    authority: RvoeAuthority | None = None
    issue_date: date | None = None
    valid_until: date | None = None
    status: RvoeStatus | None = None
    notes: str | None = None


class RvoePublic(RvoeBase):
    id: uuid.UUID
    program_id: uuid.UUID
    campus_id: uuid.UUID
    campus_ids: list[uuid.UUID] = []  # every plantel where it applies, main first


class ProgramRvoeSummary(SQLModel):
    id: uuid.UUID
    agreement_number: str
    campus_ids: list[uuid.UUID]


# --- Plan versions and subjects (RT-04, RF-C07) ------------------------------

class PlanVersionBase(SQLModel):
    version_label: str = Field(max_length=32)  # e.g. "2024"
    period_type: PeriodType = PeriodType.cuatrimestral
    periods_count: int = Field(default=9, ge=1, le=20)  # semestres/cuatrimestres del plan
    min_attendance_pct: float = Field(default=80.0, ge=0, le=100)  # RF-A02, varies by modality via RVOE
    is_active: bool = True


class PlanVersion(PlanVersionBase, table=True):
    __tablename__ = "plan_versions"
    __table_args__ = (UniqueConstraint("rvoe_id", "version_label", name="uq_plan_version"),)
    id: uuid.UUID = Field(default_factory=uuid.uuid4, primary_key=True)
    rvoe_id: uuid.UUID = Field(foreign_key="rvoes.id", index=True)
    created_at: datetime = Field(default_factory=utcnow)


class PlanVersionCreate(PlanVersionBase):
    rvoe_id: uuid.UUID


class PlanVersionUpdate(SQLModel):
    version_label: str | None = Field(default=None, min_length=1, max_length=32)
    period_type: PeriodType | None = None
    periods_count: int | None = Field(default=None, ge=1, le=20)
    min_attendance_pct: float | None = Field(default=None, ge=0, le=100)
    is_active: bool | None = None


class PlanVersionPublic(PlanVersionBase):
    id: uuid.UUID
    rvoe_id: uuid.UUID


class PlanSubjectBase(SQLModel):
    code: str = Field(max_length=32)
    name: str = Field(max_length=255)
    period_number: int = Field(ge=1, le=20)  # cuatrimestre/semestre en el mapa curricular
    credits: float = Field(ge=0)
    theory_hours: float = Field(default=0, ge=0)
    practice_hours: float = Field(default=0, ge=0)


class PlanSubject(PlanSubjectBase, table=True):
    __tablename__ = "plan_subjects"
    __table_args__ = (UniqueConstraint("plan_version_id", "code", name="uq_plan_subject_code"),)
    id: uuid.UUID = Field(default_factory=uuid.uuid4, primary_key=True)
    plan_version_id: uuid.UUID = Field(foreign_key="plan_versions.id", index=True)


class PlanSubjectCreate(PlanSubjectBase):
    plan_version_id: uuid.UUID
    prerequisite_ids: list[uuid.UUID] = []


class PlanSubjectUpdate(SQLModel):
    code: str | None = Field(default=None, max_length=32)
    name: str | None = Field(default=None, max_length=255)
    period_number: int | None = Field(default=None, ge=1, le=20)
    credits: float | None = Field(default=None, ge=0)
    theory_hours: float | None = Field(default=None, ge=0)
    practice_hours: float | None = Field(default=None, ge=0)


class PlanSubjectPublic(PlanSubjectBase):
    id: uuid.UUID
    plan_version_id: uuid.UUID
    prerequisite_ids: list[uuid.UUID] = []


class SubjectPrerequisite(SQLModel, table=True):
    """Seriación (RF-C07): subject requires prerequisite passed before enrollment."""
    __tablename__ = "subject_prerequisites"
    subject_id: uuid.UUID = Field(foreign_key="plan_subjects.id", primary_key=True)
    prerequisite_id: uuid.UUID = Field(foreign_key="plan_subjects.id", primary_key=True)


# --- Terms (RT-06) ------------------------------------------------------------

class TermBase(SQLModel):
    name: str = Field(max_length=64)  # e.g. "2026-2 SEP-DIC"
    period_type: PeriodType = PeriodType.cuatrimestral
    start_date: date
    end_date: date
    is_open: bool = True  # never forces a formal "close" (RT-06)
    grade_capture_open: bool = False  # RF-C01: Servicios Escolares enables the capture window


class Term(TermBase, table=True):
    __tablename__ = "terms"
    __table_args__ = (
        UniqueConstraint("institution_id", "name", "period_type", name="uq_term_name"),
        # one scholar term per calendar term (NULLs distinct, so unlinked terms are
        # unconstrained). Backstops the import pre-check against concurrent imports.
        UniqueConstraint("institution_id", "calendar_term_id", name="uq_term_calendar"),
    )
    id: uuid.UUID = Field(default_factory=uuid.uuid4, primary_key=True)
    institution_id: uuid.UUID = Field(foreign_key="institutions.id", index=True)
    # link to the calendar system's term (no FK: other database). When set, the
    # dates come from the calendar — the source of truth for periods.
    calendar_term_id: uuid.UUID | None = Field(default=None)
    created_at: datetime = Field(default_factory=utcnow)


class TermCreate(TermBase):
    pass


class TermImport(SQLModel):
    """Create a Scholar term from a calendar term (dates pulled from the calendar)."""
    calendar_term_id: uuid.UUID


class TermUpdate(SQLModel):
    name: str | None = None
    start_date: date | None = None
    end_date: date | None = None
    is_open: bool | None = None
    grade_capture_open: bool | None = None


class TermPublic(TermBase):
    id: uuid.UUID
    institution_id: uuid.UUID
    calendar_term_id: uuid.UUID | None = None


# --- Groups (RT-03) -----------------------------------------------------------

class GroupBase(SQLModel):
    code: str = Field(max_length=32)  # e.g. "LD-3A"
    period_number: int = Field(default=1, ge=1, le=20)
    is_active: bool = True
    # cupo: how many students fit; empty = no limit. Enrolling past it asks to confirm.
    capacity: int | None = Field(default=None, ge=1, le=1000)


class Group(GroupBase, table=True):
    __tablename__ = "groups"
    # Servo Grupo key = (Ciclo, Plantel, Clave): same code may repeat across campuses.
    __table_args__ = (
        UniqueConstraint("term_id", "campus_id", "code", name="uq_group_code"),
        # a source group promotes into at most one next-term group (NULLs distinct,
        # so unlinked groups are unconstrained) — prevents double-promote/double-bill.
        UniqueConstraint("promotes_from_group_id", name="uq_group_promotes_from"),
    )
    id: uuid.UUID = Field(default_factory=uuid.uuid4, primary_key=True)
    plan_version_id: uuid.UUID = Field(foreign_key="plan_versions.id", index=True)
    term_id: uuid.UUID = Field(foreign_key="terms.id", index=True)
    campus_id: uuid.UUID = Field(foreign_key="campuses.id", index=True)
    # id of the matching group in the calendar system (no FK: other database)
    calendar_group_id: uuid.UUID | None = Field(default=None)
    # the previous-term group whose passing students promote INTO this one — the
    # explicit link the cycle-promotion cron follows (RF-C: reinscripción).
    promotes_from_group_id: uuid.UUID | None = Field(default=None, foreign_key="groups.id")
    created_at: datetime = Field(default_factory=utcnow)


class GroupCreate(GroupBase):
    plan_version_id: uuid.UUID
    term_id: uuid.UUID
    promotes_from_group_id: uuid.UUID | None = None
    # one of the planteles of the plan's RVOE; by default its main one
    campus_id: uuid.UUID | None = None


class GroupUpdate(SQLModel):
    code: str | None = Field(default=None, min_length=1, max_length=32)
    capacity: int | None = Field(default=None, ge=1, le=1000)
    period_number: int | None = Field(default=None, ge=1, le=20)
    is_active: bool | None = None
    calendar_group_id: uuid.UUID | None = None
    promotes_from_group_id: uuid.UUID | None = None


class CalendarGroupImportItem(SQLModel):
    calendar_group_id: uuid.UUID
    plan_version_id: uuid.UUID
    period_number: int = Field(ge=1, le=20)
    code: str = Field(min_length=1, max_length=32)


class CalendarGroupsImport(SQLModel):
    """Grupos del calendario a crear en un ciclo de scholar."""
    items: list[CalendarGroupImportItem]


class GroupPublic(GroupBase):
    id: uuid.UUID
    plan_version_id: uuid.UUID
    term_id: uuid.UUID
    campus_id: uuid.UUID
    calendar_group_id: uuid.UUID | None = None
    promotes_from_group_id: uuid.UUID | None = None


class GroupSubjectBase(SQLModel):
    schedule_text: str = Field(default="", max_length=255)  # display-only; calendar system owns scheduling


class GroupSubject(GroupSubjectBase, table=True):
    """A subject taught in a group, optionally assigned to a teacher user (RF-C01)."""
    __tablename__ = "group_subjects"
    __table_args__ = (UniqueConstraint("group_id", "plan_subject_id", name="uq_group_subject"),)
    id: uuid.UUID = Field(default_factory=uuid.uuid4, primary_key=True)
    group_id: uuid.UUID = Field(foreign_key="groups.id", index=True)
    plan_subject_id: uuid.UUID = Field(foreign_key="plan_subjects.id", index=True)
    teacher_user_id: uuid.UUID | None = Field(default=None, foreign_key="users.id", index=True)


class GroupSubjectCreate(GroupSubjectBase):
    group_id: uuid.UUID
    plan_subject_id: uuid.UUID
    teacher_user_id: uuid.UUID | None = None


class GroupSubjectPublic(GroupSubjectBase):
    id: uuid.UUID
    group_id: uuid.UUID
    plan_subject_id: uuid.UUID
    teacher_user_id: uuid.UUID | None
