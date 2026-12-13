// Ficha del alumno «de un vistazo»: the header (photo, name, estatus, the five
// indicadores and «Más acciones»), «Este cuatrimestre» and «Familiares».
import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import {
  Camera as CameraIcon,
  ChevronDown,
  PauseCircle,
  PlayCircle,
  Plus,
  Trash2,
} from "lucide-react";
import { api, ApiError } from "@/api/client";
import { queryKeys } from "@/api/query-keys";
import type { Campus, Student, UserPublic } from "@/api/types";
import { formatMoney } from "@/lib/format";
import { can } from "@/lib/teacher";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { StudentAvatar } from "@/components/student-avatar";
import { StudentPhotoDialog } from "@/components/student-photo-dialog";
import { StudentStatusBadge } from "@/components/student-status-badge";
import { LeaveWizard, ReturnWizard } from "@/components/leave-wizards";

export interface StudentOverview {
  program: string | null;
  plan_label: string | null;
  group: { code: string; period_number: number; term_name: string } | null;
  progress: {
    total_subjects: number;
    passed_subjects: number;
    gpa?: number | null;
  } | null;
  in_course: {
    code: string;
    name: string;
    group_code: string;
    term_name: string;
    sessions: number;
    attendance_pct: number;
    min_attendance_pct: number;
    at_risk: boolean;
  }[];
  attendance_pct: number | null;
  at_risk: number;
  money: { balance: number; overdue_balance: number; next_due_date?: string | null } | null;
}

export function useStudentOverview(studentId: string) {
  return useQuery({
    queryKey: ["student-overview", studentId],
    queryFn: () => api<StudentOverview>(`/students/${studentId}/overview`),
  });
}

/** What «Más acciones» can ask the tabs to open. */
export type FichaAction =
  | "rvoe"
  | "reconocer"
  | "imprimir"
  | "pago"
  | "cargo"
  | "plan_pagos"
  | "beca"
  | "emitir"
  | "subir";

export const ACTION_TAB: Record<FichaAction, string> = {
  rvoe: "academico",
  reconocer: "academico",
  imprimir: "academico",
  pago: "cuenta",
  cargo: "cuenta",
  plan_pagos: "cuenta",
  beca: "cuenta",
  emitir: "expediente",
  subir: "expediente",
};

function Indicator({
  label,
  children,
  hint,
  tone,
  onClick,
}: {
  label: string;
  children: React.ReactNode;
  hint?: React.ReactNode;
  tone?: "danger" | "warning";
  onClick?: () => void;
}) {
  const Tag = onClick ? "button" : "div";
  return (
    <Tag
      type={onClick ? "button" : undefined}
      onClick={onClick}
      className={cn(
        "min-w-0 p-5 text-left",
        tone === "danger" && "bg-red-50/70 dark:bg-red-950/20",
        onClick && "transition-colors hover:bg-muted/60",
      )}
    >
      <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">{label}</p>
      <div
        className={cn(
          "mt-1 truncate text-2xl font-extrabold",
          tone === "danger" && "text-destructive",
        )}
        data-numeric
      >
        {children}
      </div>
      {hint && (
        <div
          className={cn(
            "mt-1 text-xs text-muted-foreground",
            tone === "danger" && "font-semibold text-destructive",
            tone === "warning" && "font-semibold text-amber-600 dark:text-amber-400",
          )}
        >
          {hint}
        </div>
      )}
    </Tag>
  );
}

