import { useMemo, useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import {
  useMutation,
  useQueries,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query";
import { toast } from "sonner";
import {
  ArrowRightLeft,
  ArrowUpCircle,
  CalendarDays,
  Plus,
  UserMinus,
  UserPlus,
  Users,
} from "lucide-react";
import {
  api,
  ApiError,
  getCalendarGroups,
  linkGroupToCalendar,
  promoteCycle,
  withCapacityConfirm,
} from "@/api/client";
import { Paginator, usePaged } from "@/components/paginator";
import { useLevelLabel } from "@/lib/levels";
import { queryKeys } from "@/api/query-keys";
import type {
  Campus,
  GradeGrid,
  Group,
  GroupBillingStatus,
  GroupSubject,
  PlanSubject,
  PlanVersion,
  Program,
  PromoteCycleResult,
  Rvoe,
  Term,
  UserPublic,
} from "@/api/types";
import { cn } from "@/lib/utils";
import { ALL_CAMPUSES, useCampus } from "@/lib/campus-context";
import { EmptyState } from "@/components/empty-state";
import { GroupAdminButtons, ImportCalendarGroupsButton } from "@/components/group-admin-dialogs";
import { OtherGroupStudentDialog } from "@/components/other-group-dialogs";
import {
  ChangeGroupDialog,
  DropSubjectsDialog,
  type GroupStudentSubjects,
} from "@/components/enrollment-change-dialogs";
import { SearchableSelect } from "@/components/searchable-select";
import { StudentPicker } from "@/components/student-picker";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Checkbox } from "@/components/ui/checkbox";
import { Skeleton } from "@/components/ui/skeleton";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Dialog,
  DialogContent,
  DialogDescription,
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

export const Route = createFileRoute("/_auth/grupos")({
  component: GruposPage,
});

const NONE = "__none__";

/** plan_version_id -> "Programa · RVOE · Plan" */
function usePlanVersionLabels(): Map<string, string> {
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

/** plan_version_id -> the level of its carrera (bachillerato, licenciatura…) */
function usePlanVersionLevels(): Map<string, string> {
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
      if (program?.level) map.set(pv.id, program.level);
    }
    return map;
  }, [planVersions, rvoes, programs]);
}

const ALL_LEVELS = "__all__";

