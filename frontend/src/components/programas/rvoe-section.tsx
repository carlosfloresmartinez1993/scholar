// Carreras · los RVOE de una carrera.
import { useEffect, useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Plus, Pencil } from "lucide-react";
import { api, ApiError, getCalendarPrograms } from "@/api/client";
import { queryKeys } from "@/api/query-keys";
import type { Campus, Modality, Program, Rvoe, RvoeAuthority, RvoeStatus } from "@/api/types";
import { formatDate, MODALITY_LABELS, RVOE_STATUS_LABELS } from "@/lib/format";
import { cn } from "@/lib/utils";
import { ALL_CAMPUSES, useCampus } from "@/lib/campus-context";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Checkbox } from "@/components/ui/checkbox";
import { Skeleton } from "@/components/ui/skeleton";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Allowed, EDIT } from "@/components/allowed";

function rvoeBadgeVariant(
  status: RvoeStatus,
): "default" | "secondary" | "destructive" | "outline" {
  switch (status) {
    case "vigente":
      return "default";
    case "en_tramite_modificacion":
      return "secondary";
    case "cancelado":
      return "destructive";
    default:
      return "outline";
  }
}

// --- RVOEs ---------------------------------------------------------------------

interface RvoeForm {
  agreement_number: string;
  authority: RvoeAuthority;
  modality: Modality;
  issue_date: string;
  valid_until: string;
  status: RvoeStatus;
  notes: string;
  campus_id: string;
  extra_campus_ids: string[];
}

const emptyRvoeForm: RvoeForm = {
  agreement_number: "",
  authority: "estatal",
  modality: "escolarizada",
  issue_date: "",
  valid_until: "",
  status: "vigente",
  notes: "",
  campus_id: "",
  extra_campus_ids: [],
};

