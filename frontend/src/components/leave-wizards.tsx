// «Dar de baja» y «Reingresar» paso a paso, from the student's header. The baja
// asks for the type and motivo and says what it changes before confirming; the
// reingreso shows where the student left off and reactivates and enrolls them in
// one act (alumno siempre con grupo).
import { useEffect, useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { AlertTriangle, Check } from "lucide-react";
import { api, ApiError, withCapacityConfirm } from "@/api/client";
import type { Student } from "@/api/types";
import { formatMoney } from "@/lib/format";
import { cn } from "@/lib/utils";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Label } from "@/components/ui/label";
import { Skeleton } from "@/components/ui/skeleton";
import { Textarea } from "@/components/ui/textarea";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";

interface GroupInfo {
  id: string;
  code: string;
  period_number: number;
  term_name: string;
  term_open: boolean;
}

function Steps({ labels, current }: { labels: string[]; current: number }) {
  return (
    <ol className="flex flex-wrap items-center gap-2 text-xs">
      {labels.map((label, i) => (
        <li key={label} className="flex items-center gap-2">
          <span
            className={cn(
              "flex size-5 items-center justify-center rounded-full border font-bold",
              i < current && "border-primary bg-primary text-primary-foreground",
              i === current && "border-primary text-primary",
              i > current && "text-muted-foreground",
            )}
          >
            {i < current ? <Check className="size-3" /> : i + 1}
          </span>
          <span className={i === current ? "font-semibold" : "text-muted-foreground"}>{label}</span>
          {i < labels.length - 1 && <span className="text-muted-foreground">›</span>}
        </li>
      ))}
    </ol>
  );
}

// status, group, charges, history and lists all change: refresh everything
function refreshStudent(queryClient: ReturnType<typeof useQueryClient>) {
  queryClient.invalidateQueries();
}

// --- Dar de baja ---------------------------------------------------------------

interface LeavePreview {
  group: GroupInfo | null;
  subjects_in_course: string[];
  balance: number;
  overdue_balance: number;
  portal_active: boolean;
}

