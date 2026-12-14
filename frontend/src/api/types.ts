// Domain types for the INUE Scholar backend (source of truth: /api/v1/openapi.json)

// --- Enums -----------------------------------------------------------------

// code of a role (Administración → Roles). The system ones are listed; new roles
// created from the interface have their own codes.
export type UserRole =
  | "admin_sistema"
  | "direccion"
  | "servicios_escolares"
  | "coordinador_academico"
  | "tesoreria"
  | "docente"
  | "alumno"
  | (string & {});

export interface RoleItem {
  id: string;
  code: string;
  name: string;
  description: string;
  is_system: boolean;
  own_subjects_only: boolean;
  is_active: boolean;
  permissions: string[];
  users_count: number;
}

export interface PermissionItem {
  code: string;
  label: string;
  section: string;
  /** a screen («ver», plus «editar» when edit_code) or a delicate action */
  kind: "view" | "action";
  edit_code: string | null;
}

// code of a level of the editable catalog (Programas → Niveles educativos)
export type EducationLevel = string;

export interface EducationLevelItem {
  id: string;
  code: string;
  name: string;
  sort_order: number;
  is_active: boolean;
}

// «Importar del calendario» en Grupos
export interface CalendarGroupsPreview {
  term_id: string;
  term_name: string;
  groups: {
    calendar_group_id: string;
    code: string;
    program: string | null;
    program_id: string | null;
    calendar_program_id: string | null;
    campus: string | null;
    campus_id: string | null;
    suggested_period: number | null;
    plans: {
      plan_version_id: string;
      label: string;
      periods_count: number;
      same_campus: boolean;
      operable: boolean;
    }[];
    status: "nuevo" | "importado" | "sin_carrera" | "sin_plan";
    reason: string | null;
    // what to do in scholar so it can come; null when only the calendar can fix it
    action: "importar_carrera" | "capturar_plan" | "sincronizar_planteles" | null;
    group_id: string | null;
    group_code: string | null;
  }[];
}

export type Modality = "escolarizada" | "no_escolarizada" | "mixta";

export type RvoeAuthority = "federal" | "estatal";

export type RvoeStatus =
  | "vigente"
  | "en_tramite_modificacion"
  | "cancelado"
  | "no_autorizado";

export type PeriodType = "semestral" | "cuatrimestral" | "anual";

export type EvaluationKind =
  | "parcial"
  | "ordinario"
  | "extraordinario"
  | "titulo_suficiencia";

export type StudentStatus =
  | "activo"
  | "baja_temporal"
  | "baja_definitiva"
  | "egresado";

export type AdmissionType =
  | "nuevo_ingreso"
  | "revalidacion"
  | "equivalencia"
  | "movilidad";

export type PlanEnrollmentStatus = "inscrito" | "baja" | "egresado" | "titulado";

export type GroupEnrollmentKind = "inscripcion" | "reinscripcion";

export type GroupEnrollmentStatus = "activa" | "baja";

export type SubjectEnrollmentStatus =
  | "cursando"
  | "aprobada"
  | "reprobada"
  | "baja";

export type ActaKind = "ordinaria" | "extraordinaria";

export type AttendanceStatus =
  | "presente"
  | "falta"
  | "retardo"
  | "justificado"
  | "participacion";

export type JustificationStatus = "pendiente" | "aprobado" | "rechazado";

export type ReviewStatus = "pendiente" | "aceptado" | "rechazado";

export type IssuedDocumentKind =
  | "constancia_estudios"
  | "constancia_no_adeudo"
  | "carta_pasante"
  | "kardex"
  | "certificado_parcial"
  | "certificado_total";

export type DegreeKind = "titulo" | "diploma" | "grado";

export type ChargeConceptKind =
  | "inscripcion"
  | "reinscripcion"
  | "colegiatura"
  | "titulacion"
  | "constancia"
  | "recargo"
  | "otro";

export type ChargeStatus = "pendiente" | "parcial" | "pagado" | "cancelado";

