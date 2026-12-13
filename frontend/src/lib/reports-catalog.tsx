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
  { id: "oficiales", label: "Oficiales", permission: null },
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

export const REPORTS: ReportDef[] = [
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
    keywords: "baja temporal definitiva desercion deserción motivo",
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

export const GROUP_ICONS: Record<string, LucideIcon> = {
  alumnos: GraduationCap,
  calificaciones: TrendingDown,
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
