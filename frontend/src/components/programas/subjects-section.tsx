// Carreras · materias de una versión del plan.
import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Plus, Pencil, SlidersHorizontal } from "lucide-react";
import { api, ApiError } from "@/api/client";
import { queryKeys } from "@/api/query-keys";
import type { PlanSubject } from "@/api/types";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Checkbox } from "@/components/ui/checkbox";
import { Skeleton } from "@/components/ui/skeleton";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Allowed, EDIT } from "@/components/allowed";
import { ComponentsDialog } from "@/components/programas/components-dialog";

// --- Plan subjects ------------------------------------------------------------

interface SubjectForm {
  code: string;
  name: string;
  period_number: number;
  credits: number;
  theory_hours: number;
  practice_hours: number;
  prerequisite_ids: string[];
}

const emptySubjectForm: SubjectForm = {
  code: "",
  name: "",
  period_number: 1,
  credits: 6,
  theory_hours: 0,
  practice_hours: 0,
  prerequisite_ids: [],
};

export function SubjectsSection({ planVersionId }: { planVersionId: string }) {
  const queryClient = useQueryClient();
  const { data: subjects, isLoading } = useQuery({
    queryKey: queryKeys.planSubjects(planVersionId),
    queryFn: () =>
      api<PlanSubject[]>(`/catalog/plan-versions/${planVersionId}/subjects`),
  });

  const [open, setOpen] = useState(false);
  const [editingSubject, setEditingSubject] = useState<PlanSubject | null>(null);
  const [form, setForm] = useState<SubjectForm>(emptySubjectForm);
  const [componentsFor, setComponentsFor] = useState<PlanSubject | null>(null);

  const save = useMutation({
    mutationFn: async () => {
      if (editingSubject) {
        const { prerequisite_ids, ...fields } = form;
        await api<PlanSubject>(`/catalog/plan-subjects/${editingSubject.id}`, {
          method: "PATCH",
          body: JSON.stringify(fields),
        });
        return api<PlanSubject>(
          `/catalog/plan-subjects/${editingSubject.id}/prerequisites`,
          { method: "PUT", body: JSON.stringify(prerequisite_ids) },
        );
      }
      return api<PlanSubject>("/catalog/plan-subjects", {
        method: "POST",
        body: JSON.stringify({ ...form, plan_version_id: planVersionId }),
      });
    },
    onSuccess: () => {
      queryClient.invalidateQueries({
        queryKey: queryKeys.planSubjects(planVersionId),
      });
      toast.success(editingSubject ? "Materia actualizada" : "Materia creada");
      setOpen(false);
    },
    onError: (e) =>
      toast.error(e instanceof ApiError ? e.message : "Error al guardar"),
  });

  const nameOf = (id: string) =>
    subjects?.find((s) => s.id === id)?.code ?? "?";

  const prereqCandidates = (subjects ?? []).filter(
    (s) =>
      (!editingSubject || s.id !== editingSubject.id) &&
      s.period_number < form.period_number,
  );

  return (
    <section className="space-y-3">
      <div className="flex items-center justify-between">
        <h2 className="text-xl font-bold">Materias del plan</h2>
        <Allowed any={EDIT.programas}>
          <Button
            variant="outline"
            onClick={() => {
              setEditingSubject(null);
              setForm(emptySubjectForm);
              setOpen(true);
            }}
          >
            <Plus className="size-4" /> Nueva materia
          </Button>
        </Allowed>
      </div>

      <div className="rounded-md border bg-card">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Cuatrimestre</TableHead>
              <TableHead>Clave</TableHead>
              <TableHead>Nombre</TableHead>
              <TableHead>Créditos</TableHead>
              <TableHead>Seriación (requiere)</TableHead>
              <TableHead className="w-28" />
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
            {subjects?.map((s) => (
              <TableRow key={s.id}>
                <TableCell data-numeric>{s.period_number}</TableCell>
                <TableCell className="font-semibold" data-numeric>
                  {s.code}
                </TableCell>
                <TableCell className="font-semibold">{s.name}</TableCell>
                <TableCell data-numeric>{s.credits}</TableCell>
                <TableCell className="text-muted-foreground">
                  {(s.prerequisite_ids ?? []).length > 0
                    ? (s.prerequisite_ids ?? []).map(nameOf).join(", ")
                    : "—"}
                </TableCell>
                <TableCell className="whitespace-nowrap">
                  <Allowed any={EDIT.programas}>
                    <Button
                      variant="ghost"
                      size="icon-sm"
                      aria-label="Editar materia"
                      title="Editar materia"
                      onClick={() => {
                        setEditingSubject(s);
                        setForm({
                          code: s.code,
                          name: s.name,
                          period_number: s.period_number,
                          credits: s.credits,
                          theory_hours: s.theory_hours,
                          practice_hours: s.practice_hours,
                          prerequisite_ids: s.prerequisite_ids ?? [],
                        });
                        setOpen(true);
                      }}
                    >
                      <Pencil className="size-4" />
                    </Button>
                  </Allowed>
                  <Allowed any={EDIT.programas}>
                    <Button
                      variant="ghost"
                      size="icon-sm"
                      aria-label="Componentes de evaluación"
                      title="Componentes de evaluación"
                      onClick={() => setComponentsFor(s)}
                    >
                      <SlidersHorizontal className="size-4" />
                    </Button>
                  </Allowed>
                </TableCell>
              </TableRow>
            ))}
            {subjects && subjects.length === 0 && (
              <TableRow>
                <TableCell
                  colSpan={6}
                  className="py-8 text-center text-muted-foreground"
                >
                  Esta versión del plan aún no tiene materias
                </TableCell>
              </TableRow>
            )}
          </TableBody>
        </Table>
      </div>

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>
              {editingSubject ? "Editar materia" : "Nueva materia"}
            </DialogTitle>
            {editingSubject && (
              <DialogDescription>
                Los cambios se reflejan en el kárdex y las actas de quienes ya la
                cursaron.
              </DialogDescription>
            )}
          </DialogHeader>
          <form
            className="grid gap-4"
            onSubmit={(e) => {
              e.preventDefault();
              save.mutate();
            }}
          >
            <div className="grid grid-cols-2 gap-4">
              <div className="grid gap-2">
                <Label htmlFor="s-code">Clave</Label>
                <Input
                  id="s-code"
                  required
                  value={form.code}
                  onChange={(e) =>
                    setForm({ ...form, code: e.target.value })
                  }
                  placeholder="DER-101"
                />
              </div>
              <div className="grid gap-2">
                <Label htmlFor="s-period">Cuatrimestre</Label>
                <Input
                  id="s-period"
                  type="number"
                  min={1}
                  max={20}
                  required
                  value={form.period_number}
                  onChange={(e) =>
                    setForm({
                      ...form,
                      period_number: Number(e.target.value),
                    })
                  }
                />
              </div>
            </div>
            <div className="grid gap-2">
              <Label htmlFor="s-name">Nombre</Label>
              <Input
                id="s-name"
                required
                value={form.name}
                onChange={(e) => setForm({ ...form, name: e.target.value })}
              />
            </div>
            <div className="grid grid-cols-3 gap-4">
              <div className="grid gap-2">
                <Label htmlFor="s-credits">Créditos</Label>
                <Input
                  id="s-credits"
                  type="number"
                  min={0}
                  step="0.5"
                  required
                  value={form.credits}
                  onChange={(e) =>
                    setForm({ ...form, credits: Number(e.target.value) })
                  }
                />
              </div>
              <div className="grid gap-2">
                <Label htmlFor="s-theory">Hrs. teoría</Label>
                <Input
                  id="s-theory"
                  type="number"
                  min={0}
                  value={form.theory_hours}
                  onChange={(e) =>
                    setForm({
                      ...form,
                      theory_hours: Number(e.target.value),
                    })
                  }
                />
              </div>
              <div className="grid gap-2">
                <Label htmlFor="s-practice">Hrs. práctica</Label>
                <Input
                  id="s-practice"
                  type="number"
                  min={0}
                  value={form.practice_hours}
                  onChange={(e) =>
                    setForm({
                      ...form,
                      practice_hours: Number(e.target.value),
                    })
                  }
                />
              </div>
            </div>
            <div className="grid gap-2">
              <Label>Seriación (materias prerequisito)</Label>
              {prereqCandidates.length === 0 ? (
                <p className="text-sm text-muted-foreground">
                  No hay materias de periodos anteriores para seriar.
                </p>
              ) : (
                <div className="max-h-48 space-y-1 overflow-y-auto rounded-md border p-2">
                  {prereqCandidates.map((s) => (
                    <label
                      key={s.id}
                      className="flex items-center gap-2 rounded-md px-2 py-1 text-sm hover:bg-muted"
                    >
                      <Checkbox
                        checked={form.prerequisite_ids.includes(s.id)}
                        onCheckedChange={(v) =>
                          setForm({
                            ...form,
                            prerequisite_ids:
                              v === true
                                ? [...form.prerequisite_ids, s.id]
                                : form.prerequisite_ids.filter(
                                    (id) => id !== s.id,
                                  ),
                          })
                        }
                      />
                      <span className="font-semibold">{s.code}</span>
                      <span className="truncate">{s.name}</span>
                      <span className="ml-auto text-xs text-muted-foreground">
                        Periodo {s.period_number}
                      </span>
                    </label>
                  ))}
                </div>
              )}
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

      {componentsFor && (
        <ComponentsDialog
          subject={componentsFor}
          onClose={() => setComponentsFor(null)}
        />
      )}
    </section>
  );
}