export function StudentHeader({
  student,
  onAction,
  onGoTab,
}: {
  student: Student;
  onAction: (action: FichaAction) => void;
  onGoTab: (tab: string) => void;
}) {
  const [photoOpen, setPhotoOpen] = useState(false);
  const [photoVersion, setPhotoVersion] = useState(0);
  const [leaveOpen, setLeaveOpen] = useState(false);
  const [returnOpen, setReturnOpen] = useState(false);
  const { data: me } = useQuery({
    queryKey: queryKeys.me,
    queryFn: () => api<UserPublic>("/auth/me"),
  });
  const { data: campuses } = useQuery({
    queryKey: queryKeys.campuses,
    queryFn: () => api<Campus[]>("/catalog/campuses"),
  });
  const { data: overview } = useStudentOverview(student.id);

  const mayEdit = can(me, "alumnos.editar");
  const onLeave = student.status === "baja_temporal" || student.status === "baja_definitiva";
  const campusName = campuses?.find((c) => c.id === student.campus_id)?.name ?? "—";
  const progress = overview?.progress;
  const pct =
    progress && progress.total_subjects
      ? Math.round((progress.passed_subjects / progress.total_subjects) * 100)
      : 0;

  // «Más acciones», grouped, only what this role may do
  type Item = [FichaAction, string];
  const groups: { title: string; items: Item[] }[] = [
    {
      title: "Académico",
      items: [
        ...(can(me, "kardex_corregir") ? [["reconocer", "Reconocer estudios previos"] as [FichaAction, string]] : []),
        ...(can(me, "rvoe_cambio") ? [["rvoe", "Cambio de RVOE"] as [FichaAction, string]] : []),
        ["imprimir", "Imprimir kárdex"] as Item,
      ],
    },
    {
      title: "Pagos",
      items: can(me, "tesoreria.editar")
        ? ([
            ["pago", "Registrar pago"],
            ["cargo", "Nuevo cargo"],
            ["plan_pagos", "Plan de pagos"],
            ["beca", "Solicitar beca"],
          ] as Item[])
        : [],
    },
    {
      title: "Documentos",
      items: mayEdit
        ? ([
            ["emitir", "Emitir constancia o certificado"],
            ["subir", "Subir documento"],
          ] as Item[])
        : [],
    },
  ].filter((g) => g.items.length > 0);

  return (
    <Card className="gap-0 overflow-visible rounded-2xl border py-0">
      <div className="h-2 rounded-t-2xl bg-primary" />
      <CardContent className="flex flex-wrap items-center gap-6 p-6 pt-4">
        <div className="relative shrink-0">
          <StudentAvatar
            studentId={student.id}
            name={student.full_name}
            hasPhoto={student.has_photo || photoVersion > 0}
            version={photoVersion}
            className="size-24 text-3xl ring-4 ring-primary/40"
          />
          {mayEdit && (
            <button
              type="button"
              onClick={() => setPhotoOpen(true)}
              aria-label="Capturar fotografía"
              title="Capturar fotografía"
              className="absolute -bottom-1 -right-1 flex size-8 items-center justify-center rounded-full border bg-background transition-colors hover:bg-muted"
            >
              <CameraIcon className="size-4" />
            </button>
          )}
        </div>
        <div className="min-w-0 flex-1 space-y-2">
          <div className="flex flex-wrap items-center gap-3">
            <h1 className="break-words text-4xl leading-none md:text-5xl">{student.full_name}</h1>
            <StudentStatusBadge status={student.status} />
          </div>
          <p className="text-sm text-muted-foreground">
            Matrícula{" "}
            <span data-numeric className="text-base font-bold text-foreground">
              {student.enrollment_number}
            </span>
            {" · "}
            No. de control{" "}
            {student.control_number ? (
              <span data-numeric className="font-bold text-foreground">
                {student.control_number}
              </span>
            ) : (
              <span className="italic">sin capturar</span>
            )}
            {" · "}
            {campusName}
            {overview?.program && ` · ${overview.program}`}
            {overview?.plan_label && ` · ${overview.plan_label}`}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2 self-start">
          {mayEdit && student.status === "activo" && (
            <Button variant="outline" onClick={() => setLeaveOpen(true)}>
              <PauseCircle className="size-4" /> Dar de baja
            </Button>
          )}
          {mayEdit && onLeave && (
            <Button className="font-bold" onClick={() => setReturnOpen(true)}>
              <PlayCircle className="size-4" /> Reingresar
            </Button>
          )}
          {groups.length > 0 && (
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button className="bg-foreground font-semibold text-background hover:bg-foreground/90">
                  Más acciones <ChevronDown className="size-4" />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="w-64">
                {groups.map((g, i) => (
                  <div key={g.title}>
                    {i > 0 && <DropdownMenuSeparator />}
                    <DropdownMenuLabel className="text-[11px] uppercase tracking-widest text-muted-foreground">
                      {g.title}
                    </DropdownMenuLabel>
                    {g.items.map(([action, label]) => (
                      <DropdownMenuItem key={action} onSelect={() => onAction(action)}>
                        {label}
                      </DropdownMenuItem>
                    ))}
                  </div>
                ))}
              </DropdownMenuContent>
            </DropdownMenu>
          )}
        </div>
      </CardContent>

      <div
        className={cn(
          "grid grid-cols-2 divide-x divide-y border-t sm:divide-y-0",
          overview?.money ? "md:grid-cols-5" : "md:grid-cols-4",
        )}
      >
        {!overview ? (
          <div className="col-span-full p-5">
            <Skeleton className="h-12 w-full" />
          </div>
        ) : (
          <>
            <Indicator
              label="Grupo"
              hint={
                overview.group
                  ? `${overview.group.period_number}.º cuatrimestre · ${overview.group.term_name}`
                  : "Sin grupo actual"
              }
            >
              {overview.group?.code ?? "—"}
            </Indicator>
            <Indicator
              label="Avance"
              hint={
                <>
                  <span className="mb-1 block h-2 rounded-full bg-muted">
                    <span className="block h-2 rounded-full bg-primary" style={{ width: `${pct}%` }} />
                  </span>
                  {progress
                    ? `${progress.passed_subjects} de ${progress.total_subjects} materias`
                    : "Sin plan"}
                </>
              }
            >
              {pct}
              <span className="text-base">%</span>
            </Indicator>
            <Indicator label="Promedio" hint="General del plan">
              {progress?.gpa != null ? progress.gpa.toFixed(1) : "—"}
            </Indicator>
            <Indicator
              label="Asistencia"
              tone={overview.at_risk ? "warning" : undefined}
              hint={
                overview.at_risk
                  ? `${overview.at_risk} materia${overview.at_risk === 1 ? "" : "s"} en riesgo`
                  : overview.attendance_pct == null
                    ? "Sin clases registradas"
                    : "Este cuatrimestre"
              }
              onClick={() => onGoTab("asistencia")}
            >
              {overview.attendance_pct == null ? "—" : Math.round(overview.attendance_pct)}
              {overview.attendance_pct != null && <span className="text-base">%</span>}
            </Indicator>
            {overview.money && (
              <Indicator
                label="Saldo"
                tone={overview.money.overdue_balance > 0 ? "danger" : undefined}
                hint={
                  overview.money.overdue_balance > 0
                    ? `${formatMoney(overview.money.overdue_balance)} vencido · Ver pagos ›`
                    : overview.money.balance > 0
                      ? "Al corriente · Ver pagos ›"
                      : "Sin saldo pendiente"
                }
                onClick={() => onGoTab("cuenta")}
              >
                {formatMoney(overview.money.balance)}
              </Indicator>
            )}
          </>
        )}
      </div>

      <LeaveWizard student={student} open={leaveOpen} onOpenChange={setLeaveOpen} />
      <ReturnWizard student={student} open={returnOpen} onOpenChange={setReturnOpen} />
      <StudentPhotoDialog
        open={photoOpen}
        onOpenChange={setPhotoOpen}
        student={student}
        onSaved={() => setPhotoVersion(Date.now())}
      />
    </Card>
  );
}

