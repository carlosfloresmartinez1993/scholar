// Tesorería · condonar un cargo, cancelar un recibo y facturar un pago.
import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Printer, Search } from "lucide-react";
import { api, ApiError } from "@/api/client";
import { queryKeys } from "@/api/query-keys";
import type {
  Charge,
  FiscalProfile,
  FiscalReceptor as FiscalReceptorT,
  Payment,
  Student,
} from "@/api/types";
import { formatMoney } from "@/lib/format";
import { printComprobante, type ReceiptData } from "@/lib/receipt";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Skeleton } from "@/components/ui/skeleton";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Allowed, EDIT } from "@/components/allowed";

// --- Condonación: forgive part/all of a charge's open balance -------------------------

export function CondonarDialog({
  charge,
  onClose,
  onDone,
}: {
  charge: Charge;
  onClose: () => void;
  onDone: () => void;
}) {
  const [amount, setAmount] = useState(String(charge.balance));
  const [reason, setReason] = useState("");

  const condone = useMutation({
    mutationFn: () =>
      api<Charge>(`/treasury/charges/${charge.id}/condone`, {
        method: "POST",
        body: JSON.stringify({ amount: Number(amount), reason }),
      }),
    onSuccess: () => {
      toast.success("Condonación aplicada");
      onDone();
      onClose();
    },
    onError: (e) =>
      toast.error(e instanceof ApiError ? e.message : "Error al condonar"),
  });

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Condonar: {charge.description}</DialogTitle>
        </DialogHeader>
        <form
          className="grid gap-4"
          onSubmit={(e) => {
            e.preventDefault();
            condone.mutate();
          }}
        >
          <div className="grid gap-2">
            <Label htmlFor="cond-amount">Importe a condonar</Label>
            <Input
              id="cond-amount"
              type="number"
              min={0.01}
              max={charge.balance}
              step="0.01"
              required
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
            />
            <p className="text-xs text-muted-foreground">
              Saldo del cargo: {formatMoney(charge.balance)}. La condonación queda
              en auditoría y no borra los pagos ya aplicados.
            </p>
          </div>
          <div className="grid gap-2">
            <Label htmlFor="cond-reason">Motivo</Label>
            <Input
              id="cond-reason"
              required
              minLength={3}
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              placeholder="Autorizado por dirección…"
            />
          </div>
          <DialogFooter>
            <Button type="submit" className="font-bold" disabled={condone.isPending}>
              {condone.isPending ? "Aplicando…" : "Condonar"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

// --- Cancelar recibo (pago) -----------------------------------------------------------

export function CancelPaymentDialog({
  payment,
  onClose,
  onDone,
}: {
  payment: Payment;
  onClose: () => void;
  onDone: () => void;
}) {
  const [reason, setReason] = useState("");

  const cancel = useMutation({
    mutationFn: () =>
      api<Payment>(
        `/treasury/payments/${payment.id}/cancel?reason=${encodeURIComponent(reason)}`,
        { method: "POST" },
      ),
    onSuccess: () => {
      toast.success(`Recibo ${payment.receipt_folio} cancelado`);
      onDone();
      onClose();
    },
    onError: (e) =>
      toast.error(e instanceof ApiError ? e.message : "Error al cancelar"),
  });

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Cancelar recibo · {payment.receipt_folio}</DialogTitle>
        </DialogHeader>
        <form
          className="grid gap-4"
          onSubmit={(e) => {
            e.preventDefault();
            cancel.mutate();
          }}
        >
          <p className="text-sm text-muted-foreground">
            El pago de <b data-numeric>{formatMoney(payment.amount)}</b> dejará de
            contar en el estado de cuenta y los cargos que cubría se reabren.
          </p>
          <div className="grid gap-2">
            <Label htmlFor="cp-reason">Motivo</Label>
            <Input
              id="cp-reason"
              required
              minLength={3}
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              placeholder="Error de captura, devolución…"
            />
          </div>
          <DialogFooter>
            <Button
              type="submit"
              variant="destructive"
              className="font-bold"
              disabled={cancel.isPending}
            >
              {cancel.isPending ? "Cancelando…" : "Cancelar recibo"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

// --- Facturar (comprobante sin validez fiscal) ----------------------------------------

export function FacturarDialog({
  student,
  payment,
  receiptFor,
  onClose,
}: {
  student: Student;
  payment: Payment;
  receiptFor: (p: Payment) => ReceiptData | null;
  onClose: () => void;
}) {
  const queryClient = useQueryClient();
  const { data: profile, isLoading } = useQuery({
    queryKey: queryKeys.fiscalProfile(student.id),
    queryFn: () => api<FiscalProfile | null>(`/treasury/students/${student.id}/fiscal`),
  });

  const empty = {
    rfc: "",
    razon_social: "",
    regimen_fiscal: "",
    uso_cfdi: "G03",
    email: "",
    cp: "",
    calle: "",
    no_ext: "",
    no_int: "",
    colonia: "",
    municipio: "",
    estado: "",
    pais: "México",
  };
  const [form, setForm] = useState<typeof empty | null>(null);
  const model = form ?? profile ?? empty;
  const editing = form !== null || !profile;

  // Registered receptors (one per RFC): recurrent clients fill the form in one
  // click instead of being recaptured.
  const [receptorQuery, setReceptorQuery] = useState("");
  const { data: receptors } = useQuery({
    queryKey: queryKeys.fiscalReceptors(receptorQuery),
    queryFn: () =>
      api<FiscalReceptorT[]>(
        `/treasury/fiscal-receptors?q=${encodeURIComponent(receptorQuery)}`,
      ),
    enabled: editing && receptorQuery.trim().length >= 2,
  });
  const pickReceptor = (r: FiscalReceptorT) => {
    const { id: _id, ...fields } = r;
    setForm(fields);
    setReceptorQuery("");
  };

  const save = useMutation({
    mutationFn: () =>
      api<FiscalProfile>(`/treasury/students/${student.id}/fiscal`, {
        method: "PUT",
        body: JSON.stringify(model),
      }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: queryKeys.fiscalProfile(student.id) });
      toast.success("Datos fiscales guardados");
      setForm(null);
    },
    onError: (e) =>
      toast.error(e instanceof ApiError ? e.message : "Error al guardar"),
  });

  const facturar = (f: FiscalProfile) => {
    const data = receiptFor(payment);
    if (!data) return;
    const domicilio = [
      [f.calle, f.no_ext, f.no_int && `Int. ${f.no_int}`].filter(Boolean).join(" "),
      f.colonia,
      [f.municipio, f.estado].filter(Boolean).join(", "),
    ]
      .filter(Boolean)
      .join(" · ");
    printComprobante(data, {
      rfc: f.rfc,
      razonSocial: f.razon_social,
      regimenFiscal: f.regimen_fiscal,
      usoCfdi: f.uso_cfdi,
      cp: f.cp,
      domicilio,
    });
    onClose();
  };

  const set = (k: keyof typeof empty, v: string) =>
    setForm({ ...(form ?? profile ?? empty), [k]: v });

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-h-[85vh] overflow-y-auto sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>Facturar · {payment.receipt_folio}</DialogTitle>
        </DialogHeader>
        {isLoading ? (
          <Skeleton className="h-40 w-full" />
        ) : (
          <div className="space-y-4">
            <p className="text-xs text-muted-foreground">
              Comprobante sin validez fiscal. El timbrado CFDI ante el SAT se
              habilitará al conectar un PAC.
            </p>
            {!editing && profile ? (
              <div className="space-y-1 rounded-md border p-4 text-sm">
                <p className="font-bold">{profile.razon_social}</p>
                <p className="text-muted-foreground">RFC: {profile.rfc}</p>
                {profile.regimen_fiscal && (
                  <p className="text-muted-foreground">
                    Régimen: {profile.regimen_fiscal} · Uso CFDI: {profile.uso_cfdi}
                  </p>
                )}
                <div className="flex gap-2 pt-2">
                  <Allowed any={EDIT.tesoreria}>
                    <Button className="font-bold" onClick={() => facturar(profile)}>
                      <Printer className="size-4" /> Generar comprobante
                    </Button>
                  </Allowed>
                  <Allowed any={EDIT.tesoreria}>
                    <Button variant="outline" onClick={() => setForm({ ...profile })}>
                      Editar datos
                    </Button>
                  </Allowed>
                </div>
              </div>
            ) : (
              <form
                className="grid gap-4"
                onSubmit={(e) => {
                  e.preventDefault();
                  save.mutate();
                }}
              >
                <div className="relative">
                  <Search className="absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
                  <Input
                    className="pl-9"
                    placeholder="Buscar receptor registrado (RFC o razón social)…"
                    value={receptorQuery}
                    onChange={(e) => setReceptorQuery(e.target.value)}
                  />
                  {receptorQuery.trim().length >= 2 && (
                    <div className="absolute inset-x-0 top-full z-20 mt-1 divide-y overflow-hidden rounded-md border bg-popover shadow-lg">
                      {receptors?.map((r) => (
                        <button
                          key={r.id}
                          type="button"
                          className="flex w-full items-center justify-between gap-3 px-3 py-2 text-left text-sm hover:bg-muted/50"
                          onClick={() => pickReceptor(r)}
                        >
                          <span className="font-semibold">{r.razon_social}</span>
                          <span data-numeric className="text-muted-foreground">
                            {r.rfc}
                          </span>
                        </button>
                      ))}
                      {receptors && receptors.length === 0 && (
                        <p className="px-3 py-3 text-sm text-muted-foreground">
                          Sin receptores registrados con ese dato
                        </p>
                      )}
                    </div>
                  )}
                </div>
                <div className="grid gap-2">
                  <Label>Razón social</Label>
                  <Input
                    required
                    value={model.razon_social}
                    onChange={(e) => set("razon_social", e.target.value)}
                  />
                </div>
                <div className="grid grid-cols-2 gap-4">
                  <div className="grid gap-2">
                    <Label>RFC</Label>
                    <Input
                      required
                      value={model.rfc}
                      onChange={(e) => set("rfc", e.target.value.toUpperCase())}
                    />
                  </div>
                  <div className="grid gap-2">
                    <Label>Código postal</Label>
                    <Input value={model.cp} onChange={(e) => set("cp", e.target.value)} />
                  </div>
                </div>
                <div className="grid grid-cols-2 gap-4">
                  <div className="grid gap-2">
                    <Label>Régimen fiscal (clave SAT)</Label>
                    <Input
                      value={model.regimen_fiscal}
                      onChange={(e) => set("regimen_fiscal", e.target.value)}
                      placeholder="p. ej. 612, 605"
                    />
                  </div>
                  <div className="grid gap-2">
                    <Label>Uso CFDI</Label>
                    <Input
                      value={model.uso_cfdi}
                      onChange={(e) => set("uso_cfdi", e.target.value)}
                      placeholder="G03"
                    />
                  </div>
                </div>
                <div className="grid gap-2">
                  <Label>Correo</Label>
                  <Input
                    type="email"
                    value={model.email}
                    onChange={(e) => set("email", e.target.value)}
                  />
                </div>
                <div className="grid grid-cols-[1fr_auto_auto] gap-4">
                  <div className="grid gap-2">
                    <Label>Calle</Label>
                    <Input value={model.calle} onChange={(e) => set("calle", e.target.value)} />
                  </div>
                  <div className="grid gap-2">
                    <Label>No. Ext</Label>
                    <Input
                      className="w-24"
                      value={model.no_ext}
                      onChange={(e) => set("no_ext", e.target.value)}
                    />
                  </div>
                  <div className="grid gap-2">
                    <Label>No. Int</Label>
                    <Input
                      className="w-24"
                      value={model.no_int}
                      onChange={(e) => set("no_int", e.target.value)}
                    />
                  </div>
                </div>
                <div className="grid grid-cols-3 gap-4">
                  <div className="grid gap-2">
                    <Label>Colonia</Label>
                    <Input value={model.colonia} onChange={(e) => set("colonia", e.target.value)} />
                  </div>
                  <div className="grid gap-2">
                    <Label>Municipio</Label>
                    <Input
                      value={model.municipio}
                      onChange={(e) => set("municipio", e.target.value)}
                    />
                  </div>
                  <div className="grid gap-2">
                    <Label>Estado</Label>
                    <Input value={model.estado} onChange={(e) => set("estado", e.target.value)} />
                  </div>
                </div>
                <DialogFooter>
                  {profile && (
                    <Button type="button" variant="outline" onClick={() => setForm(null)}>
                      Cancelar
                    </Button>
                  )}
                  <Button type="submit" className="font-bold" disabled={save.isPending}>
                    {save.isPending ? "Guardando…" : "Guardar datos fiscales"}
                  </Button>
                </DialogFooter>
              </form>
            )}
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
