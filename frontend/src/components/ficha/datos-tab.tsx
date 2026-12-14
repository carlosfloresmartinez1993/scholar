// Ficha del alumno · pestaña «Datos»: datos personales y acceso a la plataforma.
import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Pencil } from "lucide-react";
import { api, ApiError } from "@/api/client";
import { queryKeys } from "@/api/query-keys";
import type { Campus, PortalAccessStatus, Student, StudentStatus, Term } from "@/api/types";
import { StudentHistorySection } from "@/components/student-history";
import { RelativesCard, ThisTermCard } from "@/components/student-ficha";
import { ADMISSION_TYPE_LABELS, formatDateTime, STUDENT_STATUS_LABELS } from "@/lib/format";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Skeleton } from "@/components/ui/skeleton";
import { Card, CardContent } from "@/components/ui/card";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Allowed, EDIT } from "@/components/allowed";

function DetailRow({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex gap-2 text-sm">
      <span className="w-40 shrink-0 font-semibold text-muted-foreground">
        {label}
      </span>
      <span>{value}</span>
    </div>
  );
}

// --- Datos -----------------------------------------------------------------

export function DatosTab({ student }: { student: Student }) {
  const queryClient = useQueryClient();
  const { data: campuses } = useQuery({
    queryKey: queryKeys.campuses,
    queryFn: () => api<Campus[]>("/catalog/campuses"),
  });
  const { data: terms } = useQuery({
    queryKey: ["terms"],
    queryFn: () => api<Term[]>("/catalog/terms"),
  });
  const sortedTerms = [...(terms ?? [])].sort((a, b) => b.start_date.localeCompare(a.start_date));
  const [open, setOpen] = useState(false);
  const [form, setForm] = useState({
    full_name: student.full_name,
    email: student.email,
    phone: student.phone,
    control_number: student.control_number ?? "",
    status: student.status as StudentStatus,
    campus_id: student.campus_id,
    generation_term_id: student.generation_term_id ?? "",
  });

  const save = useMutation({
    mutationFn: () =>
      api<Student>(`/students/${student.id}`, {
        method: "PATCH",
        // the generación is only sent once chosen (empty means «not saved yet»)
        body: JSON.stringify({
          ...form,
          generation_term_id: form.generation_term_id || undefined,
        }),
      }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: queryKeys.student(student.id) });
      queryClient.invalidateQueries({ queryKey: ["students"] });
      toast.success("Alumno actualizado");
      setOpen(false);
    },
    onError: (e) =>
      toast.error(e instanceof ApiError ? e.message : "Error al guardar"),
  });

  const campusName =
    campuses?.find((c) => c.id === student.campus_id)?.name ?? "—";

  return (
    <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,1fr)_360px]">
    <div className="min-w-0 space-y-6">
      <ThisTermCard studentId={student.id} />
      <StudentHistorySection studentId={student.id} />
    </div>
    <div className="space-y-6">
    <Card className="gap-0 rounded-2xl py-0">
      <CardContent className="space-y-3 p-6">
        <div className="flex items-center justify-between">
          <h2 className="text-lg font-extrabold">Datos personales</h2>
          <Allowed any={EDIT.alumnos}>
            <Button
              variant="outline"
              size="sm"
              onClick={() => {
                setForm({
                  full_name: student.full_name,
                  email: student.email,
                  phone: student.phone,
                  control_number: student.control_number ?? "",
                  status: student.status,
                  campus_id: student.campus_id,
                  generation_term_id: student.generation_term_id ?? "",
                });
                setOpen(true);
              }}
            >
              <Pencil className="size-4" /> Editar
            </Button>
          </Allowed>
        </div>
        <DetailRow label="CURP" value={student.curp} />
        <DetailRow label="Matrícula" value={student.enrollment_number} />
        <DetailRow label="Número de control" value={student.control_number || "Sin capturar"} />
        <DetailRow label="Email" value={student.email || "—"} />
        <DetailRow label="Teléfono" value={student.phone || "—"} />
        <DetailRow label="Plantel" value={campusName} />
        <DetailRow
          label="Tipo de ingreso"
          value={ADMISSION_TYPE_LABELS[student.admission_type]}
        />
        <DetailRow
          label="Generación"
          value={
            terms?.find((t) => t.id === student.generation_term_id)?.name ??
            (student.generation_term_id ? "…" : "Sin registrar")
          }
        />
        <DetailRow
          label="Registrado"
          value={formatDateTime(student.created_at)}
        />

        <Dialog open={open} onOpenChange={setOpen}>
          <DialogContent>
            <DialogHeader>
              <DialogTitle>Editar alumno</DialogTitle>
            </DialogHeader>
            <form
              className="grid gap-4"
              onSubmit={(e) => {
                e.preventDefault();
                save.mutate();
              }}
            >
              <div className="grid gap-2">
                <Label htmlFor="d-name">Nombre completo</Label>
                <Input
                  id="d-name"
                  required
                  value={form.full_name}
                  onChange={(e) =>
                    setForm({ ...form, full_name: e.target.value })
                  }
                />
              </div>
              <div className="grid gap-2">
                <Label htmlFor="d-control">Número de control</Label>
                <Input
                  id="d-control"
                  maxLength={32}
                  value={form.control_number}
                  placeholder="Opcional — distinto de la matrícula"
                  onChange={(e) => setForm({ ...form, control_number: e.target.value })}
                />
              </div>
              <div className="grid grid-cols-2 gap-4">
                <div className="grid gap-2">
                  <Label htmlFor="d-email">Email</Label>
                  <Input
                    id="d-email"
                    type="email"
                    value={form.email}
                    onChange={(e) =>
                      setForm({ ...form, email: e.target.value })
                    }
                  />
                </div>
                <div className="grid gap-2">
                  <Label htmlFor="d-phone">Teléfono</Label>
                  <Input
                    id="d-phone"
                    value={form.phone}
                    onChange={(e) =>
                      setForm({ ...form, phone: e.target.value })
                    }
                  />
                </div>
              </div>
              <div className="grid gap-2">
                <Label>Generación (ciclo en que entró)</Label>
                <Select
                  value={form.generation_term_id}
                  onValueChange={(v) => setForm({ ...form, generation_term_id: v })}
                >
                  <SelectTrigger className="w-full">
                    <SelectValue placeholder="Sin registrar" />
                  </SelectTrigger>
                  <SelectContent>
                    {sortedTerms.map((t) => (
                      <SelectItem key={t.id} value={t.id}>
                        {t.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="grid gap-2">
                <Label>Plantel</Label>
                <Select
                  value={form.campus_id}
                  onValueChange={(v) => setForm({ ...form, campus_id: v })}
                >
                  <SelectTrigger className="w-full">
                    <SelectValue />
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
              {student.status === "baja_temporal" || student.status === "baja_definitiva" ? (
                <p className="text-sm text-muted-foreground">
                  Estatus: <b>{STUDENT_STATUS_LABELS[student.status]}</b>. Para reactivarlo usa
                  «Reingresar» en la parte de arriba.
                </p>
              ) : (
              <div className="grid gap-2">
                <Label>Estatus</Label>
                <Select
                  value={form.status}
                  onValueChange={(v) =>
                    setForm({ ...form, status: v as StudentStatus })
                  }
                >
                  <SelectTrigger className="w-full">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {(["activo", "egresado"] as StudentStatus[]).map((s) => (
                      <SelectItem key={s} value={s}>
                        {STUDENT_STATUS_LABELS[s]}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                <p className="text-xs text-muted-foreground">
                  Para dar de baja usa «Dar de baja» en la parte de arriba.
                </p>
              </div>
              )}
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
      </CardContent>
    </Card>
    <RelativesCard studentId={student.id} />
    <PortalAccessCard student={student} />
    </div>
    </div>
  );
}

// --- Acceso a la plataforma (portal del alumno) --------------------------------

function PortalAccessCard({ student }: { student: Student }) {
  const queryClient = useQueryClient();
  const { data: status, isLoading, error, refetch } = useQuery({
    queryKey: ["portal-access", student.id],
    queryFn: () =>
      api<PortalAccessStatus>(`/students/${student.id}/portal-access`),
  });

  const invalidate = () =>
    queryClient.invalidateQueries({ queryKey: ["portal-access", student.id] });

  const enable = useMutation({
    mutationFn: () =>
      api(`/students/${student.id}/portal-access`, { method: "POST" }),
    onSuccess: () => {
      invalidate();
      toast.success(
        "Acceso habilitado — la contraseña se envió al correo del alumno",
      );
    },
    onError: (e) =>
      toast.error(e instanceof ApiError ? e.message : "Error al habilitar"),
  });
  const disable = useMutation({
    mutationFn: () =>
      api(`/students/${student.id}/portal-access`, { method: "DELETE" }),
    onSuccess: () => {
      invalidate();
      toast.success("Acceso desactivado");
    },
    onError: (e) =>
      toast.error(e instanceof ApiError ? e.message : "Error al desactivar"),
  });

  const active = !!status?.active;
  return (
    <Card className="gap-0 rounded-2xl py-0">
      <CardContent className="space-y-3 p-6">
        <div className="flex items-center justify-between">
          <h2 className="text-lg font-extrabold">Portal del alumno</h2>
          <span
            className={
              active
                ? "inline-flex items-center rounded-sm border border-emerald-200 bg-emerald-50 px-2 py-0.5 text-xs font-semibold text-emerald-700 dark:border-emerald-900 dark:bg-emerald-950 dark:text-emerald-400"
                : "inline-flex items-center rounded-sm border bg-muted px-2 py-0.5 text-xs font-semibold text-muted-foreground"
            }
          >
            {active ? "Activo" : "Sin acceso"}
          </span>
        </div>
        {isLoading ? (
          <Skeleton className="h-16 w-full" />
        ) : error ? (
          <div className="flex items-center justify-between gap-3">
            <p className="text-sm text-destructive">
              No se pudo consultar el estado del acceso.
            </p>
            <Button variant="outline" size="sm" onClick={() => refetch()}>
              Reintentar
            </Button>
          </div>
        ) : (
          <>
            <p className="text-sm text-muted-foreground">
              {active
                ? `El alumno inicia sesión con ${status?.email ?? "su correo"} y consulta su kárdex, calificaciones, estado de cuenta y horario.`
                : student.email
                  ? "Al habilitarlo se creará su cuenta y recibirá una contraseña generada en su correo."
                  : "El alumno no tiene email registrado; captúralo antes de habilitar el acceso."}
            </p>
            <div>
              {active ? (
                <Allowed any={EDIT.alumnos}>
                  <Button
                    variant="outline"
                    size="sm"
                    disabled={disable.isPending}
                    onClick={() => disable.mutate()}
                  >
                    {disable.isPending ? "Desactivando…" : "Desactivar"}
                  </Button>
                </Allowed>
              ) : (
                <Allowed any={EDIT.alumnos}>
                  <Button
                    size="sm"
                    className="font-bold"
                    disabled={enable.isPending || !student.email}
                    onClick={() => enable.mutate()}
                  >
                    {enable.isPending ? "Habilitando…" : "Habilitar"}
                  </Button>
                </Allowed>
              )}
            </div>
          </>
        )}
      </CardContent>
    </Card>
  );
}