export type PaymentMethod = "efectivo" | "transferencia" | "deposito" | "tarjeta";

export type ScholarshipStatus =
  | "solicitada"
  | "activa"
  | "suspendida"
  | "vencida"
  | "cancelada";

// --- Users / audit ----------------------------------------------------------

export type UserPosition =
  | "control_escolar"
  | "directivo"
  | "cobranza"
  | "docente"
  | "coordinacion_academica"
  | "direccion"
  | "sistemas"
  | "administrativo";

export interface UserPublic {
  id: string;
  has_photo?: boolean; // profile photo (GET /users/{id}/photo)
  email: string;
  full_name: string;
  /** Preferred display name (profile settings); falls back to full_name. */
  display_name?: string | null;
  location?: string | null;
  position?: UserPosition | null;
  recovery_email?: string | null;
  recovery_email_verified?: boolean;
  /** candidate address awaiting code verification (never replaces recovery_email until verified) */
  pending_recovery_email?: string | null;
  student_id?: string | null;
  role: UserRole;
  is_active: boolean;
  is_superuser: boolean;
  created_at: string;
  /** Campus ids this user may act on (all campuses when all_campuses). */
  campuses: string[];
  /** true for superuser / admin_sistema — every campus, no membership needed. */
  all_campuses: boolean;
  /** what the role allows (the views it may open) */
  permissions?: string[];
  /** a role limited to its own materias (like a docente) */
  own_subjects_only?: boolean;
  role_name?: string;
}

export interface AuditEntry {
  id: string;
  actor: string;
  action: string;
  entity?: string | null;
  entity_id?: string | null;
  detail?: string | null;
  created_at: string;
}

// --- Catalog ----------------------------------------------------------------

export interface Institution {
  id: string;
  name: string;
  short_name: string;
  rfc: string;
  fiscal_address: string;
  late_fee_pct: number;
  late_fee_grace_days: number;
  block_documents_on_debt: boolean;
  /** Reglamento: failed subjects of the cuatrimestre allowed to still move on. */
  max_failed_to_promote: number;
  /** Beca percentages pre-authorized by Dirección: creating one applies instantly. */
  scholarship_pcts: number[];
}

export interface Campus {
  id: string;
  institution_id: string;
  name: string;
  address: string;
  is_active: boolean;
  calendar_campus_id?: string | null; // vínculo con el campus del calendario
  logo_updated_at?: string | null; // tiene logo para el kárdex
}

// resultado de «Sincronizar con calendario» en Planteles
export interface CampusSyncResult {
  created: string[];
  linked: string[];
  different: { scholar: string; calendar: string }[];
  unchanged: string[];
}

// una carrera del calendario y qué haría la importación con ella
export interface CalendarProgramPreview {
  calendar_program_id: string;
  name: string;
  level: string | null;
  rvoe: string | null;
  campus: string | null;
  status: "nueva" | "vincular" | "sincronizada" | "diferente" | "no_importable";
  problems: string[];
  program_id: string | null;
  scholar_name: string | null;
  has_rvoe: boolean;
}

export interface CalendarProgramsImportResult {
  created: string[];
  linked: string[];
  skipped: { name: string; reason: string }[];
}

export interface Program {
  id: string;
  institution_id: string;
  code: string;
  name: string;
  level: EducationLevel;
  is_active: boolean;
  calendar_program_id?: string | null;
  // its RVOE and the planteles where each applies (programs list)
  rvoes?: { id: string; agreement_number: string; campus_ids: string[] }[];
}

export interface Rvoe {
  id: string;
  program_id: string;
  campus_id: string; // main plantel
  campus_ids?: string[]; // every plantel where it applies, main first
  agreement_number: string;
  authority: RvoeAuthority;
  modality: Modality;
  issue_date: string;
  valid_until?: string | null;
  status: RvoeStatus;
  notes: string;
}

export interface PlanVersion {
  id: string;
  rvoe_id: string;
  version_label: string;
  period_type: PeriodType;
  periods_count: number;
  min_attendance_pct: number;
  is_active: boolean;
}

