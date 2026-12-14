// Tesorería · la caja: buscar al alumno, cobrar, recibo y facturar.
import { useEffect, useState } from "react";
import { useNavigate, useSearch } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Plus, Printer, Receipt, Search } from "lucide-react";
import { useDebouncedValue } from "@/lib/use-debounced";
import { api } from "@/api/client";
import { queryKeys } from "@/api/query-keys";
import type { AccountStatement, Charge, CollectionReport, Payment, Student } from "@/api/types";
import { formatDate, formatMoney, PAYMENT_METHOD_LABELS } from "@/lib/format";
import { paymentToReceiptData, printReceipt, type ReceiptData } from "@/lib/receipt";
import { PaymentDialog } from "@/components/payment-dialog";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Checkbox } from "@/components/ui/checkbox";
import { Skeleton } from "@/components/ui/skeleton";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Allowed, EDIT } from "@/components/allowed";
import { useInstitution, useMe } from "@/components/tesoreria/hooks";
import { CancelPaymentDialog, CondonarDialog, FacturarDialog } from "@/components/tesoreria/payment-actions-dialogs";
import { StudentStrip } from "@/components/tesoreria/student-strip";
import { CarteraVencidaSection } from "@/components/tesoreria/cartera-vencida";

// --- Caja: cobrar, recibo, facturar ---------------------------------------------------

