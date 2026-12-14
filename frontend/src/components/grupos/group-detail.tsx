// Grupos · detalle de un grupo: vínculo con el calendario, materias, profesores y alumnos.
import { useMemo, useState } from "react";
import { useMutation, useQueries, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import {
  ArrowRightLeft,
  ArrowUpCircle,
  CalendarDays,
  Plus,
  UserMinus,
  UserPlus,
} from "lucide-react";
import { api, ApiError, getCalendarGroups, linkGroupToCalendar } from "@/api/client";
import { queryKeys } from "@/api/query-keys";
import type {
  GradeGrid,
  Group,
  GroupBillingStatus,
  GroupSubject,
  PlanSubject,
  PlanVersion,
  Program,
  Rvoe,
  UserPublic,
} from "@/api/types";
import { GroupAdminButtons } from "@/components/group-admin-dialogs";
import { OtherGroupStudentDialog } from "@/components/other-group-dialogs";
import { ChangeGroupDialog, DropSubjectsDialog } from "@/components/enrollment-change-dialogs";
import { SearchableSelect } from "@/components/searchable-select";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Skeleton } from "@/components/ui/skeleton";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Allowed, EDIT, useAllowed } from "@/components/allowed";
import { AddSubjectsDialog, EnrollDialog, type EnrolledStudent } from "@/components/grupos/enroll-dialogs";

const NONE = "__none__";

// --- Calendar link (calendar.inue.online) --------------------------------------