export interface PlanSubject {
  id: string;
  plan_version_id: string;
  code: string;
  name: string;
  period_number: number;
  credits: number;
  theory_hours: number;
  practice_hours: number;
  prerequisite_ids: string[];
}

export interface EvaluationComponent {
  id: string;
  plan_subject_id: string;
  kind: EvaluationKind;
  label: string;
  weight_pct: number;
  sequence: number;
  counts_towards_final: boolean;
}

export interface Term {
  id: string;
  institution_id: string;
  name: string;
  period_type: PeriodType;
  start_date: string;
  end_date: string;
  is_open: boolean;
  grade_capture_open: boolean;
  calendar_term_id?: string | null;
}

export interface Group {
  id: string;
  plan_version_id: string;
  term_id: string;
  campus_id: string;
  code: string;
  period_number: number;
  is_active: boolean;
  /** cupo; empty = no limit */
  capacity?: number | null;
  calendar_group_id?: string | null;
  promotes_from_group_id?: string | null;
}

export interface PromoteCycleEntry {
  student: string;
  matricula: string;
  target_group: string;
  term?: string;
  reason?: string;
}

export interface PromoteCycleResult {
  dry_run: boolean;
  promoted_count: number;
  skipped_count: number;
  promoted: PromoteCycleEntry[];
  skipped: PromoteCycleEntry[];
}

export interface GroupSubject {
  id: string;
  group_id: string;
  plan_subject_id: string;
  teacher_user_id?: string | null;
  schedule_text: string;
}

// --- Students ----------------------------------------------------------------

export type Sex = "F" | "M";

export interface Student {
  id: string;
  institution_id: string;
  campus_id: string;
  curp: string;
  control_number?: string | null; // número de control (distinto de la matrícula)
  generation_term_id?: string | null; // generación: ciclo de su primera inscripción
  full_name: string;
  email: string;
  phone: string;
  status: StudentStatus;
  admission_type: AdmissionType;
  enrollment_number: string;
  created_at: string;
  /** photo served by GET /students/{id}/photo when true */
  has_photo?: boolean;
  // wizard capture (all optional; full_name is the source of truth)
  last_name_p?: string | null;
  last_name_m?: string | null;
  first_names?: string | null;
  sex?: Sex | null;
  birth_date?: string | null;
  birth_country?: string | null;
  birth_state?: string | null;
  birth_place?: string | null;
  street?: string | null;
  ext_no?: string | null;
  int_no?: string | null;
  address_reference?: string | null;
  colonia?: string | null;
  municipio?: string | null;
  locality?: string | null;
  address_state?: string | null;
  address_country?: string | null;
  postal_code?: string | null;
  phone_home?: string | null;
  phone_work?: string | null;
  previous_school?: string | null;
  previous_gpa?: number | null;
  enrollment_notes?: string | null;
  /** adeudo, present only when the list was fetched with ?with_debt=true.
   *  null means "not computed" — never render it as $0.00 */
  balance?: number | null;
  overdue_balance?: number | null;
}

export interface AlumniDegree {
  kind: DegreeKind;
  folio: string;
  issue_date: string;
  program_name: string;
}

/** One graduate in one program (someone who finished two programs is two rows). */
export interface AlumniRow {
  student_id: string;
  enrollment_number: string;
  full_name: string;
  curp: string;
  email: string;
  campus_id: string;
  student_status: StudentStatus;
  has_photo: boolean;
  plan_enrollment_id?: string | null;
  plan_enrollment_status?: PlanEnrollmentStatus | null;
  program_id?: string | null;
  program_name?: string | null;
  level?: EducationLevel | null;
  plan_version_label?: string | null;
  rvoe?: string | null;
  /** derived from the last term the student was enrolled in; null when unknown */
  egreso_term_id?: string | null;
  egreso_term_name?: string | null;
  egreso_date?: string | null;
  titulado: boolean;
  degree?: AlumniDegree | null;
}

export interface AlumniTermBucket {
  term_id?: string | null;
  term_name: string;
  end_date?: string | null;
  egresados: number;
  titulados: number;
}