function todayISO(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

/** The one yellow standout: live "cobrado hoy" for the cashier's shift. */
function CajaHero() {
  const today = todayISO();
  const { data, isError, refetch } = useQuery({
    queryKey: queryKeys.collectionReport(today, today),
    queryFn: () =>
      api<CollectionReport>(
        `/treasury/reports/collection?date_from=${today}&date_to=${today}`,
      ),
  });
  return (
    <div className="w-full max-w-sm rounded-md bg-primary p-6 text-primary-foreground">
      <p className="text-xs font-bold uppercase tracking-wide text-primary-foreground/70">
        Cobrado hoy
      </p>
      {isError ? (
        <div className="mt-1 flex flex-wrap items-center gap-3 text-sm font-semibold">
          No se pudo cargar el total del día.
          <Button
            size="sm"
            className="bg-black text-white hover:bg-black/85"
            onClick={() => refetch()}
          >
            Reintentar
          </Button>
        </div>
      ) : data ? (
        <div className="mt-1 flex flex-wrap items-baseline gap-3">
          <p className="text-4xl font-extrabold tabular-nums">
            {formatMoney(data.total)}
          </p>
          <span className="text-sm font-semibold text-primary-foreground/70" data-numeric>
            {data.payments_count} {data.payments_count === 1 ? "pago" : "pagos"}
          </span>
        </div>
      ) : (
        <Skeleton className="mt-2 h-10 w-48 bg-black/10" />
      )}
    </div>
  );
}

export function CajaBody() {
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const { studentId: deepStudentId } = useSearch({ from: "/_auth/tesoreria" });
  const { data: me } = useMe();
  const { data: institution } = useInstitution();
  const [query, setQuery] = useState("");
  const typed = useDebouncedValue(query.trim());
  const [student, setStudent] = useState<Student | null>(null);

  // Deep link (?studentId=): preload the student straight into Caja.
  const { data: deepStudent, error: deepStudentError } = useQuery({
    queryKey: queryKeys.student(deepStudentId ?? ""),
    queryFn: () => api<Student>(`/students/${deepStudentId}`),
    enabled: !!deepStudentId,
  });
  useEffect(() => {
    if (deepStudent) {
      setStudent(deepStudent);
      setSelectedIds(new Set());
    }
  }, [deepStudent]);
  useEffect(() => {
    if (deepStudentError) toast.error("No se pudo cargar el alumno del enlace");
  }, [deepStudentError]);

  const {
    data: results,
    isError: searchError,
    refetch: refetchSearch,
  } = useQuery({
    queryKey: queryKeys.students(typed),
    queryFn: () => api<Student[]>(`/students?q=${encodeURIComponent(typed)}&limit=8`),
    enabled: typed.length >= 2 && !student,
    placeholderData: (previous) => previous,
  });

  const {
    data: statement,
    isLoading: loadingStatement,
    isError: statementError,
    refetch: refetchStatement,
  } = useQuery({
    queryKey: queryKeys.statement(student?.id ?? ""),
    queryFn: () => api<AccountStatement>(`/treasury/students/${student!.id}/statement`),
    enabled: !!student,
  });

  const [cobrarCharge, setCobrarCharge] = useState<Charge | null | undefined>(undefined);
  const [condonarCharge, setCondonarCharge] = useState<Charge | null>(null);
  const [cancelPayment, setCancelPayment] = useState<Payment | null>(null);
  const [facturarPayment, setFacturarPayment] = useState<Payment | null>(null);
  // Multi-cobro: charges ticked for a single combined payment.
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [multiOpen, setMultiOpen] = useState(false);

  const pickStudent = (s: Student | null) => {
    setStudent(s);
    setSelectedIds(new Set());
    setMultiOpen(false);
    // Drop a consumed deep link so "Cambiar alumno" doesn't re-select it.
    if (deepStudentId) {
      navigate({ to: "/tesoreria", search: {}, replace: true });
    }
  };

  const receiptFor = (payment: Payment): ReceiptData | null => {
    if (!institution || !student) return null;
    return paymentToReceiptData(payment, {
      institution,
      student,
      charges: statement?.charges ?? [],
      cajero: me?.full_name ?? "",
    });
  };

  const printPaymentReceipt = (payment: Payment) => {
    const data = receiptFor(payment);
    if (data) printReceipt(data);
  };

  const pendientes =
    statement?.charges.filter((c) => c.status !== "cancelado" && c.balance > 0) ?? [];
  const pagos = statement?.payments.slice().reverse() ?? [];

  const selectedCharges = pendientes.filter((c) => selectedIds.has(c.id));
  const selectedTotal =
    Math.round(selectedCharges.reduce((sum, c) => sum + c.balance, 0) * 100) / 100;
  const allSelected = pendientes.length > 0 && selectedCharges.length === pendientes.length;

  const toggleCharge = (id: string, on: boolean) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (on) next.add(id);
      else next.delete(id);
      return next;
    });
  };

  return (
    <div className="space-y-6">
      {!student && (
        <>
          {/* Borderless search: results overlay the page (absolute) — no layout shift. */}
          <div className="relative max-w-xl">
            <form
              className="flex gap-2"
              onSubmit={(e) => {
                e.preventDefault();
                refetchSearch();
              }}
            >
              <div className="relative flex-1">
                <Search className="absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
                <Input
                  autoFocus
                  className="pl-9"
                  placeholder="Cobrar a un alumno — nombre, apellidos, matrícula o número de control…"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                />
              </div>
              <Button type="submit" aria-label="Buscar alumno">
                <Search className="size-4" /> Buscar
              </Button>
            </form>
            {query.trim().length >= 2 && (
              <div className="absolute inset-x-0 top-full z-20 mt-1 divide-y overflow-hidden rounded-md border bg-popover shadow-lg">
                {searchError ? (
                  <div className="flex items-center gap-3 px-3 py-3 text-sm text-destructive">
                    No se pudo buscar alumnos.
                    <Button size="sm" variant="outline" onClick={() => refetchSearch()}>
                      Reintentar
                    </Button>
                  </div>
                ) : (
                  <>
                    {results?.map((s) => (
                      <button
                        key={s.id}
                        className="flex w-full items-center justify-between gap-3 px-3 py-2 text-left text-sm hover:bg-muted/50"
                        onClick={() => {
                          pickStudent(s);
                          setQuery("");
                        }}
                      >
                        <span className="font-semibold">{s.full_name}</span>
                        <span data-numeric className="text-muted-foreground">
                          {s.enrollment_number}
                        </span>
                      </button>
                    ))}
                    {results && results.length === 0 && (
                      <p className="px-3 py-3 text-sm text-muted-foreground">
                        Sin resultados
                      </p>
                    )}
                  </>
                )}
              </div>
            )}
          </div>
          <CarteraVencidaSection />
          <div className="flex justify-end">
            <CajaHero />
          </div>
        </>
      )}

      {student && (
        <StudentStrip
          student={student}
          balance={statement?.balance}
          onChange={() => pickStudent(null)}
        />
      )}

      {student && statementError && (
        <div className="flex items-center gap-3 rounded-md border p-4 text-sm text-destructive">
          No se pudo cargar el estado de cuenta.
          <Button size="sm" variant="outline" onClick={() => refetchStatement()}>
            Reintentar
          </Button>
        </div>
      )}

      {student && !statementError && (
        <>
          <section className="space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-sm font-semibold text-muted-foreground">
                Cargos pendientes
              </h3>
              <div className="flex gap-2">
                <Allowed any={EDIT.tesoreria}>
                  <Button variant="outline" size="sm" onClick={() => setCobrarCharge(null)}>
                    <Plus className="size-4" /> Cobro libre
                  </Button>
                </Allowed>
                <Allowed any={EDIT.tesoreria}>
                  <Button
                    size="sm"
                    className="font-bold"
                    disabled={selectedCharges.length === 0}
                    onClick={() => setMultiOpen(true)}
                  >
                    Cobrar
                    {selectedCharges.length > 0 && (
                      <span data-numeric>
                        {" "}
                        ({selectedCharges.length}) · {formatMoney(selectedTotal)}
                      </span>
                    )}
                  </Button>
                </Allowed>
              </div>
            </div>
            <div className="rounded-md border bg-card">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead className="w-10">
                      <Checkbox
                        aria-label="Seleccionar todos"
                        checked={allSelected}
                        onCheckedChange={(v) =>
                          setSelectedIds(
                            v === true
                              ? new Set(pendientes.map((c) => c.id))
                              : new Set(),
                          )
                        }
                      />
                    </TableHead>
                    <TableHead>Concepto</TableHead>
                    <TableHead>Vence</TableHead>
                    <TableHead className="text-right">Saldo</TableHead>
                    <TableHead className="w-28" />
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {loadingStatement && (
                    <TableRow>
                      <TableCell colSpan={5}>
                        <Skeleton className="h-6 w-full" />
                      </TableCell>
                    </TableRow>
                  )}
                  {pendientes.map((c) => (
                    <TableRow
                      key={c.id}
                      className="cursor-pointer"
                      onClick={() => toggleCharge(c.id, !selectedIds.has(c.id))}
                    >
                      <TableCell onClick={(e) => e.stopPropagation()}>
                        <Checkbox
                          aria-label={`Seleccionar ${c.description}`}
                          checked={selectedIds.has(c.id)}
                          onCheckedChange={(v) => toggleCharge(c.id, v === true)}
                        />
                      </TableCell>
                      <TableCell className="font-semibold">
                        {c.description}
                        {c.is_late_fee && (
                          <Badge variant="destructive" className="ml-2">
                            Recargo
                          </Badge>
                        )}
                      </TableCell>
                      <TableCell>{formatDate(c.due_date)}</TableCell>
                      <TableCell data-numeric className="text-right font-semibold">
                        {formatMoney(c.balance)}
                        {c.condoned_amount > 0 && (
                          <span className="ml-2 text-xs font-normal text-muted-foreground">
                            (cond. {formatMoney(c.condoned_amount)})
                          </span>
                        )}
                      </TableCell>
                      <TableCell
                        className="text-right"
                        onClick={(e) => e.stopPropagation()}
                      >
                        <Allowed any={EDIT.cancelarPagos}>
                          <Button
                            variant="ghost"
                            size="sm"
                            className="text-muted-foreground"
                            onClick={() => setCondonarCharge(c)}
                          >
                            Condonar
                          </Button>
                        </Allowed>
                      </TableCell>
                    </TableRow>
                  ))}
                  {!loadingStatement && pendientes.length === 0 && (
                    <TableRow>
                      <TableCell
                        colSpan={5}
                        className="py-8 text-center text-muted-foreground"
                      >
                        Sin cargos pendientes
                      </TableCell>
                    </TableRow>
                  )}
                </TableBody>
              </Table>
            </div>
          </section>

          <section className="space-y-2">
            <h3 className="text-sm font-semibold text-muted-foreground">
              Pagos recientes
            </h3>
            <div className="rounded-md border bg-card">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Folio</TableHead>
                    <TableHead>Fecha</TableHead>
                    <TableHead>Método</TableHead>
                    <TableHead>Monto</TableHead>
                    <TableHead>Estado</TableHead>
                    <TableHead className="text-right">Recibo</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {pagos.map((p) => (
                    <TableRow key={p.id} className={p.cancelled ? "opacity-60" : ""}>
                      <TableCell data-numeric>{p.receipt_folio}</TableCell>
                      <TableCell>{formatDate(p.received_at)}</TableCell>
                      <TableCell>{PAYMENT_METHOD_LABELS[p.method]}</TableCell>
                      <TableCell data-numeric className="font-semibold">
                        {formatMoney(p.amount)}
                      </TableCell>
                      <TableCell>
                        <Badge variant={p.cancelled ? "destructive" : "outline"}>
                          {p.cancelled ? "Cancelado" : "Vigente"}
                        </Badge>
                      </TableCell>
                      <TableCell className="text-right">
                        {!p.cancelled && (
                          <div className="flex justify-end gap-2">
                            <Button
                              size="sm"
                              variant="outline"
                              onClick={() => printPaymentReceipt(p)}
                            >
                              <Printer className="size-4" /> Recibo
                            </Button>
                            <Allowed any={EDIT.tesoreria}>
                              <Button
                                size="sm"
                                variant="outline"
                                onClick={() => setFacturarPayment(p)}
                              >
                                <Receipt className="size-4" /> Facturar
                              </Button>
                            </Allowed>
                            <Allowed any={EDIT.cancelarPagos}>
                              <Button
                                size="sm"
                                variant="ghost"
                                className="text-destructive"
                                onClick={() => setCancelPayment(p)}
                              >
                                Cancelar
                              </Button>
                            </Allowed>
                          </div>
                        )}
                      </TableCell>
                    </TableRow>
                  ))}
                  {pagos.length === 0 && (
                    <TableRow>
                      <TableCell
                        colSpan={6}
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
        </>
      )}

      {student && cobrarCharge !== undefined && (
        <PaymentDialog
          student={student}
          charge={cobrarCharge}
          open
          onOpenChange={(o) => !o && setCobrarCharge(undefined)}
          onPaid={(payment) => {
            queryClient.invalidateQueries({ queryKey: queryKeys.statement(student.id) });
            printPaymentReceipt(payment);
          }}
        />
      )}

      {student && multiOpen && (
        <PaymentDialog
          student={student}
          multiCharges={selectedCharges}
          open
          onOpenChange={(o) => !o && setMultiOpen(false)}
          onPaid={(payment) => {
            queryClient.invalidateQueries({ queryKey: queryKeys.statement(student.id) });
            setSelectedIds(new Set());
            printPaymentReceipt(payment);
          }}
        />
      )}

      {student && condonarCharge && (
        <CondonarDialog
          charge={condonarCharge}
          onClose={() => setCondonarCharge(null)}
          onDone={() =>
            queryClient.invalidateQueries({ queryKey: queryKeys.statement(student.id) })
          }
        />
      )}

      {student && cancelPayment && (
        <CancelPaymentDialog
          payment={cancelPayment}
          onClose={() => setCancelPayment(null)}
          onDone={() =>
            queryClient.invalidateQueries({ queryKey: queryKeys.statement(student.id) })
          }
        />
      )}

      {student && facturarPayment && (
        <FacturarDialog
          student={student}
          payment={facturarPayment}
          receiptFor={receiptFor}
          onClose={() => setFacturarPayment(null)}
        />
      )}
    </div>
  );
}