function GruposPage() {
  const { data: terms } = useQuery({
    queryKey: queryKeys.terms,
    queryFn: () => api<Term[]>("/catalog/terms"),
  });
  const [selectedTerm, setSelectedTerm] = useState<string | null>(null);
  const termId = selectedTerm ?? terms?.find((t) => t.is_open)?.id ?? null;

  const { data: groups, isLoading } = useQuery({
    queryKey: queryKeys.groups(termId ?? undefined),
    queryFn: () => api<Group[]>(`/catalog/groups?term_id=${termId}`),
    enabled: !!termId,
  });
  // the level a group belongs to is its carrera's (no extra capture)
  const planVersionLevels = usePlanVersionLevels();
  const levelLabel = useLevelLabel();
  const [levelFilter, setLevelFilter] = useState(ALL_LEVELS);
  // only the levels this cycle's groups have
  const levelsHere = useMemo(
    () =>
      [...new Set((groups ?? []).map((g) => planVersionLevels.get(g.plan_version_id)).filter(Boolean))]
        .map((code) => code as string)
        .sort((a, b) => levelLabel(a).localeCompare(levelLabel(b))),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [groups, planVersionLevels],
  );
  const shownGroups = useMemo(
    () =>
      levelFilter === ALL_LEVELS
        ? groups
        : groups?.filter((g) => planVersionLevels.get(g.plan_version_id) === levelFilter),
    [groups, levelFilter, planVersionLevels],
  );
  const paged = usePaged(shownGroups, [termId, levelFilter]);
  const { data: campuses } = useQuery({
    queryKey: queryKeys.campuses,
    queryFn: () => api<Campus[]>("/catalog/campuses"),
  });
  const planVersionLabels = usePlanVersionLabels();

  const [groupId, setGroupId] = useState<string | null>(null);
  const group = groups?.find((g) => g.id === groupId) ?? null;
  const [createOpen, setCreateOpen] = useState(false);
  const [promoteOpen, setPromoteOpen] = useState(false);

  const campusName = (id: string) =>
    campuses?.find((c) => c.id === id)?.name ?? "—";

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-3xl">Grupos</h1>
        <div className="flex items-center gap-2">
          <Select
            value={termId ?? ""}
            onValueChange={(v) => {
              setSelectedTerm(v);
              setGroupId(null);
            }}
          >
            <SelectTrigger className="w-64">
              <SelectValue placeholder="Seleccione un ciclo" />
            </SelectTrigger>
            <SelectContent>
              {terms?.map((t) => (
                <SelectItem key={t.id} value={t.id}>
                  {t.name}
                  {t.is_open ? " · abierto" : ""}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <Select value={levelFilter} onValueChange={setLevelFilter}>
            <SelectTrigger className="w-44" aria-label="Filtrar por nivel">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value={ALL_LEVELS}>Todos los niveles</SelectItem>
              {levelsHere.map((code) => (
                <SelectItem key={code} value={code}>
                  {levelLabel(code)}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <ImportCalendarGroupsButton termId={termId ?? null} />
          <Allowed any={EDIT.promocion}>
            <Button variant="outline" onClick={() => setPromoteOpen(true)}>
              <ArrowUpCircle className="size-4" /> Promoción de ciclo
            </Button>
          </Allowed>
          <Allowed any={EDIT.grupos}>
            <Button
              className="font-bold"
              disabled={!termId}
              onClick={() => setCreateOpen(true)}
            >
              <Plus className="size-4" /> Nuevo grupo
            </Button>
          </Allowed>
        </div>
      </div>

      {!termId ? (
        <EmptyState
          icon={Users}
          title="Seleccione un ciclo"
          description="Cree un ciclo en «Ciclos escolares» y selecciónelo para administrar sus grupos."
        />
      ) : (
        <>
        <div className="rounded-md border bg-card">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Código</TableHead>
                <TableHead>Nivel</TableHead>
                <TableHead>Plan de estudios</TableHead>
                <TableHead>Plantel</TableHead>
                <TableHead>Cuatrimestre</TableHead>
                <TableHead>Estado</TableHead>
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
              {paged.pageItems.map((g) => (
                <TableRow
                  key={g.id}
                  className={cn(
                    "cursor-pointer",
                    g.id === groupId && "bg-muted/60",
                  )}
                  onClick={() => setGroupId(g.id === groupId ? null : g.id)}
                >
                  <TableCell className="font-semibold" data-numeric>
                    {g.code}
                  </TableCell>
                  <TableCell className="whitespace-nowrap">
                    {levelLabel(planVersionLevels.get(g.plan_version_id)) || "—"}
                  </TableCell>
                  <TableCell>
                    {planVersionLabels.get(g.plan_version_id) ?? "—"}
                  </TableCell>
                  <TableCell className="text-muted-foreground">
                    {campusName(g.campus_id)}
                  </TableCell>
                  <TableCell data-numeric>{g.period_number}</TableCell>
                  <TableCell>
                    <Badge variant={g.is_active ? "outline" : "destructive"}>
                      {g.is_active ? "Activo" : "Inactivo"}
                    </Badge>
                  </TableCell>
                </TableRow>
              ))}
              {shownGroups && shownGroups.length === 0 && (
                <TableRow>
                  <TableCell
                    colSpan={6}
                    className="py-10 text-center text-muted-foreground"
                  >
                    {groups?.length
                      ? `Este ciclo no tiene grupos de ${levelLabel(levelFilter).toLowerCase()}`
                      : "Este ciclo no tiene grupos"}
                  </TableCell>
                </TableRow>
              )}
            </TableBody>
          </Table>
        </div>
        <Paginator page={paged.page} pageSize={paged.pageSize} total={paged.total} onPageChange={paged.setPage} onPageSizeChange={paged.setPageSize} />
        </>
      )}

      {group && (
        <GroupDetail group={group} groups={groups ?? []} onDeleted={() => setGroupId(null)} />
      )}

      {termId && (
        <CreateGroupDialog
          open={createOpen}
          onOpenChange={setCreateOpen}
          termId={termId}
          planVersionLabels={planVersionLabels}
        />
      )}

      <PromoteCycleDialog open={promoteOpen} onOpenChange={setPromoteOpen} />
    </div>
  );
}

// --- Cycle promotion -----------------------------------------

function PromoteCycleDialog({
  open,
  onOpenChange,
}: {
  open: boolean;
  onOpenChange: (v: boolean) => void;
}) {
  const queryClient = useQueryClient();
  const preview = useQuery({
    queryKey: queryKeys.promoteCyclePreview,
    queryFn: () => promoteCycle(true),
    enabled: open,
    staleTime: 0,
  });

  const run = useMutation({
    mutationFn: () => promoteCycle(false),
    onSuccess: (r: PromoteCycleResult) => {
      toast.success(
        `${r.promoted_count} promovidos, ${r.skipped_count} omitidos`,
      );
      queryClient.invalidateQueries({ queryKey: ["groups"] });
      preview.refetch();
    },
    onError: (e) =>
      toast.error(e instanceof ApiError ? e.message : "Error al promover"),
  });

  const data = preview.data;
  const isEmpty =
    data && data.promoted_count === 0 && data.skipped_count === 0;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[85vh] max-w-3xl overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Promoción de ciclo</DialogTitle>
          <DialogDescription>
            Mueve a los alumnos que acreditaron y continúan al grupo del siguiente
            cuatrimestre y les genera el cargo de reinscripción. Normalmente se ejecuta de forma
            automática antes de cada cuatrimestre; esta es una vista previa y
            ejecución manual.
          </DialogDescription>
        </DialogHeader>

        {preview.isLoading && <Skeleton className="h-24 w-full" />}
        {preview.isError && (
          <p className="text-sm text-destructive">
            No se pudo cargar la vista previa.
          </p>
        )}

        {data && (
          <div className="space-y-4">
            {isEmpty ? (
              <p className="py-6 text-center text-muted-foreground">
                No hay alumnos por promover en este momento.
              </p>
            ) : (
              <>
                <p className="text-sm">
                  <span className="font-semibold" data-numeric>
                    {data.promoted_count}
                  </span>{" "}
                  alumnos se promoverán ·{" "}
                  <span className="font-semibold" data-numeric>
                    {data.skipped_count}
                  </span>{" "}
                  omitidos
                </p>

                {data.promoted.length > 0 && (
                  <div className="rounded-md border bg-card">
                    <Table>
                      <TableHeader>
                        <TableRow>
                          <TableHead>Alumno</TableHead>
                          <TableHead>Matrícula</TableHead>
                          <TableHead>Grupo destino</TableHead>
                          <TableHead>Ciclo</TableHead>
                          <TableHead>Nota</TableHead>
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {data.promoted.map((p, i) => (
                          <TableRow key={`p-${i}`}>
                            <TableCell className="font-semibold">
                              {p.student}
                            </TableCell>
                            <TableCell data-numeric>{p.matricula}</TableCell>
                            <TableCell data-numeric>{p.target_group}</TableCell>
                            <TableCell>{p.term ?? "—"}</TableCell>
                            {/* e.g. «avanza con 2 reprobada(s)» (reglamento) */}
                            <TableCell className="text-muted-foreground">
                              {p.reason ?? "—"}
                            </TableCell>
                          </TableRow>
                        ))}
                      </TableBody>
                    </Table>
                  </div>
                )}

                {data.skipped.length > 0 && (
                  <div className="rounded-md border bg-card">
                    <Table>
                      <TableHeader>
                        <TableRow>
                          <TableHead>Alumno</TableHead>
                          <TableHead>Matrícula</TableHead>
                          <TableHead>Motivo</TableHead>
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {data.skipped.map((p, i) => (
                          <TableRow key={`s-${i}`}>
                            <TableCell className="font-semibold">
                              {p.student}
                            </TableCell>
                            <TableCell data-numeric>{p.matricula}</TableCell>
                            <TableCell className="text-muted-foreground">
                              {p.reason ?? "—"}
                            </TableCell>
                          </TableRow>
                        ))}
                      </TableBody>
                    </Table>
                  </div>
                )}
              </>
            )}
          </div>
        )}

        <DialogFooter>
          <Button
            className="font-bold"
            disabled={
              run.isPending ||
              preview.isFetching ||
              preview.isError ||
              !data ||
              isEmpty
            }
            onClick={() => run.mutate()}
          >
            {run.isPending ? "Promoviendo…" : "Promover y facturar"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function CreateGroupDialog({
  open,
  onOpenChange,
  termId,
  planVersionLabels,
}: {
  open: boolean;
  onOpenChange: (v: boolean) => void;
  termId: string;
  planVersionLabels: Map<string, string>;
}) {
  const queryClient = useQueryClient();
  const [form, setForm] = useState({
    code: "",
    period_number: 1,
    plan_version_id: "",
    promotes_from_group_id: NONE,
    campus_id: "",
    capacity: "",
  });

  // a group belongs to one plantel: it is chosen first (the header's by default)
  // and only plans whose RVOE is offered there can be picked
  const { campusId: headerCampusId } = useCampus();
  const { data: planVersions } = useQuery({
    queryKey: queryKeys.planVersions(),
    queryFn: () => api<PlanVersion[]>("/catalog/plan-versions"),
    enabled: open,
  });
  const { data: rvoes } = useQuery({
    queryKey: queryKeys.rvoes(),
    queryFn: () => api<Rvoe[]>("/catalog/rvoes"),
    enabled: open,
  });
  const { data: campuses } = useQuery({
    queryKey: queryKeys.campuses,
    queryFn: () => api<Campus[]>("/catalog/campuses"),
    enabled: open,
  });
  const campusChoice =
    form.campus_id ||
    (headerCampusId !== ALL_CAMPUSES ? headerCampusId : "") ||
    campuses?.[0]?.id ||
    "";
  const rvoeCampuses = (r: Rvoe) => (r.campus_ids?.length ? r.campus_ids : [r.campus_id]);
  const plansHere = new Set(
    (planVersions ?? [])
      .filter((pv) => {
        const rvoe = rvoes?.find((r) => r.id === pv.rvoe_id);
        return pv.is_active && rvoe && rvoeCampuses(rvoe).includes(campusChoice);
      })
      .map((pv) => pv.id),
  );

  const save = useMutation({
    mutationFn: () =>
      api<Group>("/catalog/groups", {
        method: "POST",
        body: JSON.stringify({
          code: form.code,
          period_number: form.period_number,
          plan_version_id: form.plan_version_id,
          promotes_from_group_id:
            form.promotes_from_group_id === NONE
              ? null
              : form.promotes_from_group_id,
          term_id: termId,
          campus_id: campusChoice || null,
          capacity: form.capacity.trim() ? Number(form.capacity) : null,
        }),
      }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["groups"] });
      toast.success("Grupo creado");
      onOpenChange(false);
      setForm({
        code: "",
        period_number: 1,
        plan_version_id: "",
        promotes_from_group_id: NONE,
        campus_id: form.campus_id, // keep the plantel for the next group
        capacity: form.capacity, // and the cupo
      });
    },
    onError: (e) =>
      toast.error(e instanceof ApiError ? e.message : "Error al guardar"),
  });

  // Candidate source groups: same plan version, from a different (previous) term.
  const { data: planGroups } = useQuery({
    queryKey: queryKeys.groups(`plan-${form.plan_version_id}`),
    queryFn: () =>
      api<Group[]>(`/catalog/groups?plan_version_id=${form.plan_version_id}`),
    enabled: open && !!form.plan_version_id,
  });
  // valid predecessors only: same plan, the immediately previous period, and a
  // different (earlier) term — mirrors the backend lineage check.
  const sourceOptions = (planGroups ?? []).filter(
    (g) =>
      g.term_id !== termId &&
      g.campus_id === campusChoice &&
      g.period_number === form.period_number - 1,
  );

  const planOptions = [...planVersionLabels.entries()]
    .filter(([value]) => plansHere.has(value))
    .map(([value, label]) => ({ value, label }));

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Nuevo grupo</DialogTitle>
        </DialogHeader>
        <form
          className="grid gap-4"
          onSubmit={(e) => {
            e.preventDefault();
            save.mutate();
          }}
        >
          <div className="grid gap-2">
            <Label>Plantel</Label>
            <Select
              value={campusChoice}
              onValueChange={(v) =>
                setForm({
                  ...form,
                  campus_id: v,
                  plan_version_id: "", // plans depend on the plantel
                  promotes_from_group_id: NONE,
                })
              }
            >
              <SelectTrigger className="w-full">
                <SelectValue placeholder="Seleccione un plantel" />
              </SelectTrigger>
              <SelectContent>
                {campuses?.map((c) => (
                  <SelectItem key={c.id} value={c.id}>
                    {c.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <p className="text-xs text-muted-foreground">
              Cada plantel tiene sus propios grupos: el mismo código puede existir en
              otro plantel.
            </p>
          </div>
          <div className="grid grid-cols-3 gap-4">
            <div className="grid gap-2">
              <Label htmlFor="g-code">Código</Label>
              <Input
                id="g-code"
                required
                value={form.code}
                onChange={(e) => setForm({ ...form, code: e.target.value })}
                placeholder="LDER-1A"
              />
            </div>
            <div className="grid gap-2">
              <Label htmlFor="g-period">Cuatrimestre</Label>
              <Input
                id="g-period"
                type="number"
                min={1}
                max={20}
                required
                value={form.period_number}
                onChange={(e) =>
                  setForm({
                    ...form,
                    period_number: Number(e.target.value),
                    promotes_from_group_id: NONE, // predecessors depend on the period
                  })
                }
              />
            </div>
            <div className="grid gap-2">
              <Label htmlFor="g-capacity">Cupo (opcional)</Label>
              <Input
                id="g-capacity"
                type="number"
                min={1}
                max={1000}
                placeholder="Sin límite"
                value={form.capacity}
                onChange={(e) => setForm({ ...form, capacity: e.target.value })}
              />
            </div>
          </div>
          <div className="grid gap-2">
            <Label>Plan de estudios</Label>
            <SearchableSelect
              value={form.plan_version_id}
              onChange={(v) =>
                setForm({ ...form, plan_version_id: v, promotes_from_group_id: NONE })
              }
              options={planOptions}
              placeholder="Seleccione un plan"
            />
            {campusChoice && planOptions.length === 0 && (
              <p className="text-xs text-destructive">
                Este plantel no tiene planes con RVOE. Registra el RVOE de la carrera
                en este plantel (o márcalo en «También se imparte en») desde Carreras.
              </p>
            )}
          </div>
          <div className="grid gap-2">
            <Label>Proviene del grupo anterior (opcional)</Label>
            <Select
              value={form.promotes_from_group_id}
              onValueChange={(v) =>
                setForm({ ...form, promotes_from_group_id: v })
              }
              disabled={!form.plan_version_id}
            >
              <SelectTrigger className="w-full">
                <SelectValue placeholder="Ninguno" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value={NONE}>Ninguno</SelectItem>
                {sourceOptions.map((g) => (
                  <SelectItem key={g.id} value={g.id}>
                    {g.code} · Periodo {g.period_number}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <p className="text-xs text-muted-foreground">
              Al promover el ciclo, los alumnos que acrediten en ese grupo pasarán
              a este.
            </p>
          </div>
          <DialogFooter>
            <Button
              type="submit"
              className="font-bold"
              disabled={save.isPending || !form.plan_version_id || !campusChoice}
            >
              {save.isPending ? "Guardando…" : "Guardar"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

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

  return (
    <section className="flex flex-wrap items-center gap-3 rounded-md border bg-card px-4 py-3">
      <CalendarDays className="size-4 text-muted-foreground" />
      <span className="text-sm font-semibold">Calendario</span>
      {isError ? (
        <span className="text-sm text-muted-foreground">
          Integración con el calendario no disponible
        </span>
      ) : (
        <>
          {group.calendar_group_id ? (
            <Badge variant="secondary">
              {linked?.code ?? group.calendar_group_id}
            </Badge>
          ) : (
            <span className="text-sm text-muted-foreground">Sin vincular</span>
          )}
          <div className="ml-auto w-72">
            <Select
              value={group.calendar_group_id ?? NONE}
              onValueChange={(v) => link.mutate(v === NONE ? null : v)}
              disabled={link.isPending || !allowed(EDIT.grupos)}
            >
              <SelectTrigger className="w-full">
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
        </>
      )}
    </section>
  );
}

// --- Group detail ------------------------------------------------------------

function GroupDetail({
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

interface EnrolledStudent {
  student_id: string;
  name: string;
  enrollment_number: string;
  planSubjectIds: Set<string>; // materias that student takes in this group
  subjects: GroupStudentSubjects["subjects"];
}

// Add plan subjects to a student already in the group, at any point of the term.
// Any materia of the group's plan can be picked; one the group doesn't teach yet is
// added to it. No new inscripción, so nothing is billed.
function AddSubjectsDialog({
  group,
  student,
  planSubjects,
  onClose,
  onDone,
}: {
  group: Group;
  student: EnrolledStudent;
  planSubjects: PlanSubject[];
  onClose: () => void;
  onDone: () => void;
}) {
  const [subjectIds, setSubjectIds] = useState<string[]>([]);
  const [override, setOverride] = useState(false);

  const add = useMutation({
    mutationFn: () =>
      api(`/students/group-enrollments/subjects`, {
        method: "POST",
        body: JSON.stringify({
          student_id: student.student_id,
          group_id: group.id,
          plan_subject_ids: subjectIds,
          override_prerequisites: override,
        }),
      }),
    onSuccess: () => {
      onDone();
      toast.success(
        subjectIds.length === 1 ? "Materia agregada" : "Materias agregadas",
      );
      onClose();
    },
    onError: (e) =>
      toast.error(
        e instanceof ApiError ? `No se pudo agregar: ${e.message}` : "Error al agregar",
        { duration: 8000 },
      ),
  });

  const byPeriod = new Map<number, PlanSubject[]>();
  for (const s of planSubjects) {
    byPeriod.set(s.period_number, [...(byPeriod.get(s.period_number) ?? []), s]);
  }

  return (
    <Dialog open onOpenChange={(v) => !v && onClose()}>
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle>Agregar materias a {student.name}</DialogTitle>
          <DialogDescription>
            Materias del plan hasta el cuatrimestre del grupo ({group.period_number}.º)
            que cursará en {group.code}; una anterior que tenga reprobada queda como
            recursamiento. Si el grupo aún no la imparte, se agrega. No genera cargos.
          </DialogDescription>
        </DialogHeader>
        <form
          className="grid gap-4"
          onSubmit={(e) => {
            e.preventDefault();
            add.mutate();
          }}
        >
          <div className="max-h-72 space-y-3 overflow-y-auto rounded-md border p-2">
            {[...byPeriod.entries()]
              .sort(([a], [b]) => a - b)
              .map(([period, subjects]) => (
                <div key={period} className="space-y-1">
                  <p className="px-2 text-xs font-bold text-muted-foreground">
                    Periodo {period}
                  </p>
                  {subjects.map((s) => {
                    const taken = student.planSubjectIds.has(s.id);
                    // never ahead of the group's cuatrimestre
                    const later = s.period_number > group.period_number;
                    return (
                      <label
                        key={s.id}
                        className={cn(
                          "flex items-center gap-2 rounded-md px-2 py-1 text-sm",
                          taken || later ? "text-muted-foreground" : "hover:bg-muted",
                        )}
                      >
                        <Checkbox
                          disabled={taken || later}
                          checked={taken || subjectIds.includes(s.id)}
                          onCheckedChange={(v) =>
                            setSubjectIds(
                              v === true
                                ? [...subjectIds, s.id]
                                : subjectIds.filter((id) => id !== s.id),
                            )
                          }
                        />
                        <span className="font-semibold" data-numeric>
                          {s.code}
                        </span>
                        <span className="truncate">{s.name}</span>
                        {taken && (
                          <Badge variant="secondary" className="ml-auto">
                            Inscrita
                          </Badge>
                        )}
                        {later && !taken && (
                          <span className="ml-auto text-xs">Cuatrimestre posterior</span>
                        )}
                      </label>
                    );
                  })}
                </div>
              ))}
          </div>
          <details className="text-sm">
            <summary className="cursor-pointer text-muted-foreground">
              Opciones avanzadas
            </summary>
            <label className="mt-2 flex items-center gap-2 font-medium">
              <Checkbox
                checked={override}
                onCheckedChange={(v) => setOverride(v === true)}
              />
              Omitir validación de seriación (autorización especial)
            </label>
          </details>
          <DialogFooter>
            <Button
              type="submit"
              className="font-bold"
              disabled={add.isPending || subjectIds.length === 0}
            >
              {add.isPending ? "Agregando…" : "Agregar"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function EnrollDialog({
  open,
  onOpenChange,
  group,
  groupSubjects,
  subjectName,
  onDone,
}: {
  open: boolean;
  onOpenChange: (v: boolean) => void;
  group: Group;
  groupSubjects: GroupSubject[];
  subjectName: (planSubjectId: string) => string;
  onDone: () => void;
}) {
  const [studentId, setStudentId] = useState("");
  const [subjectIds, setSubjectIds] = useState<string[]>([]);
  const [override, setOverride] = useState(false);
  const [waiveEnrollmentFee, setWaiveEnrollmentFee] = useState(false);

  // only students of the group's campus (Servo Plantel key) and carrera: a student
  // always enters with a group, so everyone who may enroll here is already in it

  const enroll = useMutation({
    mutationFn: () =>
      withCapacityConfirm((allowOverCapacity) =>
        api(`/students/group-enrollments`, {
          method: "POST",
          body: JSON.stringify({
            student_id: studentId,
            group_id: group.id,
            plan_subject_ids: subjectIds,
            override_prerequisites: override,
            waive_enrollment_fee: waiveEnrollmentFee,
            allow_over_capacity: allowOverCapacity,
          }),
        }),
      ),
    onSuccess: () => {
      onDone();
      toast.success("Alumno inscrito. Verifica los cargos en su estado de cuenta");
      onOpenChange(false);
      setStudentId("");
      setSubjectIds([]);
      setOverride(false);
      setWaiveEnrollmentFee(false);
    },
    onError: (e) => {
      if (e instanceof ApiError && e.status === 409) {
        toast.error(`No se pudo inscribir: ${e.message}`, { duration: 8000 });
      } else {
        toast.error(e instanceof ApiError ? e.message : "Error al inscribir");
      }
    },
  });

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle>Inscribir alumno a {group.code}</DialogTitle>
          <DialogDescription>
            Solo aparecen alumnos de la carrera del grupo; los de nuevo ingreso
            se inscriben desde «Inscripciones». Se validará la seriación y que el
            RVOE del plan esté vigente. Si no selecciona materias se inscribirá a
            todas.
          </DialogDescription>
        </DialogHeader>
        <form
          className="grid gap-4"
          onSubmit={(e) => {
            e.preventDefault();
            enroll.mutate();
          }}
        >
          <div className="grid gap-2">
            <Label>Alumno</Label>
            <StudentPicker
              value={studentId}
              onChange={setStudentId}
              filters={{
                campus_id: group.campus_id,
                carrera_of_plan_version_id: group.plan_version_id,
              }}
            />
          </div>
          <div className="grid gap-2">
            <Label>Materias (opcional — vacío inscribe todas)</Label>
            <div className="max-h-44 space-y-1 overflow-y-auto rounded-md border p-2">
              {groupSubjects.map((gs) => (
                <label
                  key={gs.id}
                  className="flex items-center gap-2 rounded-md px-2 py-1 text-sm hover:bg-muted"
                >
                  <Checkbox
                    checked={subjectIds.includes(gs.plan_subject_id)}
                    onCheckedChange={(v) =>
                      setSubjectIds(
                        v === true
                          ? [...subjectIds, gs.plan_subject_id]
                          : subjectIds.filter(
                              (id) => id !== gs.plan_subject_id,
                            ),
                      )
                    }
                  />
                  <span className="truncate">
                    {subjectName(gs.plan_subject_id)}
                  </span>
                </label>
              ))}
            </div>
          </div>
          <label className="flex items-center gap-2 text-sm font-medium">
            <Checkbox
              checked={waiveEnrollmentFee}
              onCheckedChange={(v) => setWaiveEnrollmentFee(v === true)}
            />
            Condonar inscripción (no cobrar)
          </label>
          <details className="text-sm">
            <summary className="cursor-pointer text-muted-foreground">
              Opciones avanzadas
            </summary>
            <label className="mt-2 flex items-center gap-2 font-medium">
              <Checkbox
                checked={override}
                onCheckedChange={(v) => setOverride(v === true)}
              />
              Omitir validación de seriación (autorización especial)
            </label>
          </details>
          <DialogFooter>
            <Button
              type="submit"
              className="font-bold"
              disabled={enroll.isPending || !studentId}
            >
              {enroll.isPending ? "Inscribiendo…" : "Inscribir"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