export interface AlumniProgramBucket {
  program_id?: string | null;
  program_name: string;
  level?: EducationLevel | null;
  egresados: number;
  titulados: number;
}

export interface AlumniStats {
  /** distinct students, not rows */
  egresados: number;
  titulados: number;
  titulacion_pct: number;
  rows: number;
  sin_periodo: number;
  sin_plan: number;
  by_term: AlumniTermBucket[];
  by_program: AlumniProgramBucket[];
}

export interface RelativeIn {
  name: string;
  relationship: string;
  phone?: string | null;
}

export interface StudentRelative extends RelativeIn {
  id: string;
  student_id: string;
}

export interface WizardIntakeResult {
  student: Student;
  enrollment: GroupEnrollment;
}

// --- Student portal ----------------------------------------------------------

export interface PortalMe {
  student: Student;
  plan: {
    plan_version_id: string;
    plan_label?: string | null;
    program?: string | null;
    rvoe?: string | null;
  } | null;
  group: { code: string; term: string; period_number: number } | null;
}

export interface PortalGradeRow {
  subject: string;
  code: string;
  credits: number;
  group_code: string;
  status: SubjectEnrollmentStatus;
  final_grade?: number | null;
  attempt_number: number;
}

export interface PortalAccessStatus {
  exists: boolean;
  active: boolean;
  email?: string | null;
}

export interface BulkIntakeRow {
  curp: string;
  full_name: string;
  email: string;
  // optional columns of a servoescolar.mx export
  enrollment_number?: string;
  first_names?: string;
  last_name_p?: string;
  last_name_m?: string;
  phone?: string;
  sex?: string;
  birth_date?: string;
}

// Intake fields a roster column can feed (order = how the UI lists them)
export const ROSTER_FIELDS = [
  "curp",
  "enrollment_number",
  "full_name",
  "first_names",
  "last_name_p",
  "last_name_m",
  "email",
  "phone",
  "sex",
  "birth_date",
] as const;
export type RosterField = (typeof ROSTER_FIELDS)[number];

export interface RosterParseResult {
  columns: string[];
  mapping: Record<RosterField, number | null>;
  rows: string[][];
  header_row: number | null;
  truncated: boolean;
  skipped: number;
}

export interface BulkIntakeError {
  row: number;
  curp: string;
  detail: string;
}

export interface BulkIntakeResult {
  enrolled: number;
  errors: BulkIntakeError[];
}

export interface PlanEnrollment {
  id: string;
  student_id: string;
  plan_version_id: string;
  start_term_id: string;
  status: PlanEnrollmentStatus;
  created_at: string;
}

export interface GroupEnrollment {
  id: string;
  student_id: string;
  group_id: string;
  plan_enrollment_id: string;
  kind: GroupEnrollmentKind;
  status: GroupEnrollmentStatus;
  created_at: string;
}

export interface SubjectEnrollment {
  id: string;
  group_enrollment_id: string;
  group_subject_id: string;
  student_id: string;
  attempt_number: number;
  status: SubjectEnrollmentStatus;
  final_grade?: number | null;
}

// --- Grades -------------------------------------------------------------------

export interface GradeGridRow {
  subject_enrollment_id: string;
  student_id: string;
  student_name: string;
  enrollment_number: string;
  student_status?: StudentStatus; // the person's: baja shows in attendance and capture
  status: SubjectEnrollmentStatus;
  final_grade?: number | null;
  attempt_number: number; // > 1: recursamiento
  /** component_id -> value (null when not captured) */
  grades: Record<string, number | null>;
}

export interface GradeGrid {
  components: EvaluationComponent[];
  rows: GradeGridRow[];
}

export interface GradeActa {
  id: string;
  group_subject_id: string;
  kind: ActaKind;
  folio: string;
  snapshot: string;
  generated_at: string;
  signed_by_name: string;
  signed_at?: string | null;
}

