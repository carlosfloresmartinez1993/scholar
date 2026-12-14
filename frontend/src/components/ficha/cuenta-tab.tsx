// Ficha del alumno · pestaña «Pagos»: estado de cuenta, cargos, planes de pago y becas.
import { useEffect, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { BadgeDollarSign, Plus, TriangleAlertIcon } from "lucide-react";
import { api, ApiError } from "@/api/client";
import { queryKeys } from "@/api/query-keys";
import type {
  AccountStatement,
  Charge,
  ChargeConcept,
  Institution,
  Payment,
  Scholarship,
  Student,
  UserPublic,
} from "@/api/types";
import { paymentToReceiptData, printReceipt } from "@/lib/receipt";
import { type FichaAction } from "@/components/student-ficha";
import {
  CHARGE_STATUS_LABELS,
  formatDate,
  formatDateTime,
  formatMoney,
  PAYMENT_METHOD_LABELS,
  SCHOLARSHIP_STATUS_LABELS,
  todayISO,
} from "@/lib/format";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Skeleton } from "@/components/ui/skeleton";
import { EmptyState } from "@/components/empty-state";
import { PaymentDialog } from "@/components/payment-dialog";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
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

const NONE = "__none__";

// --- Estado de cuenta -------------------------------------------------------------

export function CuentaTab({
  student,
  action,
  onActionDone,
}: {
  student: Student;
  action: FichaAction | null;
  onActionDone: () => void;
}) {
  const queryClient = useQueryClient();
  const { data: statement, isLoading, error } = useQuery({
    queryKey: queryKeys.statement(student.id),
    queryFn: () =>
      api<AccountStatement>(`/treasury/students/${student.id}/statement`),
  });
  const { data: scholarships } = useQuery({
    queryKey: queryKeys.scholarships(student.id),
    queryFn: () =>
      api<Scholarship[]>(`/treasury/scholarships?student_id=${student.id}`),
  });
  const { data: concepts } = useQuery({
    queryKey: queryKeys.concepts,
    queryFn: () => api<ChargeConcept[]>("/treasury/concepts"),
  });
  const { data: institution } = useQuery({
    queryKey: queryKeys.institution,
    queryFn: () => api<Institution>("/catalog/institution"),
  });
  const { data: me } = useQuery({
    queryKey: queryKeys.me,
    queryFn: () => api<UserPublic>("/auth/me"),
  });
  const reprint = (payment: Payment) => {
    if (!institution || !me) return; // button is disabled until both resolve
    printReceipt(
      paymentToReceiptData(payment, {
        institution,
        student,
        charges: statement?.charges ?? [],
        cajero: me.full_name,
      }),
    );
  };

  const [paymentOpen, setPaymentOpen] = useState(false);
  const [chargeOpen, setChargeOpen] = useState(false);
  const [planOpen, setPlanOpen] = useState(false);
  const [becaOpen, setBecaOpen] = useState(false);
  useEffect(() => {
    if (action === "pago") setPaymentOpen(true);
    else if (action === "cargo") setChargeOpen(true);
    else if (action === "plan_pagos") setPlanOpen(true);
    else if (action === "beca") setBecaOpen(true);
    else return;
    onActionDone();
  }, [action, onActionDone]);
  const [cancellingPayment, setCancellingPayment] = useState<string | null>(
    null,
  );
  const [cancelReason, setCancelReason] = useState("");

  function invalidate() {
    queryClient.invalidateQueries({ queryKey: queryKeys.statement(student.id) });
    queryClient.invalidateQueries({
      queryKey: queryKeys.scholarships(student.id),
    });
  }

  const cancelCharge = useMutation({
    mutationFn: (chargeId: string) =>
      api(`/treasury/charges/${chargeId}/cancel`, { method: "POST" }),
    onSuccess: () => {
      invalidate();
      toast.success("Cargo cancelado");
    },
    onError: (e) =>
      toast.error(e instanceof ApiError ? e.message : "Error al cancelar"),
  });

  const cancelPayment = useMutation({
    mutationFn: ({ id, reason }: { id: string; reason: string }) =>
      api(
        `/treasury/payments/${id}/cancel?reason=${encodeURIComponent(reason)}`,
        { method: "POST" },
      ),
    onSuccess: () => {
      invalidate();
      toast.success("Pago cancelado");
      setCancellingPayment(null);
      setCancelReason("");
    },
    onError: (e) =>
      toast.error(e instanceof ApiError ? e.message : "Error al cancelar"),
  });

  if (error) {
    return (
      <EmptyState
        icon={TriangleAlertIcon}
        title="No se pudo cargar el estado de cuenta"
        description={
          error instanceof ApiError ? error.message : "Intenta de nuevo más tarde."
        }
      />
    );
  }
  if (isLoading || !statement) {
    return <Skeleton className="h-64 w-full rounded-md" />;
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center gap-3">
        <SummaryChip label="Cargado" value={formatMoney(statement.total_charged)} />
        <SummaryChip label="Pagado" value={formatMoney(statement.total_paid)} />
        <SummaryChip
          label="Saldo"
          value={formatMoney(statement.balance)}
          tone={statement.balance > 0 ? "warn" : "ok"}
        />
        <SummaryChip
          label="Vencido"
          value={formatMoney(statement.overdue_balance)}
          tone={statement.overdue_balance > 0 ? "bad" : "ok"}
        />
        {statement.next_due_date && (
          <SummaryChip
            label="Próximo vencimiento"
            value={formatDate(statement.next_due_date)}
          />
        )}
        <div className="ml-auto flex flex-wrap gap-2">
          <Allowed any={EDIT.tesoreria}>
            <Button variant="outline" onClick={() => setChargeOpen(true)}>
              <Plus className="size-4" /> Nuevo cargo
            </Button>
          </Allowed>
          <Allowed any={EDIT.tesoreria}>
            <Button variant="outline" onClick={() => setPlanOpen(true)}>
              <BadgeDollarSign className="size-4" /> Plan de pagos
            </Button>
          </Allowed>
          <Allowed any={EDIT.tesoreria}>
            <Button className="font-bold" onClick={() => setPaymentOpen(true)}>
              <Plus className="size-4" /> Registrar pago
            </Button>
          </Allowed>
        </div>
      </div>

      <section className="space-y-3">
        <h2 className="text-xl font-bold">Cargos</h2>
        <div className="rounded-md border bg-card">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Descripción</TableHead>
                <TableHead>Vence</TableHead>
                <TableHead>Importe</TableHead>
                <TableHead>Beca</TableHead>
                <TableHead>Pagado</TableHead>
                <TableHead>Saldo</TableHead>
                <TableHead>Estatus</TableHead>
                <TableHead className="w-24" />
              </TableRow>
            </TableHeader>
            <TableBody>
              {statement.charges.map((c) => (
                <TableRow key={c.id}>
                  <TableCell className="font-semibold">
                    {c.description}
                    {c.is_late_fee && (
                      <Badge variant="outline" className="ml-2">
                        Recargo
                      </Badge>
                    )}
                  </TableCell>
                  <TableCell>{formatDate(c.due_date)}</TableCell>
                  <TableCell data-numeric>{formatMoney(c.amount)}</TableCell>
                  <TableCell data-numeric>
                    {c.scholarship_discount > 0
                      ? `-${formatMoney(c.scholarship_discount)}`
                      : "—"}
                  </TableCell>
                  <TableCell data-numeric>
                    {formatMoney(c.paid_amount)}
                  </TableCell>
                  <TableCell data-numeric className="font-semibold">
                    {formatMoney(c.balance)}
                  </TableCell>
                  <TableCell>
                    <Badge variant={chargeStatusVariant(c)}>
                      {CHARGE_STATUS_LABELS[c.status]}
                    </Badge>
                  </TableCell>
                  <TableCell>
                    {c.status !== "cancelado" && c.status !== "pagado" && (
                      <Allowed any={EDIT.cancelarPagos}>
                        <Button
                          variant="ghost"
                          size="sm"
                          className="text-destructive"
                          disabled={cancelCharge.isPending}
                          onClick={() => cancelCharge.mutate(c.id)}
                        >
                          Cancelar
                        </Button>
                      </Allowed>
                    )}
                  </TableCell>
                </TableRow>
              ))}
              {statement.charges.length === 0 && (
                <TableRow>
                  <TableCell
                    colSpan={8}
                    className="py-8 text-center text-muted-foreground"
                  >
                    Sin cargos registrados
                  </TableCell>
                </TableRow>
              )}
            </TableBody>
          </Table>
        </div>
      </section>

      <section className="space-y-3">
        <h2 className="text-xl font-bold">Pagos</h2>
        <div className="rounded-md border bg-card">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Folio</TableHead>
                <TableHead>Fecha</TableHead>
                <TableHead>Método</TableHead>
                <TableHead>Referencia</TableHead>
                <TableHead>Importe</TableHead>
                <TableHead>Estado</TableHead>
                <TableHead className="w-24" />
              </TableRow>
            </TableHeader>
            <TableBody>
              {statement.payments.map((p) => (
                <TableRow key={p.id}>
                  <TableCell className="font-semibold" data-numeric>
                    {p.receipt_folio}
                  </TableCell>
                  <TableCell className="text-muted-foreground">
                    {formatDateTime(p.received_at)}
                  </TableCell>
                  <TableCell>{PAYMENT_METHOD_LABELS[p.method]}</TableCell>
                  <TableCell data-numeric className="text-muted-foreground">
                    {p.bank_reference || "—"}
                  </TableCell>
                  <TableCell data-numeric className="font-semibold">
                    {formatMoney(p.amount)}
                  </TableCell>
                  <TableCell>
                    <Badge variant={p.cancelled ? "destructive" : "outline"}>
                      {p.cancelled ? "Cancelado" : "Vigente"}
                    </Badge>
                  </TableCell>
                  <TableCell>
                    {!p.cancelled && (
                      <div className="flex gap-1">
                        <Button
                          variant="ghost"
                          size="sm"
                          disabled={!institution || !me}
                          onClick={() => reprint(p)}
                        >
                          Recibo
                        </Button>
                        <Allowed any={EDIT.cancelarPagos}>
                          <Button
                            variant="ghost"
                            size="sm"
                            className="text-destructive"
                            onClick={() => setCancellingPayment(p.id)}
                          >
                            Cancelar
                          </Button>
                        </Allowed>
                      </div>
                    )}
                  </TableCell>
                </TableRow>
              ))}
              {statement.payments.length === 0 && (
                <TableRow>
                  <TableCell
                    colSpan={7}
                    className="py-8 text-center text-muted-foreground"
                  >
                    Sin pagos registrados
                  </TableCell>
                </TableRow>
              )}
            </TableBody>
          </Table>
        </div>
      </section>

      <section className="space-y-3">
        <div className="flex items-center justify-between">
          <h2 className="text-xl font-bold">Becas</h2>
          <Allowed any={EDIT.tesoreria}>
            <Button variant="outline" onClick={() => setBecaOpen(true)}>
              <Plus className="size-4" /> Nueva beca
            </Button>
          </Allowed>
        </div>
        <div className="rounded-md border bg-card">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Nombre</TableHead>
                <TableHead>Descuento</TableHead>
                <TableHead>Vigencia</TableHead>
                <TableHead>Estatus</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {scholarships?.map((s) => (
                <TableRow key={s.id}>
                  <TableCell className="font-semibold">{s.name}</TableCell>
                  <TableCell data-numeric>
                    {s.pct != null
                      ? `${s.pct}%`
                      : s.fixed_amount != null
                        ? formatMoney(s.fixed_amount)
                        : "—"}
                  </TableCell>
                  <TableCell>
                    {formatDate(s.valid_from)} –{" "}
                    {s.valid_to ? formatDate(s.valid_to) : "indefinida"}
                  </TableCell>
                  <TableCell>
                    <Badge
                      variant={
                        s.status === "activa"
                          ? "default"
                          : s.status === "suspendida" || s.status === "cancelada"
                            ? "destructive"
                            : "outline"
                      }
                    >
                      {SCHOLARSHIP_STATUS_LABELS[s.status]}
                    </Badge>
                  </TableCell>
                </TableRow>
              ))}
              {scholarships && scholarships.length === 0 && (
                <TableRow>
                  <TableCell
                    colSpan={4}
                    className="py-8 text-center text-muted-foreground"
                  >
                    Sin becas asignadas
                  </TableCell>
                </TableRow>
              )}
            </TableBody>
          </Table>
        </div>
      </section>

      <PaymentDialog
        open={paymentOpen}
        onOpenChange={setPaymentOpen}
        student={student}
        charges={statement.charges}
        onPaid={(payment) => {
          invalidate();
          if (institution && me) {
            printReceipt(
              paymentToReceiptData(payment, {
                institution,
                student,
                charges: statement.charges,
                cajero: me.full_name,
              }),
            );
          } else {
            toast.warning("Pago guardado; el recibo no está disponible aún");
          }
        }}
      />
      <ChargeDialog
        open={chargeOpen}
        onOpenChange={setChargeOpen}
        student={student}
        concepts={concepts ?? []}
        onDone={invalidate}
      />
      <PaymentPlanDialog
        open={planOpen}
        onOpenChange={setPlanOpen}
        student={student}
        concepts={concepts ?? []}
        onDone={invalidate}
      />
      <ScholarshipDialog
        open={becaOpen}
        onOpenChange={setBecaOpen}
        student={student}
        onDone={invalidate}
      />

      <Dialog
        open={!!cancellingPayment}
        onOpenChange={(v) => {
          if (!v) setCancellingPayment(null);
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Cancelar pago</DialogTitle>
          </DialogHeader>
          <form
            className="grid gap-4"
            onSubmit={(e) => {
              e.preventDefault();
              if (cancellingPayment)
                cancelPayment.mutate({
                  id: cancellingPayment,
                  reason: cancelReason,
                });
            }}
          >
            <div className="grid gap-2">
              <Label htmlFor="cp-reason">Motivo de cancelación</Label>
              <Textarea
                id="cp-reason"
                required
                value={cancelReason}
                onChange={(e) => setCancelReason(e.target.value)}
              />
            </div>
            <DialogFooter>
              <Button
                type="submit"
                variant="destructive"
                className="font-bold"
                disabled={cancelPayment.isPending}
              >
                {cancelPayment.isPending ? "Cancelando…" : "Cancelar pago"}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}

function chargeStatusVariant(
  c: Charge,
): "default" | "secondary" | "destructive" | "outline" {
  if (c.status === "pagado") return "default";
  if (c.status === "cancelado") return "outline";
  if (c.status === "parcial") return "secondary";
  return "destructive";
}

function SummaryChip({
  label,
  value,
  tone = "neutral",
}: {
  label: string;
  value: string;
  tone?: "neutral" | "ok" | "warn" | "bad";
}) {
  const toneClass =
    tone === "bad"
      ? "border-destructive/40 text-destructive"
      : tone === "warn"
        ? "border-amber-400/60 text-amber-700 dark:text-amber-400"
        : tone === "ok"
          ? "border-green-500/40 text-green-700 dark:text-green-400"
          : "";
  return (
    <div className={`rounded-md border bg-card px-4 py-2 ${toneClass}`}>
      <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
        {label}
      </p>
      <p className="font-bold" data-numeric>
        {value}
      </p>
    </div>
  );
}

function ChargeDialog({
  open,
  onOpenChange,
  student,
  concepts,
  onDone,
}: {
  open: boolean;
  onOpenChange: (v: boolean) => void;
  student: Student;
  concepts: ChargeConcept[];
  onDone: () => void;
}) {
  const [form, setForm] = useState({
    concept_id: NONE,
    description: "",
    amount: "",
    due_date: todayISO(),
  });

  const save = useMutation({
    mutationFn: () =>
      api(`/treasury/charges`, {
        method: "POST",
        body: JSON.stringify({
          student_id: student.id,
          concept_id: form.concept_id === NONE ? null : form.concept_id,
          description: form.description,
          amount: Number(form.amount),
          due_date: form.due_date,
        }),
      }),
    onSuccess: () => {
      onDone();
      toast.success("Cargo creado");
      onOpenChange(false);
    },
    onError: (e) =>
      toast.error(e instanceof ApiError ? e.message : "Error al crear cargo"),
  });

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Nuevo cargo</DialogTitle>
        </DialogHeader>
        <form
          className="grid gap-4"
          onSubmit={(e) => {
            e.preventDefault();
            save.mutate();
          }}
        >
          <div className="grid gap-2">
            <Label>Concepto (opcional)</Label>
            <Select
              value={form.concept_id}
              onValueChange={(v) => {
                const concept = concepts.find((c) => c.id === v);
                setForm({
                  ...form,
                  concept_id: v,
                  description: concept?.name ?? form.description,
                  amount: concept ? String(concept.amount) : form.amount,
                });
              }}
            >
              <SelectTrigger className="w-full">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value={NONE}>Sin concepto</SelectItem>
                {concepts
                  .filter((c) => c.is_active)
                  .map((c) => (
                    <SelectItem key={c.id} value={c.id}>
                      {c.name} · {formatMoney(c.amount)}
                    </SelectItem>
                  ))}
              </SelectContent>
            </Select>
          </div>
          <div className="grid gap-2">
            <Label htmlFor="ch-desc">Descripción</Label>
            <Input
              id="ch-desc"
              required
              value={form.description}
              onChange={(e) =>
                setForm({ ...form, description: e.target.value })
              }
            />
          </div>
          <div className="grid grid-cols-2 gap-4">
            <div className="grid gap-2">
              <Label htmlFor="ch-amount">Importe</Label>
              <Input
                id="ch-amount"
                type="number"
                min="0"
                step="0.01"
                required
                value={form.amount}
                onChange={(e) => setForm({ ...form, amount: e.target.value })}
              />
            </div>
            <div className="grid gap-2">
              <Label htmlFor="ch-due">Fecha de vencimiento</Label>
              <Input
                id="ch-due"
                type="date"
                required
                value={form.due_date}
                onChange={(e) => setForm({ ...form, due_date: e.target.value })}
              />
            </div>
          </div>
          <DialogFooter>
            <Button type="submit" className="font-bold" disabled={save.isPending}>
              {save.isPending ? "Guardando…" : "Guardar"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function PaymentPlanDialog({
  open,
  onOpenChange,
  student,
  concepts,
  onDone,
}: {
  open: boolean;
  onOpenChange: (v: boolean) => void;
  student: Student;
  concepts: ChargeConcept[];
  onDone: () => void;
}) {
  const [form, setForm] = useState({
    concept_id: "",
    installments: 4,
    first_due_date: todayISO(),
    day_interval: "",
  });

  const save = useMutation({
    mutationFn: () =>
      api(`/treasury/payment-plans`, {
        method: "POST",
        body: JSON.stringify({
          student_id: student.id,
          concept_id: form.concept_id,
          installments: form.installments,
          first_due_date: form.first_due_date,
          day_interval: form.day_interval ? Number(form.day_interval) : null,
        }),
      }),
    onSuccess: () => {
      onDone();
      toast.success("Plan de pagos generado");
      onOpenChange(false);
    },
    onError: (e) =>
      toast.error(e instanceof ApiError ? e.message : "Error al generar"),
  });

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Generar plan de pagos</DialogTitle>
          <DialogDescription>
            Genera N mensualidades del concepto seleccionado para el alumno.
          </DialogDescription>
        </DialogHeader>
        <form
          className="grid gap-4"
          onSubmit={(e) => {
            e.preventDefault();
            save.mutate();
          }}
        >
          <div className="grid gap-2">
            <Label>Concepto</Label>
            <Select
              value={form.concept_id}
              onValueChange={(v) => setForm({ ...form, concept_id: v })}
            >
              <SelectTrigger className="w-full">
                <SelectValue placeholder="Seleccione un concepto" />
              </SelectTrigger>
              <SelectContent>
                {concepts
                  .filter((c) => c.is_active)
                  .map((c) => (
                    <SelectItem key={c.id} value={c.id}>
                      {c.name} · {formatMoney(c.amount)}
                    </SelectItem>
                  ))}
              </SelectContent>
            </Select>
          </div>
          <div className="grid grid-cols-3 gap-4">
            <div className="grid gap-2">
              <Label htmlFor="pp-n">Parcialidades</Label>
              <Input
                id="pp-n"
                type="number"
                min={1}
                max={48}
                required
                value={form.installments}
                onChange={(e) =>
                  setForm({ ...form, installments: Number(e.target.value) })
                }
              />
            </div>
            <div className="grid gap-2">
              <Label htmlFor="pp-first">Primer vencimiento</Label>
              <Input
                id="pp-first"
                type="date"
                required
                value={form.first_due_date}
                onChange={(e) =>
                  setForm({ ...form, first_due_date: e.target.value })
                }
              />
            </div>
            <div className="grid gap-2">
              <Label htmlFor="pp-interval">Intervalo (días)</Label>
              <Input
                id="pp-interval"
                type="number"
                min={1}
                placeholder="Mensual"
                value={form.day_interval}
                onChange={(e) =>
                  setForm({ ...form, day_interval: e.target.value })
                }
              />
            </div>
          </div>
          <DialogFooter>
            <Button
              type="submit"
              className="font-bold"
              disabled={save.isPending || !form.concept_id}
            >
              {save.isPending ? "Generando…" : "Generar"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function ScholarshipDialog({
  open,
  onOpenChange,
  student,
  onDone,
}: {
  open: boolean;
  onOpenChange: (v: boolean) => void;
  student: Student;
  onDone: () => void;
}) {
  const [form, setForm] = useState({
    name: "",
    pct: "",
    valid_from: todayISO(),
    tolerance_days: "0",
  });

  const save = useMutation({
    mutationFn: () =>
      api(`/treasury/scholarships`, {
        method: "POST",
        body: JSON.stringify({
          student_id: student.id,
          name: form.name,
          pct: Number(form.pct),
          valid_from: form.valid_from,
          tolerance_days: Number(form.tolerance_days) || 0,
        }),
      }),
    onSuccess: () => {
      onDone();
      toast.success("Beca solicitada — requiere autorización de un administrador");
      onOpenChange(false);
    },
    onError: (e) =>
      toast.error(e instanceof ApiError ? e.message : "Error al registrar"),
  });

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Solicitar beca</DialogTitle>
          <DialogDescription>
            La beca aplica a colegiatura desde la fecha indicada, sin fecha final.
            Queda como{" "}
            <b>solicitada</b> y no aplica descuentos hasta que un administrador la
            autorice.
          </DialogDescription>
        </DialogHeader>
        <form
          className="grid gap-4"
          onSubmit={(e) => {
            e.preventDefault();
            save.mutate();
          }}
        >
          <div className="grid gap-2">
            <Label htmlFor="b-name">Nombre</Label>
            <Input
              id="b-name"
              required
              value={form.name}
              onChange={(e) => setForm({ ...form, name: e.target.value })}
              placeholder="Beca académica 2026"
            />
          </div>
          <div className="grid grid-cols-2 gap-4">
            <div className="grid gap-2">
              <Label htmlFor="b-pct">Porcentaje (%)</Label>
              <Input
                id="b-pct"
                type="number"
                required
                min={0}
                max={100}
                step="0.1"
                value={form.pct}
                onChange={(e) => setForm({ ...form, pct: e.target.value })}
              />
              <p className="text-xs text-muted-foreground">
                Aplica a colegiatura desde la fecha indicada, sin fecha final.
              </p>
            </div>
            <div className="grid gap-2">
              <Label htmlFor="b-from">Vigente desde</Label>
              <Input
                id="b-from"
                type="date"
                required
                value={form.valid_from}
                onChange={(e) =>
                  setForm({ ...form, valid_from: e.target.value })
                }
              />
            </div>
          </div>
          <div className="grid gap-2">
            <Label htmlFor="b-tol">Tolerancia de pago (días)</Label>
            <Input
              id="b-tol"
              type="number"
              min={0}
              value={form.tolerance_days}
              onChange={(e) =>
                setForm({ ...form, tolerance_days: e.target.value })
              }
            />
            <p className="text-xs text-muted-foreground">
              Días tras el vencimiento para pagar sin perder la beca ni generar
              recargo.
            </p>
          </div>
          <DialogFooter>
            <Button type="submit" className="font-bold" disabled={save.isPending}>
              {save.isPending ? "Guardando…" : "Guardar"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