export function LeaveWizard({
  student,
  open,
  onOpenChange,
}: {
  student: Student;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const queryClient = useQueryClient();
  const [step, setStep] = useState(0);
  const [kind, setKind] = useState<"temporal" | "definitiva">("temporal");
  const [reason, setReason] = useState("");
  useEffect(() => {
    if (open) {
      setStep(0);
      setKind("temporal");
      setReason("");
    }
  }, [open]);

  const { data: preview, isLoading } = useQuery({
    queryKey: ["student-leave-preview", student.id],
    queryFn: () => api<LeavePreview>(`/students/${student.id}/baja/preview`),
    enabled: open,
  });

  const apply = useMutation({
    mutationFn: () =>
      api<Student>(`/students/${student.id}/baja`, {
        method: "POST",
        body: JSON.stringify({ kind, reason }),
      }),
    onSuccess: () => {
      refreshStudent(queryClient);
      toast.success(kind === "temporal" ? "Baja temporal registrada" : "Baja definitiva registrada");
      onOpenChange(false);
    },
    onError: (e) => toast.error(e instanceof ApiError ? e.message : "No se pudo registrar la baja"),
  });

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle>Dar de baja a {student.full_name}</DialogTitle>
          <DialogDescription asChild>
            <div>
            <Steps labels={["Tipo y motivo", "Qué va a pasar"]} current={step} />
            </div>
          </DialogDescription>
        </DialogHeader>

        {step === 0 ? (
          <div className="grid gap-4">
            <div className="grid gap-2">
              <Label>Tipo de baja</Label>
              <div className="grid gap-2 sm:grid-cols-2">
                {(
                  [
                    ["temporal", "Baja temporal", "Deja de estudiar por un tiempo y puede regresar."],
                    ["definitiva", "Baja definitiva", "Ya no continuará sus estudios."],
                  ] as const
                ).map(([value, title, hint]) => (
                  <button
                    key={value}
                    type="button"
                    onClick={() => setKind(value)}
                    className={cn(
                      "rounded-md border p-3 text-left text-sm transition-colors",
                      kind === value ? "border-primary bg-primary/5" : "hover:bg-muted",
                    )}
                  >
                    <div className="font-semibold">{title}</div>
                    <div className="text-muted-foreground">{hint}</div>
                  </button>
                ))}
              </div>
            </div>
            <div className="grid gap-2">
              <Label htmlFor="leave-reason">Motivo</Label>
              <Textarea
                id="leave-reason"
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                placeholder="Ej. cambio de ciudad, motivos económicos, salud…"
              />
              <p className="text-xs text-muted-foreground">
                Queda en la Historia del alumno y en Auditoría.
              </p>
            </div>
            <DialogFooter>
              <Button onClick={() => setStep(1)} disabled={!reason.trim()}>
                Siguiente
              </Button>
            </DialogFooter>
          </div>
        ) : (
          <div className="grid gap-4">
            {isLoading || !preview ? (
              <Skeleton className="h-40 w-full" />
            ) : (
              <ul className="space-y-2 text-sm">
                <li>
                  <b>Listas de asistencia:</b>{" "}
                  {preview.group
                    ? `en el grupo ${preview.group.code} aparecerá como baja y ya no se le podrá pasar lista.`
                    : "no está en ningún grupo."}
                </li>
                <li>
                  <b>Materias en curso:</b>{" "}
                  {preview.subjects_in_course.length
                    ? `${preview.subjects_in_course.join(", ")}. Se conservan; el profesor verá su estatus y aún puede capturar su calificación.`
                    : "ninguna."}
                </li>
                <li>
                  <b>Promoción:</b> no pasará al siguiente cuatrimestre mientras esté de baja.
                </li>
                <li>
                  <b>Portal del alumno:</b>{" "}
                  {preview.portal_active
                    ? "no podrá entrar mientras esté de baja."
                    : "no tiene acceso habilitado."}
                </li>
                <li>
                  <b>Pagos:</b>{" "}
                  {preview.balance > 0
                    ? `tiene un saldo de ${formatMoney(preview.balance)}${preview.overdue_balance > 0 ? ` (${formatMoney(preview.overdue_balance)} vencido)` : ""}. No se cancela con la baja; revísalo en Pagos.`
                    : "no tiene saldo pendiente."}
                </li>
                <li>
                  <b>Kárdex e historial:</b> se conservan completos.
                </li>
                {kind === "temporal" && (
                  <li className="text-muted-foreground">
                    Cuando regrese, usa «Reingresar» en su ficha.
                  </li>
                )}
              </ul>
            )}
            <DialogFooter className="gap-2">
              <Button variant="outline" onClick={() => setStep(0)}>
                Atrás
              </Button>
              <Button
                variant="destructive"
                className="font-bold"
                disabled={apply.isPending || !preview}
                onClick={() => apply.mutate()}
              >
                {apply.isPending
                  ? "Registrando…"
                  : kind === "temporal"
                    ? "Dar de baja temporal"
                    : "Dar de baja definitiva"}
              </Button>
            </DialogFooter>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}

// --- Reingresar ----------------------------------------------------------------

interface ReturnSubject {
  plan_subject_id: string;
  code: string | null;
  name: string | null;
  state: "aprobada" | "cursando" | "seriacion" | "disponible";
}

interface ReturnGroup {
  id: string;
  code: string;
  period_number: number;
  term_name: string;
  subjects: ReturnSubject[];
}

interface ReturnProposal {
  status: string;
  last_group: GroupInfo | null;
  open_enrollment: GroupInfo | null;
  plan_label: string;
  suggested_period: number;
  behind: { period_number: number; subjects: string[] }[];
  pending_by_period: { period_number: number; subjects: string[] }[];
  groups: ReturnGroup[];
}

const SUBJECT_STATE: Record<ReturnSubject["state"], string> = {
  aprobada: "Ya aprobada",
  cursando: "Ya la cursa",
  seriacion: "Le falta la seriación",
  disponible: "",
};

const OWN_GROUP = "__own__";

export function ReturnWizard({
  student,
  open,
  onOpenChange,
}: {
  student: Student;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const queryClient = useQueryClient();
  const [step, setStep] = useState(0);
  const [groupId, setGroupId] = useState<string>("");
  const [subjectIds, setSubjectIds] = useState<string[]>([]);
  const [waiveFee, setWaiveFee] = useState(false);
  const [note, setNote] = useState("");

  const { data: proposal, isLoading, error } = useQuery({
    queryKey: ["student-return-proposal", student.id],
    queryFn: () => api<ReturnProposal>(`/students/${student.id}/reingreso/proposal`),
    enabled: open,
  });

  const groups = useMemo(() => proposal?.groups ?? [], [proposal]);
  const chosen = groups.find((g) => g.id === groupId);

  // defaults: their own open-cycle group if they have one, else the suggested group
  useEffect(() => {
    if (!open) return;
    setStep(0);
    setWaiveFee(false);
    setNote("");
    setGroupId("");
  }, [open]);
  useEffect(() => {
    if (open && proposal && !groupId) {
      setGroupId(proposal.open_enrollment ? OWN_GROUP : (groups[0]?.id ?? ""));
    }
  }, [open, proposal, groups, groupId]);
  useEffect(() => {
    setSubjectIds(
      (chosen?.subjects ?? []).filter((s) => s.state === "disponible").map((s) => s.plan_subject_id),
    );
  }, [chosen]);

  const apply = useMutation({
    mutationFn: () =>
      withCapacityConfirm((allowOverCapacity) =>
        api<Student>(`/students/${student.id}/reingreso`, {
          method: "POST",
          body: JSON.stringify(
            groupId === OWN_GROUP
              ? { note }
              : {
                  group_id: groupId,
                  plan_subject_ids: subjectIds,
                  waive_enrollment_fee: waiveFee,
                  allow_over_capacity: allowOverCapacity,
                  note,
                },
          ),
        }),
      ),
    onSuccess: () => {
      refreshStudent(queryClient);
      toast.success(
        groupId === OWN_GROUP
          ? "Alumno activo de nuevo"
          : `Alumno activo de nuevo e inscrito en ${chosen?.code}. Verifica los cargos en Pagos`,
      );
      onOpenChange(false);
    },
    onError: (e) => toast.error(e instanceof ApiError ? e.message : "No se pudo registrar el reingreso"),
  });

  const canContinue =
    groupId === OWN_GROUP || (!!chosen && subjectIds.length > 0);

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90vh] max-w-2xl overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Reingreso de {student.full_name}</DialogTitle>
          <DialogDescription asChild>
            <div>
            <Steps labels={["Dónde se quedó", "Grupo y materias", "Confirmar"]} current={step} />
            </div>
          </DialogDescription>
        </DialogHeader>

        {error ? (
          <p className="text-sm text-destructive">
            {error instanceof ApiError ? error.message : "No se pudo preparar el reingreso"}
          </p>
        ) : isLoading || !proposal ? (
          <Skeleton className="h-48 w-full" />
        ) : step === 0 ? (
          <div className="grid gap-4 text-sm">
            {proposal.status === "baja_definitiva" && (
              <p className="flex items-start gap-2 rounded-md border border-amber-400/60 bg-amber-50 px-3 py-2 text-amber-800 dark:bg-amber-950/30 dark:text-amber-300">
                <AlertTriangle className="mt-0.5 size-4 shrink-0" />
                Tiene baja definitiva. Reingrésalo solo si la institución lo autorizó.
              </p>
            )}
            <div className="rounded-md border bg-muted/30 px-4 py-3">
              {proposal.last_group ? (
                <>
                  Su último grupo fue <b>{proposal.last_group.code}</b> ({proposal.last_group.period_number}.º
                  cuatrimestre, {proposal.last_group.term_name}).
                </>
              ) : (
                <>No tiene grupo anterior.</>
              )}{" "}
              Plan: <b>{proposal.plan_label}</b>.
            </div>
            {proposal.open_enrollment && (
              <p>
                Ya está inscrito en <b>{proposal.open_enrollment.code}</b> del ciclo abierto (
                {proposal.open_enrollment.term_name}); puede regresar ahí.
              </p>
            )}
            <div>
              <div className="mb-1 font-semibold">Materias que le faltan</div>
              {proposal.pending_by_period.length === 0 ? (
                <p className="text-muted-foreground">Ninguna: ya acreditó todo el plan.</p>
              ) : (
                <ul className="space-y-1">
                  {proposal.pending_by_period.map((p) => (
                    <li key={p.period_number}>
                      <b>{p.period_number}.º:</b>{" "}
                      <span className="text-muted-foreground">{p.subjects.join(", ")}</span>
                    </li>
                  ))}
                </ul>
              )}
            </div>
            <p>
              Continúa en <b>{proposal.suggested_period}.º cuatrimestre</b>.
            </p>
            {proposal.behind.length > 0 && (
              <p className="text-muted-foreground">
                Las materias atrasadas de{" "}
                {proposal.behind.map((b) => `${b.period_number}.º`).join(", ")} las recursa en
                otro grupo desde su kárdex («Cursar en otro grupo») después del reingreso.
              </p>
            )}
            <DialogFooter>
              <Button onClick={() => setStep(1)}>Siguiente</Button>
            </DialogFooter>
          </div>
        ) : step === 1 ? (
          <div className="grid gap-4 text-sm">
            <div className="grid gap-2">
              {proposal.open_enrollment && (
                <GroupOption
                  selected={groupId === OWN_GROUP}
                  onSelect={() => setGroupId(OWN_GROUP)}
                  title={`Regresar a su grupo ${proposal.open_enrollment.code}`}
                  hint={`${proposal.open_enrollment.period_number}.º · ${proposal.open_enrollment.term_name} · ya inscrito, sin cargos nuevos`}
                />
              )}
              {groups.map((g) => (
                <GroupOption
                  key={g.id}
                  selected={groupId === g.id}
                  onSelect={() => setGroupId(g.id)}
                  title={`${g.code} — ${g.period_number}.º cuatrimestre`}
                  hint={g.term_name}
                />
              ))}
              {groups.length === 0 && !proposal.open_enrollment && (
                <p className="text-destructive">
                  No hay grupos de {proposal.suggested_period}.º de su plan en ciclos abiertos de
                  su plantel. Crea el grupo en Grupos y vuelve a intentarlo.
                </p>
              )}
            </div>
            {chosen && (
              <div className="grid gap-1">
                <div className="font-semibold">Materias que cursará en {chosen.code}</div>
                {chosen.subjects.map((s) => (
                  <label
                    key={s.plan_subject_id}
                    className={cn(
                      "flex items-center gap-2 rounded-md px-2 py-1",
                      s.state === "disponible" ? "hover:bg-muted" : "text-muted-foreground",
                    )}
                  >
                    <Checkbox
                      disabled={s.state !== "disponible"}
                      checked={subjectIds.includes(s.plan_subject_id)}
                      onCheckedChange={(v) =>
                        setSubjectIds(
                          v === true
                            ? [...subjectIds, s.plan_subject_id]
                            : subjectIds.filter((id) => id !== s.plan_subject_id),
                        )
                      }
                    />
                    <span className="truncate">
                      {s.code} · {s.name}
                    </span>
                    {SUBJECT_STATE[s.state] && (
                      <Badge variant="outline" className="ml-auto shrink-0">
                        {SUBJECT_STATE[s.state]}
                      </Badge>
                    )}
                  </label>
                ))}
              </div>
            )}
            <DialogFooter className="gap-2">
              <Button variant="outline" onClick={() => setStep(0)}>
                Atrás
              </Button>
              <Button onClick={() => setStep(2)} disabled={!canContinue}>
                Siguiente
              </Button>
            </DialogFooter>
          </div>
        ) : (
          <div className="grid gap-4 text-sm">
            <ul className="space-y-1 rounded-md border bg-muted/30 px-4 py-3">
              <li>
                Estatus: <b>Activo</b> (portal y listas de asistencia de nuevo habilitados)
              </li>
              {groupId === OWN_GROUP ? (
                <li>
                  Sigue en su grupo <b>{proposal.open_enrollment?.code}</b>, sin cargos nuevos.
                </li>
              ) : (
                <>
                  <li>
                    Grupo: <b>{chosen?.code}</b> ({chosen?.period_number}.º, {chosen?.term_name})
                  </li>
                  <li>
                    Materias: <b>{subjectIds.length}</b>
                  </li>
                  <li>Se generan sus cargos de inscripción y colegiaturas.</li>
                </>
              )}
            </ul>
            {groupId !== OWN_GROUP && (
              <label className="flex items-center gap-2 font-medium">
                <Checkbox checked={waiveFee} onCheckedChange={(v) => setWaiveFee(v === true)} />
                Condonar inscripción (no cobrar)
              </label>
            )}
            <div className="grid gap-2">
              <Label htmlFor="return-note">Nota (opcional)</Label>
              <Textarea
                id="return-note"
                value={note}
                onChange={(e) => setNote(e.target.value)}
                placeholder="Ej. regresa tras resolver su situación económica"
              />
            </div>
            <DialogFooter className="gap-2">
              <Button variant="outline" onClick={() => setStep(1)}>
                Atrás
              </Button>
              <Button className="font-bold" disabled={apply.isPending} onClick={() => apply.mutate()}>
                {apply.isPending ? "Registrando…" : "Confirmar reingreso"}
              </Button>
            </DialogFooter>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}

function GroupOption({
  selected,
  onSelect,
  title,
  hint,
  badge,
}: {
  selected: boolean;
  onSelect: () => void;
  title: string;
  hint: string;
  badge?: string;
}) {
  return (
    <button
      type="button"
      onClick={onSelect}
      className={cn(
        "flex items-center justify-between rounded-md border p-3 text-left transition-colors",
        selected ? "border-primary bg-primary/5" : "hover:bg-muted",
      )}
    >
      <span>
        <span className="block font-semibold">{title}</span>
        <span className="text-muted-foreground">{hint}</span>
      </span>
      {badge && <Badge>{badge}</Badge>}
    </button>
  );
}