export interface KardexRow {
  subject_enrollment_id: string;
  plan_subject_id: string;
  code: string;
  name: string;
  period_number: number;
  credits: number;
  group_code: string;
  attempt_number: number;
  status: SubjectEnrollmentStatus;
  final_grade?: number | null;
}

export interface CurricularProgress {
  total_subjects: number;
  passed_subjects: number;
  total_credits: number;
  earned_credits: number;
  credit_progress_pct: number;
  gpa?: number | null;
  eligible_for_degree: boolean;
}

export interface Kardex {
  student_id: string;
  plan_version_id: string;
  rows: KardexRow[];
  progress: CurricularProgress;
}

// Kárdex único del alumno (todas sus materias, de todos sus planes/RVOE)
export type RecognitionKind = "eq" | "rev" | "conv";

export interface StudentKardexRow {
  row_id: string;
  subject_enrollment_id: string | null; // null = materia del plan aún no cursada
  plan_subject_id: string;
  plan_version_id: string;
  rvoe: string;
  code: string;
  name: string;
  period_number: number;
  credits: number;
  term_name: string | null;
  term_start: string | null;
  group_code: string | null;
  campus_name: string | null;
  attempt_number: number | null;
  status: SubjectEnrollmentStatus | "pendiente";
  final_grade: number | null;
  cf: number | null; // ordinario (componentes que cuentan para la final)
  e1: number | null; // extraordinario
  e2: number | null; // título de suficiencia
  recognition: RecognitionKind | null; // acreditada por EQ / REV / CONV
  origin: string | null; // de dónde viene el reconocimiento (RVOE y materia, o documento)
}

// lo cursado bajo un RVOE anterior (respaldo de los reconocimientos)
export interface StudentKardexPrevious {
  plan_version_id: string;
  rvoe: string;
  program: string;
  rows: StudentKardexRow[];
}

export interface StudentKardexPeriod {
  period_number: number;
  rvoe: string; // el RVOE con que se cursó ese periodo (uno solo por periodo)
  rvoe_changed: boolean; // distinto al del periodo anterior: se muestra en el encabezado
}

// un kárdex por carrera; `programs` lista las del alumno si estudia más de una
export interface StudentKardex {
  student_id: string;
  program_id: string | null;
  programs: { id: string; name: string }[];
  current_plan_version_id: string | null;
  period_type: PeriodType | null;
  periods: StudentKardexPeriod[];
  rows: StudentKardexRow[];
  previous: StudentKardexPrevious[];
  progress: CurricularProgress | null;
  rvoe_change: RvoeChangeInfo | null; // el cambio que llevó al plan actual (se puede revertir)
}

export interface RvoeChangeInfo {
  change_id: string;
  from_rvoe: string;
  from_program: string;
  to_rvoe: string;
  changed_at: string;
}

// corregir una materia del historial
export interface GradeCorrectionForm {
  final_grade: number | null;
  status: SubjectEnrollmentStatus;
  by_components: boolean; // false: historial cargado, se corrige la final
  components: { id: string; label: string; kind: string; weight_pct: number; value: number | null }[];
}

// Cambio de RVOE: decision for each subject of the new plan below the destination
export type RvoeChangeAction = "conv" | "eq" | "rev" | "cursar" | "pendiente";

export interface RvoeChangeItem {
  plan_subject_id: string;
  code: string;
  name: string;
  period_number: number;
  credits: number;
  action: RvoeChangeAction; // proposed
  source_subject_enrollment_id: string | null;
  grade: number | null;
  groups: { group_id: string; code: string }[]; // groups of the term teaching it
}

export interface RvoeChangeApproved {
  subject_enrollment_id: string;
  plan_subject_id: string;
  code: string;
  name: string;
  period_number: number;
  grade: number | null;
}

export interface RvoeChangeProposal {
  from_plan_version_id: string;
  from_rvoe: string;
  old_subjects: {
    code: string;
    name: string;
    period_number: number;
    status: SubjectEnrollmentStatus | "sin_cursar";
    grade: number | null;
  }[];
  target_group_id: string;
  target_plan_version_id: string;
  target_period_number: number;
  items: RvoeChangeItem[];
  approved: RvoeChangeApproved[];
}