function GroupCalendarLink({ group }: { group: Group }) {
  const queryClient = useQueryClient();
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

  const planVersion = planVersions?.find((pv) => pv.id === group.plan_version_id);
  const rvoe = rvoes?.find((r) => r.id === planVersion?.rvoe_id);
  const program = programs?.find((p) => p.id === rvoe?.program_id);
  const calendarProgramId = program?.calendar_program_id ?? undefined;

  const { data: calendarGroups, isError } = useQuery({
    queryKey: queryKeys.calendarGroups(calendarProgramId),
    queryFn: () =>
      getCalendarGroups(
        calendarProgramId ? { program_id: calendarProgramId } : undefined,
      ),
    retry: false,
  });

  const allowed = useAllowed();
  const link = useMutation({
    mutationFn: (calendarGroupId: string | null) =>
      linkGroupToCalendar(group.id, calendarGroupId),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["groups"] });
      toast.success("Vinculación con el calendario actualizada");
    },
    onError: (e) =>
      toast.error(e instanceof ApiError ? e.message : "Error al vincular"),
  });

  const linked = calendarGroups?.find(
    (cg) => cg.id === group.calendar_group_id,
  );
  // a linked group shows where it comes from; the selector only opens to change it
  const [changing, setChanging] = useState(false);
  const showSelect = allowed(EDIT.grupos) && (changing || !group.calendar_group_id);

  return (
    <section className="flex flex-wrap items-center gap-3 rounded-md border bg-card px-4 py-3">
      <CalendarDays className="size-4 text-muted-foreground" />
      {isError ? (
        <span className="text-sm text-muted-foreground">
          Integración con el calendario no disponible
        </span>
      ) : (
        <>
          {group.calendar_group_id ? (
            <span className="text-sm">
              Viene del calendario como{" "}
              <Badge variant="secondary">{linked?.code ?? "…"}</Badge>
              <span className="ml-2 text-muted-foreground">
                (su horario se lee de allá)
              </span>
            </span>
          ) : (
            <span className="text-sm text-muted-foreground">
              No está vinculado al calendario: vincúlalo a su grupo de allá para ver su horario.
            </span>
          )}
          {group.calendar_group_id && !changing && allowed(EDIT.grupos) && (
            <Button variant="ghost" size="sm" className="ml-auto" onClick={() => setChanging(true)}>
              Cambiar vínculo
            </Button>
          )}
          {showSelect && (
            <div className="ml-auto w-72">
              <Select
                value={group.calendar_group_id ?? NONE}
                onValueChange={(v) => {
                  link.mutate(v === NONE ? null : v);
                  setChanging(false);
                }}
                disabled={link.isPending}
              >
                <SelectTrigger className="w-full" aria-label="Grupo del calendario">
                  <SelectValue placeholder="Vincular grupo del calendario" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value={NONE}>Sin vincular</SelectItem>
                  {calendarGroups?.map((cg) => (
                    <SelectItem key={cg.id} value={cg.id}>
                      {cg.code}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          )}
        </>
      )}
    </section>
  );
}

// --- Group detail ------------------------------------------------------------

export function GroupDetail({
  group,
  groups,
  onDeleted,
}: {
  group: Group;
  groups: Group[];
  onDeleted: () => void;
}) {
  const queryClient = useQueryClient();
  // the source group is in a previous term, so it isn't in `groups` (current term)
  // — fetch it by id to show its real code.
  const { data: sourceGroup } = useQuery({
    queryKey: ["group", group.promotes_from_group_id],
    queryFn: () => api<Group>(`/catalog/groups/${group.promotes_from_group_id}`),
    enabled: !!group.promotes_from_group_id,
  });
  const promotesFrom = group.promotes_from_group_id
    ? (groups.find((g) => g.id === group.promotes_from_group_id)?.code ??
      sourceGroup?.code ??
      "…")
    : null;
  const { data: groupSubjects, isLoading } = useQuery({
    queryKey: queryKeys.groupSubjects(group.id),
    queryFn: () => api<GroupSubject[]>(`/catalog/groups/${group.id}/subjects`),
  });
  const { data: planSubjects } = useQuery({
    queryKey: queryKeys.planSubjects(group.plan_version_id),
    queryFn: () =>
      api<PlanSubject[]>(
        `/catalog/plan-versions/${group.plan_version_id}/subjects`,
      ),
  });
  const { data: teachers } = useQuery({
    queryKey: queryKeys.users("docente"),
    queryFn: () => api<UserPublic[]>("/users?role=docente"),
  });
  const { data: billing } = useQuery({
    queryKey: queryKeys.groupBillingStatus(group.id),
    queryFn: () =>
      api<GroupBillingStatus[]>(
        `/treasury/groups/${group.id}/billing-status`,
      ),
    enabled: !!group,
  });
  const billedCount = (billing ?? []).filter((b) => b.billed).length;

  const [subjectDialogOpen, setSubjectDialogOpen] = useState(false);
  const [editingSubject, setEditingSubject] = useState<GroupSubject | null>(
    null,
  );
  const [enrollOpen, setEnrollOpen] = useState(false);
  const [otherGroupOpen, setOtherGroupOpen] = useState(false);
  // who only takes some subjects here (their own group is another one)
  const { data: roster } = useQuery({
    queryKey: ["group-students", group.id],
    queryFn: () =>
      api<{ student_id: string; subjects_only: boolean }[]>(`/catalog/groups/${group.id}/students`),
  });
  const fromOtherGroup = new Set(
    (roster ?? []).filter((r) => r.subjects_only).map((r) => r.student_id),
  );

  const subjectName = (planSubjectId: string) => {
    const s = planSubjects?.find((ps) => ps.id === planSubjectId);
    return s ? `${s.code} — ${s.name}` : "—";
  };

  // Enrolled students = union of the grade grids of every materia in the group.
  const gridQueries = useQueries({
    queries: (groupSubjects ?? []).map((gs) => ({
      queryKey: queryKeys.gradeGrid(gs.id),
      queryFn: () => api<GradeGrid>(`/grades/group-subjects/${gs.id}/grid`),
    })),
  });
  const enrolled = useMemo(() => {
    const byId = new Map<string, EnrolledStudent>();
    gridQueries.forEach((q, i) => {
      const planSubjectId = groupSubjects?.[i]?.plan_subject_id;
      for (const row of q.data?.rows ?? []) {
        const student =
          byId.get(row.student_id) ??
          byId
            .set(row.student_id, {
              student_id: row.student_id,
              name: row.student_name,
              enrollment_number: row.enrollment_number,
              planSubjectIds: new Set<string>(),
              subjects: [],
            })
            .get(row.student_id)!;
        if (planSubjectId) {
          student.planSubjectIds.add(planSubjectId);
          student.subjects.push({
            planSubjectId,
            subjectEnrollmentId: row.subject_enrollment_id,
            finalGrade: row.final_grade ?? null,
          });
        }
      }
    });
    return [...byId.values()].sort((a, b) => a.name.localeCompare(b.name, "es"));
  }, [gridQueries, groupSubjects]);
  const [addingTo, setAddingTo] = useState<EnrolledStudent | null>(null);
  const [droppingFrom, setDroppingFrom] = useState<EnrolledStudent | null>(null);
  const [moving, setMoving] = useState<EnrolledStudent | null>(null);

  // after a baja or a cambio de grupo: rosters, billing and the student's record
  function refreshAfterChange(studentId: string) {
    queryClient.invalidateQueries({ queryKey: ["grade-grid"] });
    queryClient.invalidateQueries({ queryKey: queryKeys.groupSubjects(group.id) });
    queryClient.invalidateQueries({ queryKey: queryKeys.groupBillingStatus(group.id) });
    queryClient.invalidateQueries({ queryKey: ["kardex", studentId] });
    queryClient.invalidateQueries({ queryKey: queryKeys.groupEnrollments(studentId) });
  }

  function invalidateGrids() {
    for (const gs of groupSubjects ?? []) {
      queryClient.invalidateQueries({ queryKey: queryKeys.gradeGrid(gs.id) });
    }
  }

  const generateCharges = useMutation({
    mutationFn: () =>
      api<{ students_billed: number; charges_created: number }>(
        `/treasury/groups/${group.id}/generate-charges`,
        { method: "POST" },
      ),
    onSuccess: (r) => {
      queryClient.invalidateQueries({
        queryKey: queryKeys.groupBillingStatus(group.id),
      });
      if (r.students_billed === 0 && r.charges_created === 0) {
        toast.info("No se generaron cargos nuevos");
      } else {
        toast.success(
          `Cargos generados: ${r.students_billed} alumnos, ${r.charges_created} cargos`,
        );
      }
    },
    onError: (e) =>
      toast.error(
        e instanceof ApiError ? e.message : "Error al generar cargos",
      ),
  });

  return (
    <div className="space-y-6">
      {promotesFrom && (
        <div className="flex items-center gap-2 text-sm text-muted-foreground">
          <ArrowUpCircle className="size-4" />
          Proviene de: <Badge variant="secondary">{promotesFrom}</Badge>
        </div>
      )}
      <GroupAdminButtons group={group} onDeleted={onDeleted} />
      <GroupCalendarLink group={group} />

      <section className="space-y-3">
        <div className="flex items-center justify-between">
          <h2 className="text-xl font-bold">Materias del grupo {group.code}</h2>
          <Allowed any={EDIT.grupos}>
            <Button
              variant="outline"
              onClick={() => {
                setEditingSubject(null);
                setSubjectDialogOpen(true);
              }}
            >
              <Plus className="size-4" /> Agregar materia
            </Button>
          </Allowed>
        </div>
        <div className="rounded-md border bg-card">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Materia</TableHead>
                <TableHead className="w-56">Profesor</TableHead>
                <TableHead className="w-72">Horario</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {isLoading && (
                <TableRow>
                  <TableCell colSpan={3}>
                    <Skeleton className="h-6 w-full" />
                  </TableCell>
                </TableRow>
              )}
              {groupSubjects?.map((gs) => (
                <GroupSubjectRow
                  key={gs.id}
                  gs={gs}
                  group={group}
                  teachers={teachers ?? []}
                  subjectLabel={subjectName(gs.plan_subject_id)}
                />
              ))}
              {groupSubjects && groupSubjects.length === 0 && (
                <TableRow>
                  <TableCell
                    colSpan={3}
                    className="py-8 text-center text-muted-foreground"
                  >
                    Este grupo aún no tiene materias asignadas
                  </TableCell>
                </TableRow>
              )}
            </TableBody>
          </Table>
        </div>
      </section>

      <section className="space-y-3">
        <div className="flex items-center justify-between">
          <h2 className="text-xl font-bold">Alumnos inscritos</h2>
          <div className="flex items-center gap-2">
            <Allowed any={EDIT.tesoreria}>
              <Button
                variant="outline"
                disabled={generateCharges.isPending}
                onClick={() => generateCharges.mutate()}
              >
                {generateCharges.isPending
                  ? "Generando…"
                  : "Generar cargos del grupo"}
              </Button>
            </Allowed>
            <Allowed any={EDIT.movimientos}>
              <Button
                className="font-bold"
                disabled={(groupSubjects ?? []).length === 0}
                title={
                  (groupSubjects ?? []).length === 0
                    ? "Agregue materias al grupo antes de inscribir alumnos"
                    : undefined
                }
                onClick={() => setEnrollOpen(true)}
              >
                <UserPlus className="size-4" /> Inscribir alumno
              </Button>
            </Allowed>
            <Allowed any={EDIT.movimientos}>
              <Button
                variant="outline"
                disabled={(groupSubjects ?? []).length === 0}
                onClick={() => setOtherGroupOpen(true)}
              >
                <UserPlus className="size-4" /> Alumno de otro grupo
              </Button>
            </Allowed>
          </div>
        </div>
        <div className="rounded-md border bg-card">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Matrícula</TableHead>
                <TableHead>Nombre</TableHead>
                <TableHead>Materias inscritas</TableHead>
                <TableHead />
              </TableRow>
            </TableHeader>
            <TableBody>
              {enrolled.map((s) => (
                <TableRow key={s.student_id}>
                  <TableCell className="font-semibold" data-numeric>
                    {s.enrollment_number}
                  </TableCell>
                  <TableCell className="font-semibold">
                    {s.name}
                    {fromOtherGroup.has(s.student_id) && (
                      <Badge variant="secondary" className="ml-2">
                        De otro grupo · solo materias
                      </Badge>
                    )}
                  </TableCell>
                  <TableCell data-numeric>
                    {s.planSubjectIds.size} / {(groupSubjects ?? []).length}
                  </TableCell>
                  <TableCell className="text-right">
                    <div className="flex flex-wrap justify-end gap-2">
                      <Allowed any={EDIT.movimientos}>
                        <Button
                          variant="outline"
                          size="sm"
                          onClick={() => setAddingTo(s)}
                        >
                          <Plus className="size-4" /> Agregar materias
                        </Button>
                      </Allowed>
                      <Allowed any={EDIT.movimientos}>
                        <Button
                          variant="outline"
                          size="sm"
                          onClick={() => setDroppingFrom(s)}
                        >
                          <UserMinus className="size-4" /> Baja de materias
                        </Button>
                      </Allowed>
                      {!fromOtherGroup.has(s.student_id) && (
                        <Allowed any={EDIT.movimientos}>
                          <Button
                            variant="outline"
                            size="sm"
                            onClick={() => setMoving(s)}
                          >
                            <ArrowRightLeft className="size-4" /> Cambiar de grupo
                          </Button>
                        </Allowed>
                      )}
                    </div>
                  </TableCell>
                </TableRow>
              ))}
              {enrolled.length === 0 && (
                <TableRow>
                  <TableCell
                    colSpan={4}
                    className="py-8 text-center text-muted-foreground"
                  >
                    Sin alumnos inscritos
                  </TableCell>
                </TableRow>
              )}
            </TableBody>
          </Table>
        </div>

        {billing && billing.length > 0 && (
          <div className="space-y-2">
            <p className="text-sm text-muted-foreground">
              Facturación:{" "}
              <span className="font-semibold text-foreground" data-numeric>
                {billedCount} de {billing.length}
              </span>{" "}
              alumnos facturados. Usa «Generar cargos del grupo» para completar
              los faltantes.
            </p>
            <div className="rounded-md border bg-card">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Alumno</TableHead>
                    <TableHead>Matrícula</TableHead>
                    <TableHead>Cargos</TableHead>
                    <TableHead>Facturación</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {billing.map((b) => (
                    <TableRow key={b.student_id}>
                      <TableCell className="font-semibold">
                        {b.student_name}
                      </TableCell>
                      <TableCell data-numeric>{b.enrollment_number}</TableCell>
                      <TableCell data-numeric>{b.charges_count}</TableCell>
                      <TableCell>
                        <Badge variant={b.billed ? "outline" : "destructive"}>
                          {b.billed ? "Facturado" : "Sin cargos"}
                        </Badge>
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          </div>
        )}
      </section>

      <GroupSubjectDialog
        key={`${group.id}-${editingSubject?.id ?? "new"}`}
        open={subjectDialogOpen}
        onOpenChange={setSubjectDialogOpen}
        group={group}
        editing={editingSubject}
        planSubjects={planSubjects ?? []}
        teachers={teachers ?? []}
      />

      {addingTo && (
        <AddSubjectsDialog
          group={group}
          student={addingTo}
          planSubjects={planSubjects ?? []}
          onClose={() => setAddingTo(null)}
          onDone={() => {
            queryClient.invalidateQueries({
              queryKey: queryKeys.groupSubjects(group.id),
            });
            invalidateGrids();
            queryClient.invalidateQueries({ queryKey: ["kardex", addingTo.student_id] });
          }}
        />
      )}

      {droppingFrom && (
        <DropSubjectsDialog
          group={group}
          student={droppingFrom}
          subjectName={subjectName}
          onClose={() => setDroppingFrom(null)}
          onDone={() => refreshAfterChange(droppingFrom.student_id)}
        />
      )}

      {moving && (
        <ChangeGroupDialog
          group={group}
          groups={groups}
          student={moving}
          onClose={() => setMoving(null)}
          onDone={() => refreshAfterChange(moving.student_id)}
        />
      )}

      <OtherGroupStudentDialog
        key={`other-${group.id}`}
        open={otherGroupOpen}
        onOpenChange={setOtherGroupOpen}
        group={group}
        groupSubjects={groupSubjects ?? []}
        subjectName={subjectName}
        onDone={() => {
          invalidateGrids();
          queryClient.invalidateQueries({ queryKey: ["group-students", group.id] });
        }}
      />

      <EnrollDialog
        key={group.id}
        open={enrollOpen}
        onOpenChange={setEnrollOpen}
        group={group}
        groupSubjects={groupSubjects ?? []}
        subjectName={subjectName}
        onDone={() => {
          invalidateGrids();
          // the new student + its auto-generated charges change the billing roster
          queryClient.invalidateQueries({
            queryKey: queryKeys.groupBillingStatus(group.id),
          });
        }}
      />
    </div>
  );
}

// Inline row: teacher (Select, saves on change) and schedule (Input, saves on
// blur/Enter). Both persist via the group-subjects upsert (POST is idempotent by
// group_id + plan_subject_id) — no dialog, no extra backend endpoint.
function GroupSubjectRow({
  gs,
  group,
  teachers,
  subjectLabel,
}: {
  gs: GroupSubject;
  group: Group;
  teachers: UserPublic[];
  subjectLabel: string;
}) {
  const mayEdit = useAllowed()(EDIT.grupos);
  const queryClient = useQueryClient();
  const [schedule, setSchedule] = useState(gs.schedule_text ?? "");

  const save = useMutation({
    mutationFn: (patch: {
      teacher_user_id?: string | null;
      schedule_text?: string;
    }) =>
      api<GroupSubject>("/catalog/group-subjects", {
        method: "POST",
        body: JSON.stringify({
          group_id: group.id,
          plan_subject_id: gs.plan_subject_id,
          teacher_user_id: gs.teacher_user_id,
          schedule_text: gs.schedule_text,
          ...patch,
        }),
      }),
    onSuccess: () =>
      queryClient.invalidateQueries({
        queryKey: queryKeys.groupSubjects(group.id),
      }),
    onError: (e) =>
      toast.error(e instanceof ApiError ? e.message : "Error al guardar"),
  });

  function commitSchedule() {
    if (save.isPending) return; // don't overlap with an in-flight teacher save
    const next = schedule.trim();
    if (next !== (gs.schedule_text ?? "")) save.mutate({ schedule_text: next });
  }

  return (
    <TableRow>
      <TableCell className="font-semibold">{subjectLabel}</TableCell>
      <TableCell>
        <Select
          value={gs.teacher_user_id ?? NONE}
          onValueChange={(v) =>
            save.mutate({ teacher_user_id: v === NONE ? null : v })
          }
          disabled={save.isPending || !mayEdit}
        >
          <SelectTrigger className="w-full" aria-label="Profesor">
            <SelectValue placeholder="Sin asignar" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value={NONE}>Sin asignar</SelectItem>
            {teachers.map((t) => (
              <SelectItem key={t.id} value={t.id}>
                {t.full_name}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </TableCell>
      <TableCell>
        <Input
          value={schedule}
          disabled={save.isPending || !mayEdit}
          onChange={(e) => setSchedule(e.target.value)}
          onBlur={commitSchedule}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              e.currentTarget.blur();
            }
          }}
          placeholder="Lun y Mié 18:00–20:00"
          aria-label="Horario"
        />
      </TableCell>
    </TableRow>
  );
}

function GroupSubjectDialog({
  open,
  onOpenChange,
  group,
  editing,
  planSubjects,
  teachers,
}: {
  open: boolean;
  onOpenChange: (v: boolean) => void;
  group: Group;
  editing: GroupSubject | null;
  planSubjects: PlanSubject[];
  teachers: UserPublic[];
}) {
  const queryClient = useQueryClient();
  const [form, setForm] = useState({
    plan_subject_id: editing?.plan_subject_id ?? "",
    teacher_user_id: editing?.teacher_user_id ?? NONE,
    schedule_text: editing?.schedule_text ?? "",
  });

  const save = useMutation({
    mutationFn: () => {
      const body = JSON.stringify({
        group_id: group.id,
        plan_subject_id: form.plan_subject_id,
        teacher_user_id:
          form.teacher_user_id === NONE ? null : form.teacher_user_id,
        schedule_text: form.schedule_text,
      });
      return editing
        ? api<GroupSubject>(`/catalog/group-subjects/${editing.id}`, {
            method: "PATCH",
            body,
          })
        : api<GroupSubject>("/catalog/group-subjects", {
            method: "POST",
            body,
          });
    },
    onSuccess: () => {
      queryClient.invalidateQueries({
        queryKey: queryKeys.groupSubjects(group.id),
      });
      toast.success(editing ? "Materia actualizada" : "Materia agregada");
      onOpenChange(false);
    },
    onError: (e) =>
      toast.error(e instanceof ApiError ? e.message : "Error al guardar"),
  });

  const subjectOptions = planSubjects.map((s) => ({
    value: s.id,
    label: `${s.code} — ${s.name}`,
    hint: `Cuatrimestre ${s.period_number}`,
  }));
  const teacherOptions = [
    { value: NONE, label: "Sin asignar" },
    ...teachers.map((t) => ({ value: t.id, label: t.full_name, hint: t.email })),
  ];

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>
            {editing ? "Editar materia del grupo" : "Agregar materia al grupo"}
          </DialogTitle>
        </DialogHeader>
        <form
          className="grid gap-4"
          onSubmit={(e) => {
            e.preventDefault();
            save.mutate();
          }}
        >
          <div className="grid gap-2">
            <Label>Materia del plan</Label>
            <SearchableSelect
              value={form.plan_subject_id}
              onChange={(v) => setForm({ ...form, plan_subject_id: v })}
              options={subjectOptions}
              placeholder="Seleccione una materia"
            />
          </div>
          <div className="grid gap-2">
            <Label>Profesor</Label>
            <SearchableSelect
              value={form.teacher_user_id ?? NONE}
              onChange={(v) => setForm({ ...form, teacher_user_id: v })}
              options={teacherOptions}
              placeholder="Sin asignar"
            />
          </div>
          <div className="grid gap-2">
            <Label htmlFor="gs-schedule">Horario (texto)</Label>
            <Input
              id="gs-schedule"
              value={form.schedule_text}
              onChange={(e) =>
                setForm({ ...form, schedule_text: e.target.value })
              }
              placeholder="Lun y Mié 18:00–20:00"
            />
          </div>
          <DialogFooter>
            <Button
              type="submit"
              className="font-bold"
              disabled={save.isPending || !form.plan_subject_id}
            >
              {save.isPending ? "Guardando…" : "Guardar"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