export function RvoeSection({
  program,
  rvoeId,
  onSelectRvoe,
  autoOpen,
  onCreated,
  onDismiss,
}: {
  program: Program;
  rvoeId: string | null;
  onSelectRvoe: (id: string | null) => void;
  autoOpen?: boolean;
  onCreated?: (rvoe: Rvoe) => void;
  onDismiss?: () => void;
}) {
  const queryClient = useQueryClient();
  const { data: rvoes, isLoading } = useQuery({
    queryKey: queryKeys.rvoes(program.id),
    queryFn: () => api<Rvoe[]>(`/catalog/rvoes?program_id=${program.id}`),
  });
  const { data: campuses } = useQuery({
    queryKey: queryKeys.campuses,
    queryFn: () => api<Campus[]>("/catalog/campuses"),
  });

  const { campusId: headerCampusId } = useCampus();
  const [open, setOpen] = useState(false);
  const [editing, setEditing] = useState<Rvoe | null>(null);
  const [form, setForm] = useState<RvoeForm>(emptyRvoeForm);
  const openedByWizardRef = useRef(false);

  // a program that came from the calendar: a new RVOE starts with the number and
  // the campus the calendar has for it (date and authority are captured here)
  const { data: calendarPrograms } = useQuery({
    queryKey: queryKeys.calendarPrograms,
    queryFn: getCalendarPrograms,
    retry: false,
    enabled: !!program.calendar_program_id,
  });
  function newRvoeForm(): RvoeForm {
    const cal = calendarPrograms?.find((cp) => cp.id === program.calendar_program_id);
    const number = cal?.rvoe?.trim() ?? "";
    const pending = number && !rvoes?.some((r) => r.agreement_number === number);
    const campus = campuses?.find((c) => c.calendar_campus_id && c.calendar_campus_id === cal?.campus_id);
    return {
      ...emptyRvoeForm,
      agreement_number: pending ? number : "",
      // the calendar's plantel; else the one chosen in the header; else the first
      campus_id:
        (pending ? campus?.id : undefined) ??
        (headerCampusId !== ALL_CAMPUSES ? headerCampusId : undefined) ??
        campuses?.[0]?.id ??
        "",
    };
  }

  useEffect(() => {
    if (autoOpen && !open) {
      setEditing(null);
      setForm(newRvoeForm());
      openedByWizardRef.current = true;
      setOpen(true);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [autoOpen]);

  const save = useMutation({
    mutationFn: () => {
      if (editing) {
        return api<Rvoe>(`/catalog/rvoes/${editing.id}`, {
          method: "PATCH",
          body: JSON.stringify({
            agreement_number: form.agreement_number,
            authority: form.authority,
            issue_date: form.issue_date,
            valid_until: form.valid_until || null,
            status: form.status,
            notes: form.notes,
            extra_campus_ids: form.extra_campus_ids,
          }),
        });
      }
      return api<Rvoe>("/catalog/rvoes", {
        method: "POST",
        body: JSON.stringify({
          agreement_number: form.agreement_number,
          authority: form.authority,
          modality: form.modality,
          issue_date: form.issue_date,
          valid_until: form.valid_until || null,
          status: form.status,
          notes: form.notes,
          program_id: program.id,
          campus_id: form.campus_id,
          extra_campus_ids: form.extra_campus_ids,
        }),
      });
    },
    onSuccess: (rvoe) => {
      queryClient.invalidateQueries({ queryKey: queryKeys.rvoes(program.id) });
      queryClient.invalidateQueries({ queryKey: queryKeys.programs });
      toast.success(editing ? "RVOE actualizado" : "RVOE registrado");
      setOpen(false);
      if (!editing && openedByWizardRef.current) onCreated?.(rvoe);
      openedByWizardRef.current = false;
    },
    onError: (e) =>
      toast.error(e instanceof ApiError ? e.message : "Error al guardar"),
  });

  const campusName = (id: string) =>
    campuses?.find((c) => c.id === id)?.name ?? "—";

  return (
    <section className="space-y-3">
      <div className="flex items-center justify-between">
        <h2 className="text-xl font-bold">RVOEs de {program.name}</h2>
        <Allowed any={EDIT.programas}>
          <Button
            variant="outline"
            onClick={() => {
              setEditing(null);
              setForm(newRvoeForm());
              setOpen(true);
            }}
          >
            <Plus className="size-4" /> Nuevo RVOE
          </Button>
        </Allowed>
      </div>

      <div className="rounded-md border bg-card">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Acuerdo</TableHead>
              <TableHead>Autoridad</TableHead>
              <TableHead>Modalidad</TableHead>
              <TableHead>Plantel</TableHead>
              <TableHead>Expedición</TableHead>
              <TableHead>Vigencia</TableHead>
              <TableHead>Estatus</TableHead>
              <TableHead className="w-16" />
            </TableRow>
          </TableHeader>
          <TableBody>
            {isLoading && (
              <TableRow>
                <TableCell colSpan={8}>
                  <Skeleton className="h-6 w-full" />
                </TableCell>
              </TableRow>
            )}
            {rvoes?.map((r) => (
              <TableRow
                key={r.id}
                className={cn("cursor-pointer", r.id === rvoeId && "bg-muted/60")}
                onClick={() => onSelectRvoe(r.id === rvoeId ? null : r.id)}
              >
                <TableCell className="font-semibold" data-numeric>
                  {r.agreement_number}
                </TableCell>
                <TableCell className="capitalize text-muted-foreground">
                  {r.authority}
                </TableCell>
                <TableCell className="text-muted-foreground">
                  {MODALITY_LABELS[r.modality]}
                </TableCell>
                <TableCell>
                  {(r.campus_ids?.length ? r.campus_ids : [r.campus_id])
                    .map(campusName)
                    .join(", ")}
                </TableCell>
                <TableCell>{formatDate(r.issue_date)}</TableCell>
                <TableCell>
                  {r.valid_until ? formatDate(r.valid_until) : "Indefinida"}
                </TableCell>
                <TableCell>
                  <Badge variant={rvoeBadgeVariant(r.status)}>
                    {RVOE_STATUS_LABELS[r.status]}
                  </Badge>
                </TableCell>
                <TableCell>
                  <Allowed any={EDIT.programas}>
                    <Button
                      variant="ghost"
                      size="icon-sm"
                      aria-label="Editar"
                      onClick={(e) => {
                        e.stopPropagation();
                        setEditing(r);
                        setForm({
                          agreement_number: r.agreement_number,
                          authority: r.authority,
                          modality: r.modality,
                          issue_date: r.issue_date,
                          valid_until: r.valid_until ?? "",
                          status: r.status,
                          notes: r.notes,
                          campus_id: r.campus_id,
                          extra_campus_ids: (r.campus_ids ?? []).filter(
                            (c) => c !== r.campus_id,
                          ),
                        });
                        setOpen(true);
                      }}
                    >
                      <Pencil className="size-4" />
                    </Button>
                  </Allowed>
                </TableCell>
              </TableRow>
            ))}
            {rvoes && rvoes.length === 0 && (
              <TableRow>
                <TableCell
                  colSpan={8}
                  className="py-8 text-center text-muted-foreground"
                >
                  Esta carrera aún no tiene RVOE registrado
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
            <DialogTitle>{editing ? "Editar RVOE" : "Nuevo RVOE"}</DialogTitle>
          </DialogHeader>
          <form
            className="grid gap-4"
            onSubmit={(e) => {
              e.preventDefault();
              save.mutate();
            }}
          >
            <div className="grid gap-2">
              <Label htmlFor="r-num">Número de acuerdo</Label>
              <Input
                id="r-num"
                required
                value={form.agreement_number}
                onChange={(e) =>
                  setForm({ ...form, agreement_number: e.target.value })
                }
                placeholder="20230123"
              />
            </div>
            <div className="grid grid-cols-2 gap-4">
              <div className="grid gap-2">
                <Label>Autoridad</Label>
                <Select
                  value={form.authority}
                  onValueChange={(v) =>
                    setForm({ ...form, authority: v as RvoeAuthority })
                  }
                >
                  <SelectTrigger className="w-full">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="estatal">Estatal</SelectItem>
                    <SelectItem value="federal">Federal</SelectItem>
                  </SelectContent>
                </Select>
              </div>
              <div className="grid gap-2">
                <Label>Modalidad</Label>
                <Select
                  value={form.modality}
                  onValueChange={(v) =>
                    setForm({ ...form, modality: v as Modality })
                  }
                  disabled={!!editing}
                >
                  <SelectTrigger className="w-full">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {(Object.keys(MODALITY_LABELS) as Modality[]).map((m) => (
                      <SelectItem key={m} value={m}>
                        {MODALITY_LABELS[m]}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            </div>
            {editing ? (
              <div className="grid gap-1">
                <Label>Plantel principal</Label>
                <p className="text-sm text-muted-foreground">{campusName(form.campus_id)}</p>
              </div>
            ) : (
              <div className="grid gap-2">
                <Label>Plantel principal</Label>
                <Select
                  value={form.campus_id}
                  onValueChange={(v) =>
                    setForm({
                      ...form,
                      campus_id: v,
                      extra_campus_ids: form.extra_campus_ids.filter((c) => c !== v),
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
              </div>
            )}
            {(campuses?.length ?? 0) > 1 && (
              <div className="grid gap-2">
                <Label>También se imparte en</Label>
                <p className="text-xs text-muted-foreground">
                  Mismo RVOE y mismo plan; cada grupo se abre en uno de estos planteles.
                </p>
                <div className="grid grid-cols-2 gap-2">
                  {campuses
                    ?.filter((c) => c.id !== form.campus_id)
                    .map((c) => (
                      <label key={c.id} className="flex items-center gap-2 text-sm">
                        <Checkbox
                          checked={form.extra_campus_ids.includes(c.id)}
                          onCheckedChange={(v) =>
                            setForm({
                              ...form,
                              extra_campus_ids: v
                                ? [...form.extra_campus_ids, c.id]
                                : form.extra_campus_ids.filter((x) => x !== c.id),
                            })
                          }
                        />
                        {c.name}
                      </label>
                    ))}
                </div>
              </div>
            )}
            <div className="grid grid-cols-2 gap-4">
              <div className="grid gap-2">
                <Label htmlFor="r-issue">Fecha de expedición</Label>
                <Input
                  id="r-issue"
                  type="date"
                  required
                  value={form.issue_date}
                  onChange={(e) =>
                    setForm({ ...form, issue_date: e.target.value })
                  }
                />
              </div>
              <div className="grid gap-2">
                <Label htmlFor="r-until">Vigente hasta (opcional)</Label>
                <Input
                  id="r-until"
                  type="date"
                  value={form.valid_until}
                  onChange={(e) =>
                    setForm({ ...form, valid_until: e.target.value })
                  }
                />
              </div>
            </div>
            <div className="grid gap-2">
              <Label>Estatus</Label>
              <Select
                value={form.status}
                onValueChange={(v) =>
                  setForm({ ...form, status: v as RvoeStatus })
                }
              >
                <SelectTrigger className="w-full">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {(Object.keys(RVOE_STATUS_LABELS) as RvoeStatus[]).map(
                    (s) => (
                      <SelectItem key={s} value={s}>
                        {RVOE_STATUS_LABELS[s]}
                      </SelectItem>
                    ),
                  )}
                </SelectContent>
              </Select>
            </div>
            <div className="grid gap-2">
              <Label htmlFor="r-notes">Notas</Label>
              <Input
                id="r-notes"
                value={form.notes}
                onChange={(e) => setForm({ ...form, notes: e.target.value })}
              />
            </div>
            <DialogFooter>
              <Button
                type="submit"
                className="font-bold"
                disabled={save.isPending || (!editing && !form.campus_id)}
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