// Reconocer estudios previos (certificado parcial): materias anteriores al cuatrimestre actual
export interface RecognitionCandidates {
  group_id: string;
  group_code: string;
  period_number: number;
  subjects: {
    plan_subject_id: string;
    code: string;
    name: string;
    period_number: number;
    credits: number;
    // libre: nada registrado; en_curso: la lleva sin evaluaciones (se reemplaza);
    // evaluada: tiene calificación, se corrige primero; reconocida: ya es EQ/REV/CONV
    state: "libre" | "en_curso" | "evaluada" | "reconocida";
  }[];
}

export interface DegreeRecord {
  id: string;
  student_id: string;
  kind: DegreeKind;
  program_name: string;
  issue_date: string;
  notes: string;
  folio: string;
  created_at: string;
}

// --- Attendance -----------------------------------------------------------------

export interface ClassSession {
  id: string;
  group_subject_id: string;
  session_date: string;
  sequence: number;
  notes: string;
}

export interface AttendanceRecord {
  id: string;
  session_id: string;
  student_id: string;
  status: AttendanceStatus;
}

export interface AttendanceReportRow {
  student_id: string;
  group_subject_id: string;
  student_name: string;
  enrollment_number: string;
  sessions: number;
  attended: number;
  attendance_pct: number;
  min_attendance_pct: number;
  right_to_exam: boolean;
  student_status?: StudentStatus | null;
}

export interface Justification {
  id: string;
  student_id: string;
  student_name?: string;
  reason: string;
  date_from: string;
  date_to: string;
  evidence_filename: string;
  status: JustificationStatus;
  review_notes: string;
  created_at: string;
}

// --- Documents --------------------------------------------------------------------

export interface Requirement {
  id: string;
  name: string;
  level?: EducationLevel | null;
  admission_type?: AdmissionType | null;
  required: boolean;
  is_active: boolean;
}

export interface StudentDocument {
  id: string;
  student_id: string;
  requirement_id?: string | null;
  title: string;
  filename: string;
  content_type: string;
  version: number;
  status: ReviewStatus;
  reject_reason: string;
  uploaded_at: string;
}

export interface ChecklistItem {
  requirement_id: string;
  name: string;
  required: boolean;
  delivered: boolean;
}

export interface IssuedDocument {
  id: string;
  student_id: string;
  kind: IssuedDocumentKind;
  folio: string;
  payload: string;
  issued_at: string;
}

export interface Expediente {
  student: Student;
  checklist: ChecklistItem[];
  documents: StudentDocument[];
  issued_documents: IssuedDocument[];
  overdue_balance: number;
}

// --- Treasury -------------------------------------------------------------------

export interface ChargeConcept {
  id: string;
  name: string;
  kind: ChargeConceptKind;
  amount: number;
  program_id?: string | null;
  modality?: Modality | null;
  is_active: boolean;
}

export interface Charge {
  id: string;
  student_id: string;
  concept_id?: string | null;
  description: string;
  amount: number;
  scholarship_discount: number;
  condoned_amount: number;
  due_date: string;
  status: ChargeStatus;
  is_late_fee: boolean;
  paid_amount: number;
  balance: number;
}

export interface PaymentAllocation {
  charge_id: string;
  amount: number;
}

export interface Payment {
  id: string;
  student_id: string;
  charge_id?: string | null;
  amount: number;
  method: PaymentMethod;
  bank_reference: string;
  receipt_folio: string;
  notes: string;
  received_at: string;
  cancelled: boolean;
  allocations?: PaymentAllocation[];
}

export interface AccountStatement {
  student_id: string;
  charges: Charge[];
  payments: Payment[];
  total_charged: number;
  total_paid: number;
  balance: number;
  overdue_balance: number;
  next_due_date?: string | null;
}

