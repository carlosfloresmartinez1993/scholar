// Catálogo de reportes: every report is a card in a group, opened at /reportes/<id>.
// A new report is one more entry here (and its component); the catalog page, the
// search and the detail route pick it up.
import { useMemo, type ReactNode } from "react";
import { useQuery } from "@tanstack/react-query";
import { api } from "@/api/client";
import { queryKeys } from "@/api/query-keys";
import type { UserPublic } from "@/api/types";
import { can } from "@/lib/teacher";
import type { LucideIcon } from "lucide-react";
import {
  AlertTriangle,
  ArrowLeftRight,
  Award,
  CalendarCheck,
  CircleDollarSign,
  ClipboardCheck,
  FileBadge,
  FileClock,
  FileWarning,
  LineChart,
  ListChecks,
  Presentation,
  RotateCcw,
  Sheet,
  Trophy,
  UserPlus,
  UserRoundX,
  UserX,
  Banknote,
  ClipboardList,
  FileOutput,
  GraduationCap,
  HandCoins,
  PieChart,
  TrendingDown,
  UserCheck,
  UserMinus,
  Users,
  Wallet,
} from "lucide-react";
import { MatriculaReport } from "@/components/matricula-report";
import { FailedReport } from "@/components/failed-report";
import { GenericReport } from "@/components/generic-report";
import {
  BecasSection,
  CarteraVencidaSection,
  CobranzaSection,
  SepExportSection,
  TermSummarySection,
} from "@/components/treasury-reports";

export interface ReportGroup {
  id: string;
  label: string;
  /** the view permission the group needs on top of «reportes» (null = only that) */
  permission: string | null;
}

export const REPORT_GROUPS: ReportGroup[] = [
  { id: "alumnos", label: "Alumnos", permission: null },
  { id: "calificaciones", label: "Calificaciones", permission: null },
  { id: "asistencia", label: "Asistencia", permission: null },
  { id: "profesores", label: "Profesores y grupos", permission: null },
  { id: "oficiales", label: "Oficiales y documentos", permission: null },
  { id: "tesoreria", label: "Tesorería", permission: "tesoreria" },
];

export interface ReportDef {
  id: string;
  group: string;
  title: string;
  /** one line: what it answers */
  description: string;
  icon: LucideIcon;
  /** words that also find it in the search */
  keywords?: string;
  render: () => ReactNode;
}

/** A report of the generic catalog (columns and rows come from the server). */
function generic(
  id: string,
  group: string,
  title: string,
  description: string,
  icon: LucideIcon,
  params: string[] = [],
  keywords = "",
): ReportDef {
  return {
    id, group, title, description, icon, keywords,
    render: () => (
      <GenericReport id={id} title={title} description={description} params={params} />
    ),
  };
}

const GENERIC_REPORTS: ReportDef[] = [
  generic("altas", "alumnos", "Nuevo ingreso",
    "Los alumnos que entraron en un ciclo, por carrera y grupo.", UserPlus, ["term!"],
    "altas inscripcion primer ingreso"),
  generic("reingresos", "alumnos", "Reingresos",
    "Quién regresó de una baja en unas fechas.", RotateCcw, ["dates"], "regreso reactivacion"),
  generic("reinscripcion", "alumnos", "Reinscritos y no reinscritos",
    "De los alumnos del ciclo anterior, quién ya se inscribió al siguiente y quién no.",
    CalendarCheck, ["term!"], "reinscripcion pendientes seguimiento"),
  generic("egresados", "alumnos", "Egresados por generación",
    "Los egresados con su generación, carrera y contacto.", Award, [], "egresado generacion"),
  generic("desercion", "alumnos", "Deserción y retención",
    "De los que entraron juntos: cuántos siguen, cuántos se fueron y cuántos egresaron.",
    LineChart, [], "desercion retencion generacion bajas"),
  generic("cambios", "alumnos", "Cambios de grupo, carrera o RVOE",
    "Los cambios hechos en unas fechas, con su detalle.", ArrowLeftRight, ["dates"],
    "cambio grupo carrera rvoe plan"),
  generic("expedientes", "alumnos", "Expedientes incompletos",
    "Alumnos activos a los que les falta un dato o un documento.", FileWarning, [],
    "numero de control foto curp correo telefono documentos faltantes"),
  generic("riesgo", "calificaciones", "Alumnos en riesgo",
    "Quién debe 2 o más materias reprobadas sin acreditar.", AlertTriangle, ["threshold"],
    "riesgo reprobadas debe materias"),
  generic("actas-pendientes", "calificaciones", "Actas pendientes",
    "Materias de un ciclo sin calificaciones finales o sin acta generada.", FileClock,
    ["term!"], "acta calificaciones pendientes profesor"),
  generic("promedios", "calificaciones", "Promedios y cuadro de honor",
    "El promedio de cada alumno, del mejor al más bajo.", Trophy, ["term"],
    "promedio honor mejores aprovechamiento"),
  generic("concentrado", "calificaciones", "Concentrado por grupo",
    "La sábana del grupo: todos los alumnos y todas sus materias en una hoja.", Sheet,
    ["term!", "group!"], "sabana calificaciones grupo boleta"),
  generic("faltas", "asistencia", "Alumnos con exceso de faltas",
    "Quién pasa del porcentaje de faltas permitido en una materia.", UserX,
    ["term!", "threshold"], "faltas inasistencias derecho examen"),
  generic("asistencia", "asistencia", "Asistencia por grupo y materia",
    "Clases registradas, asistencias, retardos y faltas de cada materia.", ClipboardCheck,
    ["term!"], "asistencia retardos faltas justificantes"),
  generic("carga-docente", "profesores", "Carga académica por profesor",
    "Las materias, grupos y horas de cada profesor en un ciclo.", Presentation, ["term!"],
    "profesor docente horas materias"),
  generic("sin-profesor", "profesores", "Materias sin profesor",
    "Materias de un ciclo que todavía no tienen profesor asignado.", UserRoundX, ["term!"],
    "sin profesor asignar docente"),
  generic("ocupacion", "profesores", "Alumnos por grupo",
    "Cuántos alumnos hay en cada grupo, por sexo, y sus materias sin profesor.", Users,
    ["term!"], "ocupacion cupo grupo inscritos"),
  generic("lista-grupo", "profesores", "Lista del grupo",
    "La lista de alumnos de un grupo con espacio para firma, lista para imprimir.", ListChecks,
    ["term!", "group!"], "lista asistencia firma examen imprimir"),
  generic("documentos-emitidos", "oficiales", "Documentos emitidos",
    "Constancias, kárdex y certificados emitidos en unas fechas, con su folio.", FileBadge,
    ["dates"], "constancia kardex certificado folio"),
  generic("adeudos-grupo", "tesoreria", "Alumnos con adeudo por grupo",
    "Alumnos activos con pagos vencidos, por carrera y grupo.", CircleDollarSign, [],
    "adeudo deudores bloqueo examen reinscripcion"),
];

