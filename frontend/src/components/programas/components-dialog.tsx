// Carreras · componentes de evaluación de una materia (parciales, ordinario…).
import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Plus, Trash2 } from "lucide-react";
import { api, ApiError } from "@/api/client";
import { queryKeys } from "@/api/query-keys";
import type { EvaluationComponent, EvaluationKind, PlanSubject } from "@/api/types";
import { EVALUATION_KIND_LABELS } from "@/lib/format";
import { cn } from "@/lib/utils";
import { REPLACES_FINAL, weighsInFinal } from "@/lib/evaluation";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Checkbox } from "@/components/ui/checkbox";
import { Skeleton } from "@/components/ui/skeleton";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Allowed, EDIT } from "@/components/allowed";

// --- Evaluation components ------------------------------------------------------

export function ComponentsDialog({
  subject,
  onClose,
}: {
  subject: PlanSubject;
  onClose: () => void;
}) {
  const queryClient = useQueryClient();
  const { data: components, isLoading } = useQuery({
    queryKey: queryKeys.evaluationComponents(subject.id),
    queryFn: () =>
      api<EvaluationComponent[]>(
        `/catalog/plan-subjects/${subject.id}/evaluation-components`,
      ),
  });

  const [form, setForm] = useState({
    kind: "parcial" as EvaluationKind,
    label: "",
    weight_pct: 25,
    sequence: 1,
    counts_towards_final: true,
  });
  const isReplacement = REPLACES_FINAL.includes(form.kind);

  const add = useMutation({
    mutationFn: () =>
      api<EvaluationComponent>("/catalog/evaluation-components", {
        method: "POST",
        body: JSON.stringify({ ...form, plan_subject_id: subject.id }),
      }),
    onSuccess: () => {
      queryClient.invalidateQueries({
        queryKey: queryKeys.evaluationComponents(subject.id),
      });
      toast.success("Componente agregado");
      setForm((f) => ({ ...f, label: "", sequence: f.sequence + 1 }));
    },
    onError: (e) =>
      toast.error(e instanceof ApiError ? e.message : "Error al guardar"),
  });

  const remove = useMutation({
    mutationFn: (id: string) =>
      api(`/catalog/evaluation-components/${id}`, { method: "DELETE" }),
    onSuccess: () => {
      queryClient.invalidateQueries({
        queryKey: queryKeys.evaluationComponents(subject.id),
      });
      toast.success("Componente eliminado");
    },
    onError: (e) =>
      toast.error(e instanceof ApiError ? e.message : "Error al eliminar"),
  });

  const countingWeight = (components ?? [])
    .filter(weighsInFinal)
    .reduce((sum, c) => sum + c.weight_pct, 0);

  return (
    <Dialog open onOpenChange={(v) => !v && onClose()}>
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle>Evaluación de {subject.name}</DialogTitle>
          <DialogDescription>
            Los componentes que cuentan para la calificación final deben sumar
            100%.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-2">
          {isLoading && <Skeleton className="h-6 w-full" />}
          {components?.map((c) => (
            <div
              key={c.id}
              className="flex items-center gap-3 rounded-md border px-3 py-2 text-sm"
            >
              <Badge variant="secondary">{EVALUATION_KIND_LABELS[c.kind]}</Badge>
              <span className="font-semibold">{c.label}</span>
              <span className="ml-auto" data-numeric>
                {c.weight_pct}%
              </span>
              {!weighsInFinal(c) && (
                <span className="text-xs text-muted-foreground">
                  no cuenta
                </span>
              )}
              <Allowed any={EDIT.programas}>
                <Button
                  variant="ghost"
                  size="icon-sm"
                  aria-label="Eliminar"
                  disabled={remove.isPending}
                  onClick={() => remove.mutate(c.id)}
                >
                  <Trash2 className="size-4 text-destructive" />
                </Button>
              </Allowed>
            </div>
          ))}
          {components && components.length === 0 && (
            <p className="py-4 text-center text-sm text-muted-foreground">
              Sin componentes de evaluación
            </p>
          )}
          {components && components.length > 0 && (
            <p
              className={cn(
                "text-right text-sm font-semibold",
                Math.abs(countingWeight - 100) > 0.01
                  ? "text-destructive"
                  : "text-muted-foreground",
              )}
              data-numeric
            >
              Suma ponderada: {countingWeight}%
              {Math.abs(countingWeight - 100) > 0.01 && " (debe ser 100%)"}
            </p>
          )}
        </div>

        <form
          className="grid gap-3 border-t pt-4"
          onSubmit={(e) => {
            e.preventDefault();
            add.mutate();
          }}
        >
          <div className="grid grid-cols-2 gap-3">
            <div className="grid gap-2">
              <Label>Tipo</Label>
              <Select
                value={form.kind}
                onValueChange={(v) =>
                  setForm(
                    REPLACES_FINAL.includes(v as EvaluationKind)
                      ? // replace the final grade, never weigh in it
                        { ...form, kind: v as EvaluationKind, weight_pct: 0, counts_towards_final: false }
                      : { ...form, kind: v as EvaluationKind, counts_towards_final: true },
                  )
                }
              >
                <SelectTrigger className="w-full">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {(
                    Object.keys(EVALUATION_KIND_LABELS) as EvaluationKind[]
                  ).map((k) => (
                    <SelectItem key={k} value={k}>
                      {EVALUATION_KIND_LABELS[k]}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="grid gap-2">
              <Label htmlFor="c-label">Etiqueta</Label>
              <Input
                id="c-label"
                required
                value={form.label}
                onChange={(e) => setForm({ ...form, label: e.target.value })}
                placeholder="Parcial 1"
              />
            </div>
          </div>
          <div className="grid grid-cols-3 items-end gap-3">
            <div className="grid gap-2">
              <Label htmlFor="c-weight">Peso (%)</Label>
              <Input
                id="c-weight"
                type="number"
                min={0}
                max={100}
                step="0.1"
                required
                disabled={isReplacement}
                value={form.weight_pct}
                onChange={(e) =>
                  setForm({ ...form, weight_pct: Number(e.target.value) })
                }
              />
            </div>
            <div className="grid gap-2">
              <Label htmlFor="c-seq">Orden</Label>
              <Input
                id="c-seq"
                type="number"
                min={1}
                required
                value={form.sequence}
                onChange={(e) =>
                  setForm({ ...form, sequence: Number(e.target.value) })
                }
              />
            </div>
            <label className="flex items-center gap-2 pb-2 text-sm font-medium">
              <Checkbox
                checked={form.counts_towards_final}
                disabled={isReplacement}
                onCheckedChange={(v) =>
                  setForm({ ...form, counts_towards_final: v === true })
                }
              />
              Cuenta para final
            </label>
          </div>
          <DialogFooter>
            <Button type="submit" className="font-bold" disabled={add.isPending}>
              <Plus className="size-4" />
              {add.isPending ? "Agregando…" : "Agregar componente"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