// --- Este cuatrimestre --------------------------------------------------------

export function ThisTermCard({ studentId }: { studentId: string }) {
  const { data: overview, isLoading } = useStudentOverview(studentId);
  const term = overview?.in_course[0]?.term_name ?? overview?.group?.term_name;
  return (
    <Card className="gap-0 rounded-2xl py-0">
      <CardContent className="space-y-3 p-6">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-lg font-extrabold">Este cuatrimestre</h2>
          {term && (
            <span className="text-xs text-muted-foreground">
              {term}
              {overview?.group && ` · ${overview.group.code}`}
            </span>
          )}
        </div>
        {isLoading || !overview ? (
          <Skeleton className="h-24 w-full" />
        ) : overview.in_course.length === 0 ? (
          <p className="text-sm text-muted-foreground">No tiene materias en curso.</p>
        ) : (
          <ul className="divide-y">
            {overview.in_course.map((s) => {
              const noClasses = s.sessions === 0;
              const low = !noClasses && s.attendance_pct < s.min_attendance_pct;
              return (
                <li key={`${s.group_code}-${s.code}`} className="flex flex-wrap items-center gap-x-4 gap-y-1 py-3">
                  <span className="w-16 text-xs font-bold text-muted-foreground" data-numeric>
                    {s.code}
                  </span>
                  <span className="min-w-40 flex-1 font-semibold">
                    {s.name}
                    {s.group_code !== overview.group?.code && (
                      <span className="ml-2 text-xs font-normal text-muted-foreground">
                        con {s.group_code}
                      </span>
                    )}
                  </span>
                  <span className="w-28">
                    <span className="block h-1.5 rounded-full bg-muted">
                      <span
                        className={cn(
                          "block h-1.5 rounded-full",
                          noClasses ? "bg-muted" : low ? "bg-amber-500" : "bg-emerald-500",
                        )}
                        style={{ width: `${noClasses ? 0 : Math.min(s.attendance_pct, 100)}%` }}
                      />
                    </span>
                  </span>
                  <span
                    className={cn(
                      "w-12 text-right text-sm font-bold",
                      low && "text-amber-600 dark:text-amber-400",
                    )}
                    data-numeric
                  >
                    {noClasses ? "—" : `${Math.round(s.attendance_pct)}%`}
                  </span>
                  <span
                    className={cn(
                      "rounded-full px-2.5 py-0.5 text-xs font-semibold",
                      s.at_risk
                        ? "bg-amber-50 text-amber-700 dark:bg-amber-950/40 dark:text-amber-300"
                        : "bg-muted",
                    )}
                  >
                    {s.at_risk ? "En riesgo" : "En curso"}
                  </span>
                </li>
              );
            })}
          </ul>
        )}
      </CardContent>
    </Card>
  );
}

