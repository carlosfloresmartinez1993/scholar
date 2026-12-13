import { useEffect, useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Check, ClipboardCheck, Save, X } from "lucide-react";
import { api, ApiError } from "@/api/client";
import { queryKeys } from "@/api/query-keys";
import { useAcademicSelector } from "@/components/academic-selector";
import { useIsTeacher } from "@/lib/teacher";
import type {
  AttendanceRecord,
  AttendanceReportRow,
  AttendanceStatus,
  ClassSession,
  GradeGrid,
  Justification,
} from "@/api/types";
import {
  ATTENDANCE_STATUS_LABELS,
  formatDate,
  todayISO,
} from "@/lib/format";
import { cn } from "@/lib/utils";
import { EmptyState } from "@/components/empty-state";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { StudentStatusBadge } from "@/components/student-status-badge";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Skeleton } from "@/components/ui/skeleton";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { Allowed, EDIT, useAllowed } from "@/components/allowed";

export const Route = createFileRoute("/_auth/asistencias")({
  component: AsistenciasPage,
});

const ROLL_STATUSES: AttendanceStatus[] = [
  "presente",
  "falta",
  "retardo",
  "justificado",
];

function AsistenciasPage() {
  const { groupSubjectId, selector } = useAcademicSelector();
  const teacher = useIsTeacher();

  return (
    <div className="space-y-6">
      <h1 className="text-3xl">Asistencias</h1>

      <div className="flex flex-wrap items-center gap-3">{selector}</div>

      {!groupSubjectId ? (
        <EmptyState
          icon={ClipboardCheck}
          title="Seleccione ciclo, grupo y materia"
          description="Elija la materia para pasar lista, revisar el porcentaje de asistencia y el derecho a examen."
        />
      ) : (
        <>
          <RollCallSection key={groupSubjectId} groupSubjectId={groupSubjectId} />
          <ReportSection groupSubjectId={groupSubjectId} />
        </>
      )}

      {/* justificantes are reviewed by Servicios Escolares, not the docente */}
      {!teacher && <JustificationsSection />}
    </div>
  );
}

// --- Roll call --------------------------------------------------------------------

function RollCallSection({ groupSubjectId }: { groupSubjectId: string }) {
  const queryClient = useQueryClient();
  const mayEdit = useAllowed()(EDIT.asistencias);
  const [date, setDate] = useState(todayISO());
  const [marks, setMarks] = useState<Record<string, AttendanceStatus>>({});

  const { data: grid, isLoading } = useQuery({
    queryKey: queryKeys.gradeGrid(groupSubjectId),
    queryFn: () => api<GradeGrid>(`/grades/group-subjects/${groupSubjectId}/grid`),
  });

  const { data: sessions } = useQuery({
    queryKey: queryKeys.sessions(groupSubjectId),
    queryFn: () =>
      api<ClassSession[]>(`/attendance/group-subjects/${groupSubjectId}/sessions`),
  });
  const existingSession = sessions?.find(
    (s) => s.session_date === date && s.sequence === 1,
  );

  const { data: existingRecords } = useQuery({
    queryKey: queryKeys.sessionRecords(existingSession?.id ?? ""),
    queryFn: () =>
      api<AttendanceRecord[]>(
        `/attendance/sessions/${existingSession!.id}/records`,
      ),
    enabled: !!existingSession,
  });

  useEffect(() => {
    setMarks(
      existingRecords
        ? Object.fromEntries(
            existingRecords.map((r) => [r.student_id, r.status]),
          )
        : {},
    );
  }, [date, existingRecords]);

  const save = useMutation({
    mutationFn: () =>
      api(`/attendance/sessions`, {
        method: "POST",
        body: JSON.stringify({
          group_subject_id: groupSubjectId,
          session_date: date,
          sequence: 1,
          // a student de baja gets no roll call
          records: (grid?.rows ?? [])
            .filter((r) => !onLeave(r.student_status))
            .map((r) => ({
              student_id: r.student_id,
              status: marks[r.student_id] ?? "presente",
            })),
        }),
      }),
    onSuccess: () => {
      queryClient.invalidateQueries({
        queryKey: queryKeys.attendanceReport(groupSubjectId),
      });
      queryClient.invalidateQueries({
        queryKey: queryKeys.sessions(groupSubjectId),
      });
      queryClient.invalidateQueries({ queryKey: ["session-records"] });
      toast.success("Asistencia registrada");
    },
    onError: (e) =>
      toast.error(e instanceof ApiError ? e.message : "Error al guardar"),
  });

  if (isLoading || !grid) {
    return <Skeleton className="h-48 w-full rounded-md" />;
  }

  return (
    <section className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-xl font-bold">Pase de lista</h2>
        <div className="flex items-center gap-2">
          <Label htmlFor="session-date" className="text-sm font-semibold">
            Fecha
          </Label>
          <Input
            id="session-date"
            type="date"
            className="w-44"
            value={date}
            onChange={(e) => setDate(e.target.value)}
          />
          <Allowed any={EDIT.asistencias}>
            <Button
              className="font-bold"
              disabled={save.isPending || grid.rows.length === 0}
              onClick={() => save.mutate()}
            >
              <Save className="size-4" />
              {save.isPending ? "Guardando…" : "Guardar sesión"}
            </Button>
          </Allowed>
        </div>
      </div>

      {existingSession && (
        <p className="text-sm text-muted-foreground">
          Ya hay una sesión registrada para esta fecha; al guardar se
          actualizará el pase de lista existente.
        </p>
      )}

      <div className="rounded-md border bg-card">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Matrícula</TableHead>
              <TableHead>Alumno</TableHead>
              <TableHead>Asistencia</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {grid.rows.map((row) => {
              const current = marks[row.student_id] ?? "presente";
              if (onLeave(row.student_status)) {
                return (
                  <TableRow key={row.student_id} className="text-muted-foreground">
                    <TableCell data-numeric>{row.enrollment_number}</TableCell>
                    <TableCell className="font-semibold">
                      {row.student_name}
                      <StudentStatusBadge status={row.student_status!} className="ml-2" />
                    </TableCell>
                    <TableCell className="text-xs">
                      De baja: no se le registra asistencia
                    </TableCell>
                  </TableRow>
                );
              }
              return (
                <TableRow key={row.student_id}>
                  <TableCell data-numeric>{row.enrollment_number}</TableCell>
                  <TableCell className="font-semibold">
                    {row.student_name}
                  </TableCell>
                  <TableCell>
                    <div
                      role="radiogroup"
                      aria-label={`Asistencia de ${row.student_name}`}
                      className="flex flex-wrap gap-1"
                    >
                      {ROLL_STATUSES.map((status) => (
                        <button
                          key={status}
                          type="button"
                          role="radio"
                          aria-checked={current === status}
                          disabled={!mayEdit}
                          onClick={() =>
                            setMarks({ ...marks, [row.student_id]: status })
                          }
                          className={cn(
                            "rounded-full border px-3 py-1 text-xs font-semibold transition-colors",
                            current === status
                              ? status === "falta"
                                ? "border-destructive bg-destructive text-white"
                                : "border-primary bg-primary text-primary-foreground"
                              : "text-muted-foreground hover:bg-muted",
                          )}
                        >
                          {ATTENDANCE_STATUS_LABELS[status]}
                        </button>
                      ))}
                    </div>
                  </TableCell>
                </TableRow>
              );
            })}
            {grid.rows.length === 0 && (
              <TableRow>
                <TableCell
                  colSpan={3}
                  className="py-8 text-center text-muted-foreground"
                >
                  No hay alumnos inscritos en esta materia
                </TableCell>
              </TableRow>
            )}
          </TableBody>
        </Table>
      </div>
    </section>
  );
}