const BASE_REPORTS: ReportDef[] = [
  {
    id: "activos",
    group: "alumnos",
    title: "Alumnos activos",
    description: "Quién está cursando, con su carrera, cuatrimestre y grupo.",
    icon: UserCheck,
    keywords: "matricula matrícula inscritos cursando",
    render: () => <MatriculaReport view="activos" />,
  },
  {
    id: "bajas",
    group: "alumnos",
    title: "Bajas",
    description: "Quién se dio de baja en unas fechas y por qué motivo.",
    icon: UserMinus,
    keywords: "baja desercion deserción motivo decisión propia adeudo indisciplina",
    render: () => <MatriculaReport view="bajas" />,
  },
  {
    id: "inscritos",
    group: "alumnos",
    title: "Inscritos por ciclo",
    description: "Todos los que tuvieron grupo en un ciclo: nuevo ingreso y reinscritos.",
    icon: ClipboardList,
    keywords: "inscripcion inscripción reinscripcion reinscripción nuevo ingreso periodo",
    render: () => <MatriculaReport view="inscritos" />,
  },
  {
    id: "estatus",
    group: "alumnos",
    title: "Alumnos por estatus",
    description: "Activos, de baja o egresados, con su último grupo.",
    icon: Users,
    keywords: "egresados baja activo estatus",
    render: () => <MatriculaReport view="estatus" />,
  },
  {
    id: "reprobados",
    group: "calificaciones",
    title: "Reprobados",
    description: "Materias reprobadas por materia, grupo, carrera y profesor.",
    icon: TrendingDown,
    keywords: "reprobacion reprobación indice índice calificaciones materias",
    render: () => <FailedReport />,
  },
  {
    id: "sep",
    group: "oficiales",
    title: "Exportación SEP",
    description: "Alumnos inscritos y reinscritos de un ciclo en el formato para la SEP.",
    icon: FileOutput,
    keywords: "sep oficial csv",
    render: () => <SepExportSection />,
  },
  {
    id: "cobranza",
    group: "tesoreria",
    title: "Cobranza",
    description: "Lo cobrado en unas fechas, por forma de pago.",
    icon: Banknote,
    keywords: "pagos ingresos caja",
    render: () => <CobranzaSection />,
  },
  {
    id: "cartera-vencida",
    group: "tesoreria",
    title: "Cartera vencida",
    description: "Quién debe, cuánto y desde hace cuánto.",
    icon: Wallet,
    keywords: "adeudo deudores vencido",
    render: () => <CarteraVencidaSection />,
  },
  {
    id: "becas",
    group: "tesoreria",
    title: "Becas",
    description: "Alumnos con beca y el monto aplicado.",
    icon: HandCoins,
    keywords: "beca descuento",
    render: () => <BecasSection />,
  },
  {
    id: "resumen-cuatrimestre",
    group: "tesoreria",
    title: "Resumen por cuatrimestre",
    description: "Lo esperado, lo cobrado y lo pendiente de cada cuatrimestre.",
    icon: PieChart,
    keywords: "facturacion facturación resumen",
    render: () => <TermSummarySection />,
  },
];

export const REPORTS: ReportDef[] = [...BASE_REPORTS, ...GENERIC_REPORTS];

export const GROUP_ICONS: Record<string, LucideIcon> = {
  alumnos: GraduationCap,
  calificaciones: TrendingDown,
  asistencia: ClipboardCheck,
  profesores: Presentation,
  oficiales: FileOutput,
  tesoreria: Banknote,
};

/** The reports this user may open: every group needs «reportes»; some need more. */
export function useVisibleReports(): ReportDef[] {
  const { data: me } = useQuery({
    queryKey: queryKeys.me,
    queryFn: () => api<UserPublic>("/auth/me"),
  });
  return useMemo(() => {
    const allowed = new Set(
      REPORT_GROUPS.filter((g) => !g.permission || can(me, g.permission)).map((g) => g.id),
    );
    return REPORTS.filter((r) => allowed.has(r.group));
  }, [me]);
}