// --- Familiares ---------------------------------------------------------------

interface Relative {
  id: string;
  name: string;
  relationship: string;
  phone: string | null;
}

const RELATIONSHIPS = ["madre", "padre", "tutor", "cónyuge", "hermano(a)", "otro"];

function initials(name: string) {
  return name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0]?.toUpperCase())
    .join("");
}

export function RelativesCard({ studentId }: { studentId: string }) {
  const queryClient = useQueryClient();
  const key = ["student-relatives", studentId];
  const { data: me } = useQuery({
    queryKey: queryKeys.me,
    queryFn: () => api<UserPublic>("/auth/me"),
  });
  const mayEdit = can(me, "alumnos.editar");
  const { data: relatives, isLoading } = useQuery({
    queryKey: key,
    queryFn: () => api<Relative[]>(`/students/${studentId}/relatives`),
  });
  const [adding, setAdding] = useState(false);
  const [form, setForm] = useState({ name: "", relationship: "madre", phone: "" });

  const add = useMutation({
    mutationFn: () =>
      api<Relative>(`/students/${studentId}/relatives`, {
        method: "POST",
        body: JSON.stringify({ ...form, phone: form.phone || null }),
      }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: key });
      setAdding(false);
      setForm({ name: "", relationship: "madre", phone: "" });
      toast.success("Familiar agregado");
    },
    onError: (e) => toast.error(e instanceof ApiError ? e.message : "No se pudo agregar"),
  });
  const remove = useMutation({
    mutationFn: (id: string) =>
      api(`/students/${studentId}/relatives/${id}`, { method: "DELETE" }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: key });
      toast.success("Familiar eliminado");
    },
    onError: (e) => toast.error(e instanceof ApiError ? e.message : "No se pudo eliminar"),
  });

  return (
    <Card className="gap-0 rounded-2xl py-0">
      <CardContent className="space-y-4 p-6">
        <div className="flex items-center justify-between">
          <h2 className="text-lg font-extrabold">Familiares</h2>
          {mayEdit && !adding && (
            <Button variant="outline" size="sm" onClick={() => setAdding(true)}>
              <Plus className="size-4" /> Agregar
            </Button>
          )}
        </div>
        {isLoading ? (
          <Skeleton className="h-12 w-full" />
        ) : (relatives ?? []).length === 0 && !adding ? (
          <p className="text-sm text-muted-foreground">Sin familiares registrados.</p>
        ) : (
          <ul className="space-y-3 text-sm">
            {relatives?.map((r, i) => (
              <li key={r.id} className="flex items-center gap-3">
                <span
                  className={cn(
                    "flex size-9 shrink-0 items-center justify-center rounded-full font-bold",
                    i === 0 ? "bg-primary/40" : "bg-muted",
                  )}
                >
                  {initials(r.name)}
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate font-semibold">{r.name}</span>
                  <span className="text-muted-foreground">
                    {r.relationship.charAt(0).toUpperCase() + r.relationship.slice(1)}
                    {r.phone && ` · ${r.phone}`}
                  </span>
                </span>
                {mayEdit && (
                  <Button
                    variant="ghost"
                    size="icon-sm"
                    aria-label={`Quitar a ${r.name}`}
                    onClick={() => remove.mutate(r.id)}
                  >
                    <Trash2 className="size-4" />
                  </Button>
                )}
              </li>
            ))}
          </ul>
        )}
        {adding && (
          <form
            className="grid gap-2"
            onSubmit={(e) => {
              e.preventDefault();
              add.mutate();
            }}
          >
            <Input
              required
              placeholder="Nombre completo"
              value={form.name}
              onChange={(e) => setForm({ ...form, name: e.target.value })}
            />
            <div className="grid grid-cols-2 gap-2">
              <select
                className="h-9 rounded-md border bg-background px-2 text-sm"
                value={form.relationship}
                onChange={(e) => setForm({ ...form, relationship: e.target.value })}
                aria-label="Parentesco"
              >
                {RELATIONSHIPS.map((r) => (
                  <option key={r} value={r}>
                    {r.charAt(0).toUpperCase() + r.slice(1)}
                  </option>
                ))}
              </select>
              <Input
                placeholder="Teléfono"
                value={form.phone}
                onChange={(e) => setForm({ ...form, phone: e.target.value })}
              />
            </div>
            <div className="flex justify-end gap-2">
              <Button type="button" variant="outline" size="sm" onClick={() => setAdding(false)}>
                Cancelar
              </Button>
              <Button type="submit" size="sm" className="font-bold" disabled={add.isPending}>
                Guardar
              </Button>
            </div>
          </form>
        )}
      </CardContent>
    </Card>
  );
}
