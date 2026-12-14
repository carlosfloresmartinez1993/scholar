import { useEffect, useState } from "react";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { ArrowLeft, TriangleAlertIcon } from "lucide-react";
import { api, ApiError } from "@/api/client";
import { queryKeys } from "@/api/query-keys";
import type { Student } from "@/api/types";
import { ACTION_TAB, StudentHeader, type FichaAction } from "@/components/student-ficha";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { EmptyState } from "@/components/empty-state";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { DatosTab } from "@/components/ficha/datos-tab";
import { ExpedienteTab } from "@/components/ficha/expediente-tab";
import { AcademicoTab } from "@/components/ficha/academico-tab";
import { CuentaTab } from "@/components/ficha/cuenta-tab";
import { HorarioTab } from "@/components/ficha/horario-tab";
import { JustificantesTab } from "@/components/ficha/justificantes-tab";

const DETAIL_TABS = [
  "datos",
  "expediente",
  "academico",
  "asistencia",
  "cuenta",
] as const;
type DetailTab = (typeof DETAIL_TABS)[number];

// ?tab= lets other screens deep-link straight to a section (e.g. ?tab=cuenta).
export const Route = createFileRoute("/_auth/alumnos_/$studentId")({
  component: AlumnoDetailPage,
  // ?reconocer=true opens «Reconocer estudios previos» (from the inscripción)
  validateSearch: (
    search: Record<string, unknown>,
  ): { tab?: DetailTab; reconocer?: boolean } => ({
    ...(search.tab === "horario" || search.tab === "justificantes"
      ? { tab: "asistencia" as DetailTab }
      : DETAIL_TABS.includes(search.tab as DetailTab)
        ? { tab: search.tab as DetailTab }
        : {}),
    ...(search.reconocer === true || search.reconocer === "true" ? { reconocer: true } : {}),
  }),
});

function AlumnoDetailPage() {
  const { studentId } = Route.useParams();
  const { tab: tabParam, reconocer } = Route.useSearch();
  const [tab, setTab] = useState<string>(tabParam ?? "datos");
  // «Más acciones» opens the tab and asks it to open the action's dialog
  const [action, setAction] = useState<FichaAction | null>(null);
  const runAction = (a: FichaAction) => {
    setTab(ACTION_TAB[a]);
    setAction(a);
  };
  const actionDone = () => setAction(null);
  useEffect(() => {
    if (tabParam) setTab(tabParam);
  }, [tabParam]);
  const { data: student, isLoading, error } = useQuery({
    queryKey: queryKeys.student(studentId),
    queryFn: () => api<Student>(`/students/${studentId}`),
  });

  if (error) {
    return (
      <EmptyState
        icon={TriangleAlertIcon}
        title="No se pudo cargar el alumno"
        description={
          error instanceof ApiError ? error.message : "Intenta de nuevo más tarde."
        }
      >
        <Button variant="outline" asChild>
          <Link to="/alumnos">Volver a alumnos</Link>
        </Button>
      </EmptyState>
    );
  }

  if (isLoading || !student) {
    return <Skeleton className="h-96 w-full rounded-md" />;
  }

  return (
    <div className="space-y-6">
      <div className="flex items-center gap-2 text-sm text-muted-foreground">
        <Button variant="ghost" size="icon-sm" asChild aria-label="Volver">
          <Link to="/alumnos">
            <ArrowLeft className="size-4" />
          </Link>
        </Button>
        Alumnos
      </div>

      <StudentHeader student={student} onAction={runAction} onGoTab={setTab} />

      <Tabs value={tab} onValueChange={setTab}>
        <TabsList className="h-auto rounded-xl border bg-card p-1">
          {(
            [
              ["datos", "Resumen"],
              ["academico", "Kárdex"],
              ["cuenta", "Pagos"],
              ["expediente", "Documentos"],
              ["asistencia", "Asistencia"],
            ] as const
          ).map(([value, label]) => (
            <TabsTrigger
              key={value}
              value={value}
              className="rounded-lg px-5 py-2 font-semibold data-[state=active]:bg-primary data-[state=active]:text-primary-foreground"
            >
              {label}
            </TabsTrigger>
          ))}
        </TabsList>
        <TabsContent value="datos" className="mt-4">
          <DatosTab student={student} />
        </TabsContent>
        <TabsContent value="expediente" className="mt-4">
          <ExpedienteTab student={student} action={action} onActionDone={actionDone} />
        </TabsContent>
        <TabsContent value="academico" className="mt-4">
          <AcademicoTab
            student={student}
            openRecognition={reconocer === true}
            action={action}
            onActionDone={actionDone}
          />
        </TabsContent>
        <TabsContent value="asistencia" className="mt-4 space-y-8">
          <HorarioTab student={student} />
          <JustificantesTab student={student} />
        </TabsContent>
        <TabsContent value="cuenta" className="mt-4">
          <CuentaTab student={student} action={action} onActionDone={actionDone} />
        </TabsContent>
      </Tabs>
    </div>
  );
}