export interface Scholarship {
  id: string;
  student_id: string;
  name: string;
  pct?: number | null;
  fixed_amount?: number | null;
  concept_id?: string | null;
  valid_from: string;
  valid_to?: string | null;
  tolerance_days: number;
  status: ScholarshipStatus;
  approved_by?: string | null;
}

export interface FiscalProfile {
  id: string;
  student_id: string;
  rfc: string;
  razon_social: string;
  regimen_fiscal: string;
  uso_cfdi: string;
  email: string;
  cp: string;
  calle: string;
  no_ext: string;
  no_int: string;
  colonia: string;
  municipio: string;
  estado: string;
  pais: string;
}

/** Registered invoicing client (one per RFC) — reused across students. */
export interface FiscalReceptor {
  id: string;
  rfc: string;
  razon_social: string;
  regimen_fiscal: string;
  uso_cfdi: string;
  email: string;
  cp: string;
  calle: string;
  no_ext: string;
  no_int: string;
  colonia: string;
  municipio: string;
  estado: string;
  pais: string;
}

export interface ScholarshipReport {
  active_students: number;
  students_with_scholarship: number;
  pct_with_scholarship: number;
  beca_mes: number;
  beca_cuatrimestre: number;
}

export interface TermSummaryRow {
  term_id: string;
  term_name: string;
  expected: number;
  collected: number;
  pending: number;
  collection_pct: number;
  by_concept: Record<string, { expected: number; collected: number }>;
}

/** current vs previous-term value for one dashboard metric */
export interface MetricDelta {
  current: number;
  previous: number;
}

export interface DashboardStats {
  term: { id: string; name: string } | null;
  prev_term: { id: string; name: string } | null;
  /** keyed by EducationLevel */
  students: Record<EducationLevel, MetricDelta>;
  groups: Record<EducationLevel, MetricDelta>;
  scholars: Record<EducationLevel, MetricDelta>;
  cartera_vencida: MetricDelta;
  pending: {
    justifications_pending: number;
    unsigned_actas: number;
    groups_without_teacher: number;
  };
  /** period-scoped metrics for the selected 1/7/14/30-day window */
  period: {
    days: number;
    collected: MetricDelta;
    new_enrollments: MetricDelta;
  };
}

/** one bar of the new-enrollments chart */
export interface EnrollmentPoint {
  date: string;
  count: number;
}

export interface CollectionReport {
  date_from: string;
  date_to: string;
  payments_count: number;
  total: number;
  by_method: Record<string, number>;
}

// --- Calendar system (calendar.inue.online) ---------------------------------

export interface CalendarProgram {
  id: string;
  name: string;
  rvoe?: string | null;
  campus_id?: string | null;
  campus: "instituto_siscom" | "inue_presencial" | "inue_online";
  level: "maestria" | "licenciatura" | "bachillerato";
}

export interface CalendarTerm {
  id: string;
  code: string;
  name: string;
  year: number;
  start_date?: string | null;
  end_date?: string | null;
  is_active: boolean;
  imported: boolean;
}

export interface CalendarGroup {
  id: string;
  code: string;
  program_id?: string | null;
  term_id: string;
}

export interface ScheduleMeeting {
  /** 0 = lunes */
  weekday: number;
  start_time: string; // "HH:MM:SS"
  end_time: string; // "HH:MM:SS"
}

export interface StudentScheduleItem {
  id: string;
  group_code: string;
  subject: string;
  professor?: string | null;
  classroom?: string | null;
  classroom_is_virtual: boolean;
  start_date: string;
  end_date: string;
  group_codes: string[];
  meetings: ScheduleMeeting[];
}

export interface StudentCalendar {
  items: StudentScheduleItem[];
  linked: boolean;
}

export interface AgingRow {
  student_id: string;
  student_name: string;
  enrollment_number: string;
  description: string;
  due_date: string;
  days_overdue: number;
  bucket: "1-30" | "31-60" | "61-90" | "90+";
  balance: number;
}

export interface GroupBillingStatus {
  student_id: string;
  student_name: string;
  enrollment_number: string;
  charges_count: number;
  billed: boolean;
}
