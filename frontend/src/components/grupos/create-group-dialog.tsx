// Grupos · «Nuevo grupo».
import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { api, ApiError } from "@/api/client";
import { queryKeys } from "@/api/query-keys";
import type { Campus, Group, PlanVersion, Rvoe } from "@/api/types";
import { ALL_CAMPUSES, useCampus } from "@/lib/campus-context";
import { SearchableSelect } from "@/components/searchable-select";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";

const NONE = "__none__";

export function CreateGroupDialog({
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
