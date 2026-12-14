// Ficha del alumno · pestaña «Kárdex»: avance, kárdex y sus correcciones.
import { Fragment, useEffect, useMemo, useState } from "react";
import { useNavigate } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { toast } from "sonner";
import { ArrowRightLeft, Undo2, FileCheck, ChevronDown, Download, Printer } from "lucide-react";
import { api } from "@/api/client";
import { queryKeys } from "@/api/query-keys";
import type {
  Institution,
  StudentKardex,
  StudentKardexRow,
  PlanEnrollment,
  PlanVersion,
  Program,
  Rvoe,
  Student,
  Term,
} from "@/api/types";
import { printKardex } from "@/lib/kardex-print";
import { fetchCampusLogo } from "@/lib/campus-logo";
import { TakeInOtherGroupDialog } from "@/components/other-group-dialogs";
import { type FichaAction } from "@/components/student-ficha";
import { downloadKardexPdf } from "@/lib/kardex-pdf";
import { downloadKardexCsv, downloadKardexExcel, downloadKardexWord } from "@/lib/kardex-export";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { RvoeChangeDialog } from "@/components/rvoe-change-dialog";
import { CorrectRowDialog, RevertRvoeDialog } from "@/components/record-correction-dialogs";
import { OfficialGradeDialog, RecognizePriorStudiesDialog } from "@/components/recognition-dialogs";
import {
  grade,
  isRetake,
  kardexSections,
  PREVIOUS_HEADERS,
  previousCells,
  RECOGNITION_COLUMNS,
  recognitionCell,
  showOrigin,
  statusLabel,
} from "@/lib/kardex";
import { formatDate, PLAN_ENROLLMENT_STATUS_LABELS } from "@/lib/format";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";
import { Card, CardContent } from "@/components/ui/card";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Allowed, EDIT } from "@/components/allowed";

// --- Académico -----------------------------------------------------------------

/** plan_version_id -> "Programa · RVOE · Plan" */
export function usePlanVersionLabels(): Map<string, string> {
  const { data: planVersions } = useQuery({
    queryKey: queryKeys.planVersions(),
    queryFn: () => api<PlanVersion[]>("/catalog/plan-versions"),
  });
  const { data: rvoes } = useQuery({
    queryKey: queryKeys.rvoes(),
    queryFn: () => api<Rvoe[]>("/catalog/rvoes"),
  });
  const { data: programs } = useQuery({
    queryKey: queryKeys.programs,
    queryFn: () => api<Program[]>("/catalog/programs"),
  });

  return useMemo(() => {
    const map = new Map<string, string>();
    for (const pv of planVersions ?? []) {
      const rvoe = rvoes?.find((r) => r.id === pv.rvoe_id);
      const program = programs?.find((p) => p.id === rvoe?.program_id);
      map.set(
        pv.id,
        `${program?.name ?? "?"} · RVOE ${rvoe?.agreement_number ?? "?"} · Plan ${pv.version_label}`,
      );
    }
    return map;
  }, [planVersions, rvoes, programs]);
}

