// Carreras · versiones del plan de estudios de un RVOE.
import { useEffect, useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Plus } from "lucide-react";
import { api, ApiError } from "@/api/client";
import { queryKeys } from "@/api/query-keys";
import type { PeriodType, PlanVersion } from "@/api/types";
import { PERIOD_TYPE_LABELS } from "@/lib/format";
import { cn } from "@/lib/utils";
import { EditPlanButton } from "@/components/catalog-dialogs";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Skeleton } from "@/components/ui/skeleton";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Allowed, EDIT } from "@/components/allowed";

// --- Plan versions -----------------------------------------------------------

export function PlanVersionSection({
  rvoeId,
  planVersionId,
  onSelectPlan,
  autoOpen,
  onCreated,
  onDismiss,
}: {
  rvoeId: string;
  planVersionId: string | null;
  onSelectPlan: (id: string | null) => void;
  autoOpen?: boolean;
  onCreated?: (plan: PlanVersion) => void;
  onDismiss?: () => void;
}) {
  const queryClient = useQueryClient();
  const { data: plans, isLoading } = useQuery({
    queryKey: queryKeys.planVersions(rvoeId),
    queryFn: () => api<PlanVersion[]>(`/catalog/plan-versions?rvoe_id=${rvoeId}`),
  });

  const [open, setOpen] = useState(false);
  const [form, setForm] = useState({
    version_label: "",
    period_type: "cuatrimestral" as PeriodType,
    periods_count: 9,
    min_attendance_pct: 80,
  });
  const openedByWizardRef = useRef(false);

  useEffect(() => {
    if (autoOpen && !open) {
      setForm({
        version_label: "",
        period_type: "cuatrimestral",
        periods_count: 9,
        min_attendance_pct: 80,
      });
      openedByWizardRef.current = true;
      setOpen(true);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [autoOpen]);

  const save = useMutation({
    mutationFn: () =>
      api<PlanVersion>("/catalog/plan-versions", {
        method: "POST",
        body: JSON.stringify({ ...form, rvoe_id: rvoeId }),
      }),
    onSuccess: (plan) => {
      queryClient.invalidateQueries({ queryKey: queryKeys.planVersions(rvoeId) });
      toast.success("Versión de plan creada");
      setOpen(false);
      if (openedByWizardRef.current) onCreated?.(plan);
      openedByWizardRef.current = false;
    },
    onError: (e) =>
      toast.error(e instanceof ApiError ? e.message : "Error al guardar"),
  });

  return (
    <section className="space-y-3">
      <div className="flex items-center justify-between">
        <h2 className="text-xl font-bold">Versiones del plan de estudios</h2>
        <Allowed any={EDIT.programas}>
          <Button
            variant="outline"
            onClick={() => {
              setForm({
                version_label: "",
                period_type: "cuatrimestral",
                periods_count: 9,
                min_attendance_pct: 80,
              });
              setOpen(true);
            }}
          >
            <Plus className="size-4" /> Nueva versión
          </Button>
        </Allowed>
      </div>

      <div className="rounded-md border bg-card">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Versión</TableHead>
              <TableHead>Tipo de periodo</TableHead>
              <TableHead>Periodos</TableHead>
              <TableHead>Asistencia mínima</TableHead>
              <TableHead>Estado</TableHead>
              <TableHead className="w-12" />
            </TableRow>
          </TableHeader>
          <TableBody>
            {isLoading && (
              <TableRow>
                <TableCell colSpan={6}>
                  <Skeleton className="h-6 w-full" />
                </TableCell>
              </TableRow>
            )}
            {plans?.map((p) => (
              <TableRow
                key={p.id}
                className={cn(
                  "cursor-pointer",
                  p.id === planVersionId && "bg-muted/60",
                )}
                onClick={() => onSelectPlan(p.id === planVersionId ? null : p.id)}
              >
                <TableCell className="font-semibold">{p.version_label}</TableCell>
                <TableCell className="text-muted-foreground">
                  {PERIOD_TYPE_LABELS[p.period_type]}
                </TableCell>
                <TableCell data-numeric>{p.periods_count}</TableCell>
                <TableCell data-numeric>{p.min_attendance_pct}%</TableCell>
                <TableCell>
                  <Badge variant={p.is_active ? "outline" : "destructive"}>
                    {p.is_active ? "Activa" : "Inactiva"}
                  </Badge>
                </TableCell>
                <TableCell className="text-right">
                  <EditPlanButton plan={p} />
                </TableCell>
              </TableRow>
            ))}
            {plans && plans.length === 0 && (
              <TableRow>
                <TableCell
                  colSpan={6}
                  className="py-8 text-center text-muted-foreground"
                >
                  Este RVOE aún no tiene versiones de plan
                </TableCell>
              </TableRow>
            )}
          </TableBody>
        </Table>
      </div>

      <Dialog
        open={open}
        onOpenChange={(v) => {
          setOpen(v);
          if (!v) {
            onDismiss?.();
            openedByWizardRef.current = false;
          }
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Nueva versión de plan</DialogTitle>
          </DialogHeader>
          <form
            className="grid gap-4"
            onSubmit={(e) => {
              e.preventDefault();
              save.mutate();
            }}
          >
            <div className="grid gap-2">
              <Label htmlFor="v-label">Etiqueta de versión</Label>
              <Input
                id="v-label"
                required
                value={form.version_label}
                onChange={(e) =>
                  setForm({ ...form, version_label: e.target.value })
                }
                placeholder="2023"
              />
            </div>
            <div className="grid grid-cols-2 gap-4">
              <div className="grid gap-2">
                <Label>Tipo de periodo</Label>
                <Select
                  value={form.period_type}
                  onValueChange={(v) =>
                    setForm({ ...form, period_type: v as PeriodType })
                  }
                >
                  <SelectTrigger className="w-full">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {(Object.keys(PERIOD_TYPE_LABELS) as PeriodType[]).map(
                      (p) => (
                        <SelectItem key={p} value={p}>
                          {PERIOD_TYPE_LABELS[p]}
                        </SelectItem>
                      ),
                    )}
                  </SelectContent>
                </Select>
              </div>
              <div className="grid gap-2">
                <Label htmlFor="v-count">Número de periodos</Label>
                <Input
                  id="v-count"
                  type="number"
                  min={1}
                  max={20}
                  required
                  value={form.periods_count}
                  onChange={(e) =>
                    setForm({ ...form, periods_count: Number(e.target.value) })
                  }
                />
              </div>
            </div>
            <div className="grid gap-2">
              <Label htmlFor="v-att">Asistencia mínima (%)</Label>
              <Input
                id="v-att"
                type="number"
                min={0}
                max={100}
                required
                value={form.min_attendance_pct}
                onChange={(e) =>
                  setForm({
                    ...form,
                    min_attendance_pct: Number(e.target.value),
                  })
                }
              />
            </div>
            <DialogFooter>
              <Button
                type="submit"
                className="font-bold"
                disabled={save.isPending}
              >
                {save.isPending ? "Guardando…" : "Guardar"}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </section>
  );
}