// --- Attendance report --------------------------------------------------------------

function ReportSection({ groupSubjectId }: { groupSubjectId: string }) {
  const { data: report, isLoading } = useQuery({
    queryKey: queryKeys.attendanceReport(groupSubjectId),
    queryFn: () =>
      api<AttendanceReportRow[]>(
        `/attendance/group-subjects/${groupSubjectId}/report`,
      ),
  });

  return (
    <section className="space-y-3">
      <h2 className="text-xl font-bold">Reporte de asistencia</h2>
      <div className="rounded-md border bg-card">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Matrícula</TableHead>
              <TableHead>Alumno</TableHead>
              <TableHead>Sesiones</TableHead>
              <TableHead>Asistió</TableHead>
              <TableHead>%</TableHead>
              <TableHead>Mínimo</TableHead>
              <TableHead>Derecho a examen</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {isLoading && (
              <TableRow>
                <TableCell colSpan={7}>
                  <Skeleton className="h-6 w-full" />
                </TableCell>
              </TableRow>
            )}
            {report?.map((r) => (
              <TableRow key={r.student_id}>
                <TableCell data-numeric>{r.enrollment_number}</TableCell>
                <TableCell className="font-semibold">
                  {r.student_name}
                  {onLeave(r.student_status) && (
                    <StudentStatusBadge status={r.student_status!} className="ml-2" />
                  )}
                </TableCell>
                <TableCell data-numeric>{r.sessions}</TableCell>
                <TableCell data-numeric>{r.attended}</TableCell>
                <TableCell data-numeric className="font-semibold">
                  {r.attendance_pct}%
                </TableCell>
                <TableCell data-numeric className="text-muted-foreground">
                  {r.min_attendance_pct}%
                </TableCell>
                <TableCell>
                  <Badge variant={r.right_to_exam ? "default" : "destructive"}>
                    {r.right_to_exam ? "Con derecho" : "Sin derecho"}
                  </Badge>
                </TableCell>
              </TableRow>
            ))}
            {report && report.length === 0 && (
              <TableRow>
                <TableCell
                  colSpan={7}
                  className="py-8 text-center text-muted-foreground"
                >
                  Sin datos de asistencia
                </TableCell>
              </TableRow>
            )}
          </TableBody>
        </Table>
      </div>
    </section>
  );
}

// --- Pending justifications ------------------------------------------------------------

