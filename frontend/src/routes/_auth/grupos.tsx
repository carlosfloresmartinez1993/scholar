import { useMemo, useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { ArrowUpCircle, Plus, Users } from "lucide-react";
import { api } from "@/api/client";
import { Paginator, usePaged } from "@/components/paginator";
import { useLevelLabel } from "@/lib/levels";
import { queryKeys } from "@/api/query-keys";
import type { Campus, Group, Term } from "@/api/types";
import { cn } from "@/lib/utils";
import { EmptyState } from "@/components/empty-state";
import { ImportCalendarGroupsButton } from "@/components/grupos/calendar-import-dialog";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Allowed, EDIT } from "@/components/allowed";
import { usePlanVersionLabels, usePlanVersionLevels } from "@/components/grupos/plan-labels";
import { PromoteCycleDialog } from "@/components/grupos/promote-cycle-dialog";
import { CreateGroupDialog } from "@/components/grupos/create-group-dialog";
import { GroupDetail } from "@/components/grupos/group-detail";

export const Route = createFileRoute("/_auth/grupos")({
  component: GruposPage,
});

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
