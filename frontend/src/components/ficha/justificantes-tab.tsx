// Ficha del alumno · pestaña «Asistencia»: justificantes de faltas.
import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Plus } from "lucide-react";
import { api, apiUpload, ApiError } from "@/api/client";
import { queryKeys } from "@/api/query-keys";
import type { Justification, Student } from "@/api/types";
import { formatDate, JUSTIFICATION_STATUS_LABELS, todayISO } from "@/lib/format";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Skeleton } from "@/components/ui/skeleton";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Allowed, EDIT } from "@/components/allowed";

// --- Justificantes ------------------------------------------------------------------

export function JustificantesTab({ student }: { student: Student }) {
  const queryClient = useQueryClient();
  const { data: justifications, isLoading } = useQuery({
    queryKey: queryKeys.justifications(`student:${student.id}`),
    queryFn: () =>
      api<Justification[]>(`/attendance/justifications?student_id=${student.id}`),
  });

  const [open, setOpen] = useState(false);
  const [form, setForm] = useState({
    reason: "",
    date_from: todayISO(),
    date_to: todayISO(),
  });

  const create = useMutation({
    mutationFn: () =>
      api<Justification>(`/attendance/justifications`, {
        method: "POST",
        body: JSON.stringify({ ...form, student_id: student.id }),
      }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["justifications"] });
      toast.success("Justificante registrado");
      setOpen(false);
    },
    onError: (e) =>
      toast.error(e instanceof ApiError ? e.message : "Error al registrar"),
  });

  const uploadEvidence = useMutation({
    mutationFn: ({ id, file }: { id: string; file: File }) => {
      const fd = new FormData();
      fd.append("file", file);
      return apiUpload(`/attendance/justifications/${id}/evidence`, fd);
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["justifications"] });
      toast.success("Evidencia adjuntada");
    },
    onError: (e) =>
      toast.error(e instanceof ApiError ? e.message : "Error al subir"),
  });

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <h2 className="text-xl font-bold">Justificantes de inasistencia</h2>
        <Allowed any={EDIT.justificantes}>
          <Button
            variant="outline"
            onClick={() => {
              setForm({ reason: "", date_from: todayISO(), date_to: todayISO() });
              setOpen(true);
            }}
          >
            <Plus className="size-4" /> Nuevo justificante
          </Button>
        </Allowed>
      </div>

      <div className="rounded-md border bg-card">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Motivo</TableHead>
              <TableHead>Fechas</TableHead>
              <TableHead>Evidencia</TableHead>
              <TableHead>Estatus</TableHead>
              <TableHead>Notas de revisión</TableHead>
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
            {justifications?.map((j) => (
              <TableRow key={j.id}>
                <TableCell className="max-w-64 truncate font-semibold">
                  {j.reason}
                </TableCell>
                <TableCell className="whitespace-nowrap">
                  {formatDate(j.date_from)} – {formatDate(j.date_to)}
                </TableCell>
                <TableCell>
                  {j.evidence_filename ? (
                    <span className="text-sm text-muted-foreground">
                      {j.evidence_filename}
                    </span>
                  ) : (
                    <label className="cursor-pointer text-sm font-semibold text-primary hover:underline">
                      Adjuntar
                      <input
                        type="file"
                        className="hidden"
                        onChange={(e) => {
                          const file = e.target.files?.[0];
                          if (file)
                            uploadEvidence.mutate({ id: j.id, file });
                        }}
                      />
                    </label>
                  )}
                </TableCell>
                <TableCell>
                  <Badge
                    variant={
                      j.status === "aprobado"
                        ? "default"
                        : j.status === "rechazado"
                          ? "destructive"
                          : "outline"
                    }
                  >
                    {JUSTIFICATION_STATUS_LABELS[j.status]}
                  </Badge>
                </TableCell>
                <TableCell className="max-w-52 truncate text-muted-foreground">
                  {j.review_notes || "—"}
                </TableCell>
              </TableRow>
            ))}
            {justifications && justifications.length === 0 && (
              <TableRow>
                <TableCell
                  colSpan={5}
                  className="py-8 text-center text-muted-foreground"
                >
                  Sin justificantes registrados
                </TableCell>
              </TableRow>
            )}
          </TableBody>
        </Table>
      </div>

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Nuevo justificante</DialogTitle>
          </DialogHeader>
          <form
            className="grid gap-4"
            onSubmit={(e) => {
              e.preventDefault();
              create.mutate();
            }}
          >
            <div className="grid gap-2">
              <Label htmlFor="j-reason">Motivo</Label>
              <Textarea
                id="j-reason"
                required
                value={form.reason}
                onChange={(e) => setForm({ ...form, reason: e.target.value })}
              />
            </div>
            <div className="grid grid-cols-2 gap-4">
              <div className="grid gap-2">
                <Label htmlFor="j-from">Desde</Label>
                <Input
                  id="j-from"
                  type="date"
                  required
                  value={form.date_from}
                  onChange={(e) =>
                    setForm({ ...form, date_from: e.target.value })
                  }
                />
              </div>
              <div className="grid gap-2">
                <Label htmlFor="j-to">Hasta</Label>
                <Input
                  id="j-to"
                  type="date"
                  required
                  min={form.date_from}
                  value={form.date_to}
                  onChange={(e) => setForm({ ...form, date_to: e.target.value })}
                />
              </div>
            </div>
            <DialogFooter>
              <Button
                type="submit"
                className="font-bold"
                disabled={create.isPending}
              >
                {create.isPending ? "Guardando…" : "Guardar"}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}