function JustificationsSection() {
  const queryClient = useQueryClient();
  const { data: pending, isLoading } = useQuery({
    queryKey: queryKeys.justifications("pendiente"),
    queryFn: () =>
      api<Justification[]>(`/attendance/justifications?status=pendiente`),
  });

  const [rejecting, setRejecting] = useState<Justification | null>(null);
  const [notes, setNotes] = useState("");

  const review = useMutation({
    mutationFn: ({
      id,
      status,
      reviewNotes,
    }: {
      id: string;
      status: "aprobado" | "rechazado";
      reviewNotes?: string;
    }) =>
      api<Justification>(`/attendance/justifications/${id}/review`, {
        method: "POST",
        body: JSON.stringify({ status, review_notes: reviewNotes ?? "" }),
      }),
    // Reviewing removes the item from the "pendiente" list; drop it from the
    // cache immediately so the row disappears without waiting for the refetch.
    onMutate: async ({ id }) => {
      const queryKey = queryKeys.justifications("pendiente");
      await queryClient.cancelQueries({ queryKey });
      const previous = queryClient.getQueryData<Justification[]>(queryKey);
      queryClient.setQueryData<Justification[]>(queryKey, (old) =>
        old?.filter((j) => j.id !== id),
      );
      return { previous };
    },
    onSuccess: (_, { status }) => {
      toast.success(
        status === "aprobado" ? "Justificante aprobado" : "Justificante rechazado",
      );
      setRejecting(null);
      setNotes("");
    },
    onError: (e, _vars, context) => {
      if (context?.previous) {
        queryClient.setQueryData(
          queryKeys.justifications("pendiente"),
          context.previous,
        );
      }
      toast.error(e instanceof ApiError ? e.message : "Error al revisar");
    },
    onSettled: () => {
      queryClient.invalidateQueries({ queryKey: ["justifications"] });
    },
  });


  return (
    <section className="space-y-3">
      <h2 className="text-xl font-bold">Justificantes pendientes</h2>
      <div className="rounded-md border bg-card">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Alumno</TableHead>
              <TableHead>Motivo</TableHead>
              <TableHead>Fechas</TableHead>
              <TableHead>Evidencia</TableHead>
              <TableHead className="w-52" />
            </TableRow>
          </TableHeader>
          <TableBody>
            {isLoading && (
              <TableRow>
                <TableCell colSpan={5}>
                  <Skeleton className="h-6 w-full" />
                </TableCell>
              </TableRow>
            )}
            {pending?.map((j) => (
              <TableRow key={j.id}>
                <TableCell className="font-semibold">
                  {j.student_name || j.student_id.slice(0, 8)}
                </TableCell>
                <TableCell className="max-w-64 truncate">{j.reason}</TableCell>
                <TableCell className="whitespace-nowrap">
                  {formatDate(j.date_from)} – {formatDate(j.date_to)}
                </TableCell>
                <TableCell className="max-w-40 truncate text-muted-foreground">
                  {j.evidence_filename || "Sin evidencia"}
                </TableCell>
                <TableCell className="whitespace-nowrap">
                  <Allowed any={EDIT.justificantes}>
                    <Button
                      variant="ghost"
                      size="sm"
                      disabled={review.isPending}
                      onClick={() =>
                        review.mutate({ id: j.id, status: "aprobado" })
                      }
                    >
                      <Check className="size-4 text-green-600" /> Aprobar
                    </Button>
                  </Allowed>
                  <Allowed any={EDIT.justificantes}>
                    <Button
                      variant="ghost"
                      size="sm"
                      disabled={review.isPending}
                      onClick={() => setRejecting(j)}
                    >
                      <X className="size-4 text-destructive" /> Rechazar
                    </Button>
                  </Allowed>
                </TableCell>
              </TableRow>
            ))}
            {pending && pending.length === 0 && (
              <TableRow>
                <TableCell
                  colSpan={5}
                  className="py-8 text-center text-muted-foreground"
                >
                  No hay justificantes pendientes de revisión
                </TableCell>
              </TableRow>
            )}
          </TableBody>
        </Table>
      </div>

      <Dialog
        open={!!rejecting}
        onOpenChange={(v) => {
          if (!v) setRejecting(null);
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Rechazar justificante</DialogTitle>
          </DialogHeader>
          <form
            className="grid gap-4"
            onSubmit={(e) => {
              e.preventDefault();
              if (rejecting)
                review.mutate({
                  id: rejecting.id,
                  status: "rechazado",
                  reviewNotes: notes,
                });
            }}
          >
            <div className="grid gap-2">
              <Label htmlFor="rej-notes">Notas de revisión</Label>
              <Textarea
                id="rej-notes"
                required
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
              />
            </div>
            <DialogFooter>
              <Button
                type="submit"
                variant="destructive"
                className="font-bold"
                disabled={review.isPending}
              >
                {review.isPending ? "Rechazando…" : "Rechazar"}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </section>
  );
}

/** baja temporal or definitiva: no roll call */
function onLeave(status?: string | null): boolean {
  return status === "baja_temporal" || status === "baja_definitiva";
}
