import { useEffect, useRef, useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { api } from "@/api/client";
import { queryKeys } from "@/api/query-keys";
import type { Campus, Program } from "@/api/types";
import { cn } from "@/lib/utils";
import { CalendarProgramsImportButton } from "@/components/calendar-programs-import";
import { EditProgramButton, EducationLevelsButton } from "@/components/catalog-dialogs";
import { useLevelLabel } from "@/lib/levels";
import { ALL_CAMPUSES, useCampus } from "@/lib/campus-context";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { ProgramCalendarLink, ProgramDialogButton } from "@/components/programas/program-dialogs";
import { RvoeSection } from "@/components/programas/rvoe-section";
import { PlanVersionSection } from "@/components/programas/plan-version-section";
import { SubjectsSection } from "@/components/programas/subjects-section";

export const Route = createFileRoute("/_auth/programas")({
  component: ProgramasPage,
  // ?programId= opens that carrera (e.g. from «Importar del calendario» in Grupos)
  validateSearch: (search: Record<string, unknown>): { programId?: string } =>
    typeof search.programId === "string" ? { programId: search.programId } : {},
});

function ProgramasPage() {
  const { programId: linkedProgram } = Route.useSearch();
  const [programId, setProgramId] = useState<string | null>(linkedProgram ?? null);
  const [rvoeId, setRvoeId] = useState<string | null>(null);
  const [planVersionId, setPlanVersionId] = useState<string | null>(null);
  const [wizardStep, setWizardStep] = useState<null | "rvoe" | "plan">(null);

  const levelLabel = useLevelLabel();
  const { data: programs, isLoading } = useQuery({
    queryKey: queryKeys.programs,
    queryFn: () => api<Program[]>("/catalog/programs"),
  });

  const program = programs?.find((p) => p.id === programId) ?? null;
  // arriving with ?programId=, go straight to its RVOE (the list of carreras is long)
  const detailRef = useRef<HTMLDivElement>(null);
  const loadedLinked = !!linkedProgram && !!programs;
  useEffect(() => {
    if (loadedLinked) detailRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
  }, [loadedLinked]);
  const { campusId } = useCampus();
  const { data: allCampuses } = useQuery({
    queryKey: queryKeys.campuses,
    queryFn: () => api<Campus[]>("/catalog/campuses"),
  });
  const campusLabel = (id: string) => allCampuses?.find((c) => c.id === id)?.name ?? "—";

  // with a plantel chosen: its RVOE there, or «Sin RVOE en este plantel»;
  // with all planteles: each RVOE and where it applies
  function rvoeCell(p: Program) {
    const rvoes = p.rvoes ?? [];
    if (rvoes.length === 0) return <Badge variant="destructive">Sin RVOE</Badge>;
    if (campusId !== ALL_CAMPUSES) {
      const here = rvoes.filter((r) => r.campus_ids.includes(campusId));
      if (here.length === 0)
        return <Badge variant="secondary">Sin RVOE en este plantel</Badge>;
      return (
        <span className="font-semibold" data-numeric>
          {here.map((r) => r.agreement_number).join(", ")}
        </span>
      );
    }
    return (
      <div className="space-y-0.5">
        {rvoes.map((r) => (
          <div key={r.id} className="text-sm">
            <span className="font-semibold" data-numeric>
              {r.agreement_number}
            </span>{" "}
            <span className="text-muted-foreground">
              · {r.campus_ids.map(campusLabel).join(", ")}
            </span>
          </div>
        ))}
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <h1 className="text-3xl">Carreras</h1>
        <div className="flex flex-wrap items-center gap-2">
          <EducationLevelsButton />
          <CalendarProgramsImportButton />
          <ProgramDialogButton
            onCreated={(p) => {
              setProgramId(p.id);
              setRvoeId(null);
              setPlanVersionId(null);
              setWizardStep("rvoe");
            }}
          />
        </div>
      </div>

      <div className="rounded-md border bg-card">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Clave</TableHead>
              <TableHead>Nombre</TableHead>
              <TableHead>Nivel</TableHead>
              <TableHead>RVOE</TableHead>
              <TableHead>Estado</TableHead>
              <TableHead className="w-12" />
            </TableRow>
          </TableHeader>
          <TableBody>
            {isLoading &&
              [1, 2, 3].map((i) => (
                <TableRow key={i}>
                  <TableCell colSpan={6}>
                    <Skeleton className="h-6 w-full" />
                  </TableCell>
                </TableRow>
              ))}
            {programs?.map((p) => (
              <TableRow
                key={p.id}
                className={cn(
                  "cursor-pointer",
                  p.id === programId && "bg-muted/60",
                )}
                onClick={() => {
                  setProgramId(p.id === programId ? null : p.id);
                  setRvoeId(null);
                  setPlanVersionId(null);
                }}
              >
                <TableCell className="font-semibold" data-numeric>
                  {p.code}
                </TableCell>
                <TableCell className="font-semibold">{p.name}</TableCell>
                <TableCell className="text-muted-foreground">
                  {levelLabel(p.level)}
                </TableCell>
                <TableCell>{rvoeCell(p)}</TableCell>
                <TableCell>
                  <Badge variant={p.is_active ? "outline" : "destructive"}>
                    {p.is_active ? "Activo" : "Inactivo"}
                  </Badge>
                </TableCell>
                <TableCell className="text-right">
                  <EditProgramButton program={p} />
                </TableCell>
              </TableRow>
            ))}
            {programs && programs.length === 0 && (
              <TableRow>
                <TableCell
                  colSpan={6}
                  className="py-10 text-center text-muted-foreground"
                >
                  <div className="flex flex-col items-center gap-3">
                    <span>Sin carreras registradas</span>
                    <ProgramDialogButton
                      onCreated={(p) => {
                        setProgramId(p.id);
                        setRvoeId(null);
                        setPlanVersionId(null);
                        setWizardStep("rvoe");
                      }}
                    />
                  </div>
                </TableCell>
              </TableRow>
            )}
          </TableBody>
        </Table>
      </div>

      <div ref={detailRef} className="scroll-mt-4" />
      {program && <ProgramCalendarLink program={program} />}
      {program && (
        <RvoeSection
          program={program}
          rvoeId={rvoeId}
          onSelectRvoe={(id) => {
            setRvoeId(id);
            setPlanVersionId(null);
          }}
          autoOpen={wizardStep === "rvoe"}
          onCreated={(r) => {
            setRvoeId(r.id);
            setPlanVersionId(null);
            setWizardStep("plan");
          }}
          onDismiss={() => setWizardStep((s) => (s === "rvoe" ? null : s))}
        />
      )}
      {program && rvoeId && (
        <PlanVersionSection
          rvoeId={rvoeId}
          planVersionId={planVersionId}
          onSelectPlan={setPlanVersionId}
          autoOpen={wizardStep === "plan"}
          onCreated={(pv) => {
            setPlanVersionId(pv.id);
            setWizardStep(null);
          }}
          onDismiss={() => setWizardStep((s) => (s === "plan" ? null : s))}
        />
      )}
      {planVersionId && <SubjectsSection planVersionId={planVersionId} />}
    </div>
  );
}