export function AcademicoTab({
  student,
  openRecognition = false,
  action,
  onActionDone,
}: {
  student: Student;
  openRecognition?: boolean;
  action: FichaAction | null;
  onActionDone: () => void;
}) {
  const navigate = useNavigate();
  const planVersionLabels = usePlanVersionLabels();

  const { data: enrollments, isLoading } = useQuery({
    queryKey: queryKeys.planEnrollments(student.id),
    queryFn: () =>
      api<PlanEnrollment[]>(`/students/${student.id}/plan-enrollments`),
  });
  const { data: terms } = useQuery({
    queryKey: queryKeys.terms,
    queryFn: () => api<Term[]>("/catalog/terms"),
  });
  const { data: institution } = useQuery({
    queryKey: queryKeys.institution,
    queryFn: () => api<Institution>("/catalog/institution"),
  });

  // one kárdex per carrera across all its plans/RVOE; progress is against the
  // carrera's current plan. Default carrera: the one of the current plan.
  const [programId, setProgramId] = useState<string | null>(null);
  const [changingRvoe, setChangingRvoe] = useState(false);
  const [recognizing, setRecognizing] = useState(openRecognition);
  const [reverting, setReverting] = useState(false);
  const [printRequested, setPrintRequested] = useState(false);
  useEffect(() => {
    if (action === "rvoe") setChangingRvoe(true);
    else if (action === "reconocer") setRecognizing(true);
    else if (action === "imprimir") setPrintRequested(true);
    else return;
    onActionDone();
  }, [action, onActionDone]);
  const { data: kardex, isLoading: loadingKardex } = useQuery({
    queryKey: queryKeys.studentKardex(student.id, programId),
    queryFn: () =>
      api<StudentKardex>(
        `/grades/students/${student.id}/kardex-completo` +
          (programId ? `?program_id=${programId}` : ""),
      ),
    placeholderData: (previous) => previous,
  });
  const currentPlanId = kardex?.current_plan_version_id ?? null;
  const [downloading, setDownloading] = useState(false);
  // the logo is the one of the student's plantel (the plantel of their group)
  const kardexPrintData = async () =>
    kardex && currentPlanId
      ? {
          institutionName: institution?.name ?? "INUE",
          studentName: student.full_name,
          enrollmentNumber: student.enrollment_number,
          planLabel: planVersionLabels.get(currentPlanId) ?? currentPlanId,
          kardex,
          logo: await fetchCampusLogo(student.campus_id),
        }
      : null;

  const termName = (id: string) => terms?.find((t) => t.id === id)?.name ?? "—";

  // «Imprimir kárdex» from «Más acciones»: print once the kárdex is loaded
  useEffect(() => {
    if (!printRequested || !kardex || !currentPlanId) return;
    setPrintRequested(false);
    void kardexPrintData().then((data) => data && printKardex(data));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [printRequested, kardex, currentPlanId]);

  // The plan enrollment is created by enrolling into a group (Grupos or
  // Inscripciones); there is no standalone "inscribir a plan" here on purpose.
  return (
    <div className="space-y-6">
      <section className="space-y-3">
        <h2 className="text-xl font-bold">Planes de estudio</h2>
        <div className="rounded-md border bg-card">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Plan</TableHead>
                <TableHead>Ciclo de inicio</TableHead>
                <TableHead>Estatus</TableHead>
                <TableHead>Inscrito</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {isLoading && (
                <TableRow>
                  <TableCell colSpan={4}>
                    <Skeleton className="h-6 w-full" />
                  </TableCell>
                </TableRow>
              )}
              {enrollments?.map((en) => (
                <TableRow
                  key={en.id}
                  className={
                    en.plan_version_id === currentPlanId ? "bg-muted/60" : undefined
                  }
                >
                  <TableCell className="font-semibold">
                    {planVersionLabels.get(en.plan_version_id) ??
                      en.plan_version_id}
                    {en.plan_version_id === currentPlanId && (
                      <Badge variant="secondary" className="ml-2">
                        Vigente
                      </Badge>
                    )}
                  </TableCell>
                  <TableCell>{termName(en.start_term_id)}</TableCell>
                  <TableCell>
                    <Badge
                      variant={en.status === "inscrito" ? "default" : "outline"}
                    >
                      {PLAN_ENROLLMENT_STATUS_LABELS[en.status]}
                    </Badge>
                  </TableCell>
                  <TableCell className="text-muted-foreground">
                    {formatDate(en.created_at)}
                  </TableCell>
                </TableRow>
              ))}
              {enrollments && enrollments.length === 0 && (
                <TableRow>
                  <TableCell
                    colSpan={4}
                    className="py-8 text-center text-muted-foreground"
                  >
                    El alumno no está inscrito a ningún plan
                  </TableCell>
                </TableRow>
              )}
            </TableBody>
          </Table>
        </div>
      </section>

      {(loadingKardex || currentPlanId) && (
        <section className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-3">
              <h2 className="text-xl font-bold">Kárdex</h2>
              {kardex && kardex.programs.length > 1 && (
                <Select
                  value={kardex.program_id ?? ""}
                  onValueChange={(v) => setProgramId(v)}
                >
                  <SelectTrigger className="w-72" aria-label="Carrera">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {kardex.programs.map((p) => (
                      <SelectItem key={p.id} value={p.id}>
                        {p.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              )}
            </div>
            <div className="flex flex-wrap justify-end gap-2">
              <Allowed any={EDIT.rvoe}>
                <Button
                  variant="outline"
                  disabled={!currentPlanId}
                  onClick={() => setChangingRvoe(true)}
                >
                  <ArrowRightLeft className="size-4" /> Cambio de RVOE
                </Button>
              </Allowed>
              <Allowed any={EDIT.kardex}>
                <Button
                  variant="outline"
                  disabled={!currentPlanId}
                  onClick={() => setRecognizing(true)}
                >
                  <FileCheck className="size-4" /> Reconocer estudios previos
                </Button>
              </Allowed>
              {kardex?.rvoe_change && (
                <Allowed any={EDIT.rvoe}>
                  <Button variant="outline" onClick={() => setReverting(true)}>
                    <Undo2 className="size-4" /> Revertir cambio de RVOE
                  </Button>
                </Allowed>
              )}
              <Button
                variant="outline"
                disabled={!kardex}
                onClick={async () => {
                  const data = await kardexPrintData();
                  if (data) printKardex(data);
                }}
              >
                <Printer className="size-4" /> Imprimir
              </Button>
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <Button variant="outline" disabled={!kardex || downloading}>
                    <Download className="size-4" />
                    {downloading ? "Generando…" : "Descargar"}
                    <ChevronDown className="size-4" />
                  </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end">
                  {(
                    [
                      ["PDF (.pdf)", "PDF", downloadKardexPdf],
                      ["Excel (.xlsx)", "Excel", downloadKardexExcel],
                      ["Word (.docx)", "Word", downloadKardexWord],
                      ["CSV (.csv)", "CSV", downloadKardexCsv],
                    ] as const
                  ).map(([label, name, make]) => (
                    <DropdownMenuItem
                      key={name}
                      onSelect={async () => {
                        setDownloading(true);
                        try {
                          const data = await kardexPrintData();
                          if (data) await make(data);
                        } catch {
                          toast.error(`No se pudo generar el ${name}`);
                        } finally {
                          setDownloading(false);
                        }
                      }}
                    >
                      {label}
                    </DropdownMenuItem>
                  ))}
                </DropdownMenuContent>
              </DropdownMenu>
            </div>
          </div>
          {changingRvoe && currentPlanId && (
            <RvoeChangeDialog
              student={student}
              fromPlanVersionId={currentPlanId}
              planLabels={planVersionLabels}
              terms={terms ?? []}
              onClose={() => {
                setChangingRvoe(false);
                setProgramId(null); // the kárdex follows the new plan
              }}
            />
          )}
          {reverting && kardex?.rvoe_change && (
            <RevertRvoeDialog
              studentId={student.id}
              change={kardex.rvoe_change}
              onClose={() => setReverting(false)}
            />
          )}
          {recognizing && currentPlanId && (
            <RecognizePriorStudiesDialog
              student={student}
              planVersionId={currentPlanId}
              onClose={() => {
                setRecognizing(false);
                // drop ?reconocer so a reload doesn't open it again
                if (openRecognition) {
                  navigate({
                    to: "/alumnos/$studentId",
                    params: { studentId: student.id },
                    search: { tab: "academico" },
                    replace: true,
                  });
                }
              }}
            />
          )}
          {loadingKardex && <Skeleton className="h-40 w-full rounded-md" />}
          {kardex?.progress && (
            <>
              <Card className="rounded-md">
                <CardContent className="space-y-3 p-6">
                  <div className="flex flex-wrap items-center gap-x-8 gap-y-2 text-sm">
                    <span>
                      <span className="font-semibold text-muted-foreground">
                        Créditos:{" "}
                      </span>
                      <span data-numeric>
                        {kardex.progress.earned_credits} /{" "}
                        {kardex.progress.total_credits}
                      </span>
                    </span>
                    <span>
                      <span className="font-semibold text-muted-foreground">
                        Materias aprobadas:{" "}
                      </span>
                      <span data-numeric>
                        {kardex.progress.passed_subjects} /{" "}
                        {kardex.progress.total_subjects}
                      </span>
                    </span>
                    <span>
                      <span className="font-semibold text-muted-foreground">
                        Promedio:{" "}
                      </span>
                      <span data-numeric>{kardex.progress.gpa ?? "—"}</span>
                    </span>
                    {kardex.progress.eligible_for_degree && (
                      <Badge variant="default">Elegible para titulación</Badge>
                    )}
                  </div>
                  <div>
                    <div className="mb-1 flex justify-between text-xs font-semibold text-muted-foreground">
                      <span>Avance curricular</span>
                      <span data-numeric>
                        {kardex.progress.credit_progress_pct}%
                      </span>
                    </div>
                    <div
                      className="h-3 w-full overflow-hidden rounded-full bg-muted"
                      role="progressbar"
                      aria-valuenow={kardex.progress.credit_progress_pct}
                      aria-valuemin={0}
                      aria-valuemax={100}
                    >
                      <div
                        className="h-full rounded-full bg-primary transition-[width]"
                        style={{
                          width: `${Math.min(kardex.progress.credit_progress_pct, 100)}%`,
                        }}
                      />
                    </div>
                  </div>
                </CardContent>
              </Card>

              <KardexTable kardex={kardex} studentId={student.id} />
            </>
          )}
        </section>
      )}
    </div>
  );
}

function KardexStatusBadge({ row }: { row: StudentKardexRow }) {
  const pendingRecognition = row.recognition != null && row.final_grade == null;
  const variant =
    row.status === "aprobada" && !pendingRecognition
      ? "default"
      : row.status === "reprobada"
        ? "destructive"
        : pendingRecognition
          ? "secondary"
          : "outline";
  return (
    <span className="flex flex-wrap items-center gap-1">
      <Badge variant={variant}>{statusLabel(row)}</Badge>
      {isRetake(row) && <Badge variant="outline">Recursamiento</Badge>}
    </span>
  );
}

// The final plan's kárdex (the certificate's RVOE), a heading row per period. A
// subject recognized by EQ/REV/CONV says where it comes from (Origen) and, while its
// grade is pending, offers to record the authority's grade. Below, what was studied
// under earlier RVOE.
function KardexTable({ kardex, studentId }: { kardex: StudentKardex; studentId: string }) {
  const showE2 = kardex.rows.some((r) => r.e2 != null);
  const withOrigin = showOrigin(kardex);
  const columns = 10 + (showE2 ? 1 : 0) + (withOrigin ? 1 : 0) + RECOGNITION_COLUMNS.length;
  const [grading, setGrading] = useState<StudentKardexRow | null>(null);
  const [correcting, setCorrecting] = useState<StudentKardexRow | null>(null);
  const [takingElsewhere, setTakingElsewhere] = useState<StudentKardexRow | null>(null);
  // the cuatrimestre the student is in (the highest one in course): subjects up to it
  // can be taken in another group, never later ones (the RVOE: no taking them ahead)
  const currentPeriod = Math.max(
    0,
    ...kardex.rows
      // a recognition awaiting its grade (EQ/REV/CONV) may be of a later cuatrimestre
      .filter((r) => r.status === "cursando" && !r.recognition)
      .map((r) => r.period_number),
  );
  // passed or in course in some attempt: nothing to take elsewhere
  const settled = new Set(
    kardex.rows
      .filter((r) => r.status === "aprobada" || r.status === "cursando")
      .map((r) => r.plan_subject_id),
  );
  return (
    <>
    <div className="rounded-md border bg-card">
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>Clave</TableHead>
            <TableHead>Materia</TableHead>
            <TableHead className="text-right">Créd.</TableHead>
            <TableHead>Ciclo</TableHead>
            <TableHead>Grupo</TableHead>
            <TableHead className="text-right">CF</TableHead>
            <TableHead className="text-right">E1</TableHead>
            {showE2 && <TableHead className="text-right">E2</TableHead>}
            {RECOGNITION_COLUMNS.map((c) => (
              <TableHead key={c.kind} className="text-right">
                {c.label}
              </TableHead>
            ))}
            {withOrigin && <TableHead>Origen</TableHead>}
            <TableHead>Estatus</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {kardexSections(kardex).map(({ period, heading, rvoe, rows }) => (
            <Fragment key={period}>
              <TableRow className="bg-muted/60 hover:bg-muted/60">
                <TableCell colSpan={columns}>
                  <div className="flex items-center justify-between gap-4">
                    <span className="font-bold">{heading}</span>
                    {rvoe && (
                      <span data-numeric className="text-xs font-semibold">
                        {rvoe}
                      </span>
                    )}
                  </div>
                </TableCell>
              </TableRow>
              {rows.map((r) => (
                <TableRow
                  key={r.row_id}
                  className={r.status === "pendiente" ? "text-muted-foreground" : undefined}
                >
                  <TableCell data-numeric>{r.code}</TableCell>
                  <TableCell className="font-semibold">{r.name}</TableCell>
                  <TableCell data-numeric className="text-right">
                    {r.credits}
                  </TableCell>
                  <TableCell data-numeric>{r.term_name ?? ""}</TableCell>
                  <TableCell data-numeric>{r.group_code ?? ""}</TableCell>
                  <TableCell data-numeric className="text-right font-semibold">
                    {grade(r.cf)}
                  </TableCell>
                  <TableCell data-numeric className="text-right font-semibold">
                    {grade(r.e1)}
                  </TableCell>
                  {showE2 && (
                    <TableCell data-numeric className="text-right font-semibold">
                      {grade(r.e2)}
                    </TableCell>
                  )}
                  {RECOGNITION_COLUMNS.map((c) => (
                    <TableCell
                      key={c.kind}
                      data-numeric
                      className="text-right font-semibold"
                    >
                      {recognitionCell(r, c.kind)}
                    </TableCell>
                  ))}
                  {withOrigin && (
                    <TableCell className="max-w-64 whitespace-normal text-xs text-muted-foreground">
                      {r.origin ?? ""}
                    </TableCell>
                  )}
                  <TableCell>
                    <span className="flex flex-wrap items-center gap-1">
                      <KardexStatusBadge row={r} />
                      {r.recognition && r.final_grade == null && (
                        <Allowed any={EDIT.kardex}>
                          <Button
                            variant="outline"
                            size="sm"
                            className="h-6 px-2 text-xs"
                            onClick={() => setGrading(r)}
                          >
                            Registrar calificación
                          </Button>
                        </Allowed>
                      )}
                      {r.subject_enrollment_id && (
                        <Allowed any={EDIT.kardex}>
                          <Button
                            variant="ghost"
                            size="sm"
                            className="h-6 px-2 text-xs"
                            onClick={() => setCorrecting(r)}
                          >
                            Corregir
                          </Button>
                        </Allowed>
                      )}
                      {(r.status === "pendiente" || r.status === "reprobada") &&
                        r.period_number <= currentPeriod &&
                        !settled.has(r.plan_subject_id) && (
                        <Allowed any={EDIT.movimientos}>
                          <Button
                            variant="outline"
                            size="sm"
                            className="h-6 px-2 text-xs"
                            onClick={() => setTakingElsewhere(r)}
                          >
                            Cursar en otro grupo
                          </Button>
                        </Allowed>
                      )}
                    </span>
                  </TableCell>
                </TableRow>
              ))}
            </Fragment>
          ))}
          {kardex.rows.length === 0 && (
            <TableRow>
              <TableCell
                colSpan={columns}
                className="py-8 text-center text-muted-foreground"
              >
                Sin historial académico
              </TableCell>
            </TableRow>
          )}
        </TableBody>
      </Table>
    </div>
    {kardex.previous.map((p) => (
      <div key={p.plan_version_id} className="space-y-2">
        <h3 className="text-sm font-bold">
          Estudios en RVOE anterior — <span data-numeric>{p.rvoe}</span> · {p.program}
        </h3>
        <div className="rounded-md border bg-card">
          <Table>
            <TableHeader>
              <TableRow>
                {PREVIOUS_HEADERS.map((h) => (
                  <TableHead key={h}>{h}</TableHead>
                ))}
                <TableHead />
              </TableRow>
            </TableHeader>
            <TableBody>
              {p.rows.map((r) => (
                <TableRow key={r.row_id} className="text-muted-foreground">
                  {previousCells(r).map((cell, i) => (
                    <TableCell key={i} data-numeric={i !== 1 || undefined}>
                      {cell}
                    </TableCell>
                  ))}
                  <TableCell className="text-right">
                    {r.subject_enrollment_id && (
                      <Allowed any={EDIT.kardex}>
                        <Button
                          variant="ghost"
                          size="sm"
                          className="h-6 px-2 text-xs"
                          onClick={() => setCorrecting(r)}
                        >
                          Corregir
                        </Button>
                      </Allowed>
                    )}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      </div>
    ))}
    {correcting && (
      <CorrectRowDialog
        studentId={studentId}
        row={correcting}
        onClose={() => setCorrecting(null)}
      />
    )}
    {grading && (
      <OfficialGradeDialog studentId={studentId} row={grading} onClose={() => setGrading(null)} />
    )}
    {takingElsewhere && (
      <TakeInOtherGroupDialog
        studentId={studentId}
        row={takingElsewhere}
        onClose={() => setTakingElsewhere(null)}
      />
    )}
    </>
  );
}
