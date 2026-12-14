// Grupos · «Importar del calendario»: el ciclo y el plantel se eligen aquí, y los grupos
// del calendario se separan en listos, a los que les falta algo (con el botón que lo
// resuelve) y ya importados. Scholar solo lee del calendario: allá no cambia nada.
import { useEffect, useMemo, useState } from "react";
import { Link } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { ArrowRight, CalendarDays, Download } from "lucide-react";
import { api, ApiError } from "@/api/client";
import { queryKeys } from "@/api/query-keys";
import type { CalendarGroupsPreview, Term } from "@/api/types";
import { ALL_CAMPUSES, useCampus } from "@/lib/campus-context";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Skeleton } from "@/components/ui/skeleton";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Allowed, EDIT, useAllowed } from "@/components/allowed";

type Row = CalendarGroupsPreview["groups"][number];

interface Choice {
  selected: boolean;
  code: string;
  plan: string;
  period: string;
}

const ALL = "__all__";
const NO_CAMPUS = "__sin_plantel__";
const errorText = (e: unknown, fallback: string) => (e instanceof ApiError ? e.message : fallback);

export function ImportCalendarGroupsButton({ termId }: { termId: string | null }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Allowed any={EDIT.grupos}>
        <Button variant="outline" onClick={() => setOpen(true)}>
          <CalendarDays className="size-4" /> Importar del calendario
        </Button>
      </Allowed>
      {open && <ImportGroupsDialog initialTermId={termId} onClose={() => setOpen(false)} />}
    </>
  );
}

function ImportGroupsDialog({ initialTermId, onClose }: { initialTermId: string | null; onClose: () => void }) {
  const queryClient = useQueryClient();
  const { campusId: headerCampus } = useCampus();

  // only the cycles that came from the calendar have calendar groups
  const { data: terms } = useQuery({
    queryKey: queryKeys.terms,
    queryFn: () => api<Term[]>("/catalog/terms"),
  });
  const calendarTerms = useMemo(
    () =>
      (terms ?? [])
        .filter((t) => t.calendar_term_id)
        .sort((a, b) => b.start_date.localeCompare(a.start_date)),
    [terms],
  );
  const [termId, setTermId] = useState<string | null>(null);
  const shownTermId =
    termId ??
    calendarTerms.find((t) => t.id === initialTermId)?.id ??
    calendarTerms[0]?.id ??
    null;

  const [choices, setChoices] = useState<Record<string, Choice>>({});
  const { data, isLoading, error } = useQuery({
    queryKey: ["calendar-groups-preview", shownTermId],
    queryFn: () => api<CalendarGroupsPreview>(`/catalog/terms/${shownTermId}/calendar-groups/preview`),
    enabled: !!shownTermId,
    gcTime: 0,
    retry: false,
  });
  // a group that becomes ready (e.g. after importing its carrera) starts checked
  useEffect(() => {
    if (!data) return;
    setChoices((prev) => {
      const next: Record<string, Choice> = {};
      for (const g of data.groups.filter((g) => g.status === "nuevo")) {
        next[g.calendar_group_id] = prev[g.calendar_group_id] ?? {
          selected: true,
          code: g.code,
          plan: g.plans[0]?.plan_version_id ?? "",
          period: g.suggested_period ? String(g.suggested_period) : "",
        };
      }
      return next;
    });
  }, [data]);

  // planteles present in this cycle; the header's plantel is the default
  const campuses = useMemo(() => {
    const seen = new Map<string, string>();
    for (const g of data?.groups ?? []) seen.set(g.campus_id ?? NO_CAMPUS, g.campus ?? "Sin plantel en Scholar");
    return [...seen].sort((a, b) => a[1].localeCompare(b[1]));
  }, [data]);
  const [campus, setCampus] = useState<string | null>(null);
  const shownCampus =
    campus ?? (headerCampus !== ALL_CAMPUSES && campuses.some(([id]) => id === headerCampus) ? headerCampus : ALL);
  const rows = (data?.groups ?? []).filter(
    (g) => shownCampus === ALL || (g.campus_id ?? NO_CAMPUS) === shownCampus,
  );
  const ready = rows.filter((g) => g.status === "nuevo");
  const blocked = rows.filter((g) => g.status === "sin_carrera" || g.status === "sin_plan");
  const imported = rows.filter((g) => g.status === "importado");

  const set = (id: string, patch: Partial<Choice>) =>
    setChoices((prev) => ({ ...prev, [id]: { ...prev[id], ...patch } }));
  const chosen = ready
    .map((g) => [g.calendar_group_id, choices[g.calendar_group_id]] as const)
    .filter(([, c]) => c?.selected);
  const incomplete = chosen.some(([, c]) => !c.plan || !c.period || !c.code.trim());

  const run = useMutation({
    mutationFn: () =>
      api<{ created: string[]; skipped: { code: string; reason: string }[] }>(
        `/catalog/terms/${shownTermId}/calendar-groups/import`,
        {
          method: "POST",
          body: JSON.stringify({
            items: chosen.map(([id, c]) => ({
              calendar_group_id: id,
              plan_version_id: c.plan,
              period_number: Number(c.period),
              code: c.code.trim(),
            })),
          }),
        },
      ),
    onSuccess: (r) => {
      queryClient.invalidateQueries({ queryKey: ["groups"] });
      queryClient.invalidateQueries({ queryKey: ["calendar-groups-preview"] });
      toast.success(`${r.created.length} grupos importados`);
      for (const s of r.skipped) toast.warning(`${s.code}: ${s.reason}`, { duration: 10000 });
    },
    onError: (e) => toast.error(errorText(e, "No se pudo importar")),
  });

  return (
    <Dialog open onOpenChange={(v) => !v && onClose()}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-5xl">
        <DialogHeader>
          <DialogTitle>Importar grupos del calendario</DialogTitle>
          <DialogDescription>
            Cada grupo necesita en Scholar un plan de estudios de su carrera (del RVOE) y su
            cuatrimestre. Ya importado, se le agregan materias y alumnos como a cualquier grupo.
            El calendario no cambia.
          </DialogDescription>
        </DialogHeader>

        {terms && calendarTerms.length === 0 ? (
          <p className="py-6 text-center text-sm text-muted-foreground">
            Ningún ciclo escolar viene del calendario todavía.{" "}
            <Link to="/periodos" className="font-semibold underline">
              Impórtalo en Ciclos escolares
            </Link>{" "}
            y vuelve aquí.
          </p>
        ) : (
          <div className="flex flex-wrap items-end gap-4">
            <div className="grid gap-1.5">
              <Label htmlFor="cal-term">Ciclo del calendario</Label>
              <Select
                value={shownTermId ?? ""}
                onValueChange={(v) => {
                  setTermId(v);
                  setCampus(null);
                }}
              >
                <SelectTrigger id="cal-term" className="w-64">
                  <SelectValue placeholder="Ciclo" />
                </SelectTrigger>
                <SelectContent>
                  {calendarTerms.map((t) => (
                    <SelectItem key={t.id} value={t.id}>
                      {t.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="grid gap-1.5">
              <Label htmlFor="cal-campus">Plantel</Label>
              <Select value={shownCampus} onValueChange={setCampus} disabled={!data}>
                <SelectTrigger id="cal-campus" className="w-64">
                  <SelectValue placeholder="Plantel" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value={ALL}>Todos los planteles</SelectItem>
                  {campuses.map(([id, name]) => (
                    <SelectItem key={id} value={id}>
                      {name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            {data && (
              <p className="ml-auto text-sm text-muted-foreground">
                {rows.length} grupos en el calendario · {ready.length} listos · {blocked.length} con
                pendiente · {imported.length} ya importados
              </p>
            )}
          </div>
        )}

        {isLoading && <Skeleton className="h-40 w-full" />}
        {error && (
          <p className="py-6 text-center text-sm text-muted-foreground">
            {error instanceof ApiError && error.status < 500
              ? error.message
              : "Integración con el calendario no disponible"}
          </p>
        )}

        {data && (
          <div className="space-y-6">
            <ReadySection rows={ready} choices={choices} set={set} />
            <BlockedSection rows={blocked} onLeave={onClose} />
            <ImportedSection rows={imported} />
          </div>
        )}

        <DialogFooter>
          {incomplete && (
            <span className="mr-auto self-center text-sm text-destructive">
              Falta el plan o el cuatrimestre en algún grupo marcado
            </span>
          )}
          <Button variant="outline" onClick={onClose}>
            Cerrar
          </Button>
          <Button
            className="font-bold"
            disabled={run.isPending || chosen.length === 0 || incomplete}
            onClick={() => run.mutate()}
          >
            {run.isPending ? "Importando…" : `Importar ${chosen.length} grupos`}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function SectionTitle({ children, count }: { children: React.ReactNode; count: number }) {
  return (
    <h3 className="mb-2 flex items-center gap-2 text-sm font-bold">
      {children}
      <Badge variant="secondary" data-numeric>
        {count}
      </Badge>
    </h3>
  );
}

// --- Listos: plan y cuatrimestre por confirmar ---------------------------------------

function ReadySection({
  rows,
  choices,
  set,
}: {
  rows: Row[];
  choices: Record<string, Choice>;
  set: (id: string, patch: Partial<Choice>) => void;
}) {
  return (
    <section>
      <SectionTitle count={rows.length}>Listos para importar</SectionTitle>
      {rows.length === 0 ? (
        <p className="text-sm text-muted-foreground">
          Ningún grupo listo. Revisa abajo qué les falta.
        </p>
      ) : (
        <div className="overflow-x-auto rounded-md border">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead className="w-8" />
                <TableHead>Grupo</TableHead>
                <TableHead>Carrera</TableHead>
                <TableHead className="w-80">Plan de estudios</TableHead>
                <TableHead className="w-28">Cuatrimestre</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {rows.map((g) => {
                const c = choices[g.calendar_group_id];
                if (!c) return null;
                return (
                  <TableRow key={g.calendar_group_id}>
                    <TableCell>
                      <Checkbox
                        aria-label={`Importar ${g.code}`}
                        checked={c.selected}
                        onCheckedChange={(v) => set(g.calendar_group_id, { selected: v === true })}
                      />
                    </TableCell>
                    <TableCell>
                      <Input
                        className="h-8 w-28"
                        aria-label={`Código de ${g.code}`}
                        value={c.code}
                        onChange={(e) => set(g.calendar_group_id, { code: e.target.value })}
                      />
                    </TableCell>
                    <TableCell>
                      {g.program}
                      <span className="block text-xs text-muted-foreground">{g.campus}</span>
                    </TableCell>
                    <TableCell>
                      <Select value={c.plan} onValueChange={(v) => set(g.calendar_group_id, { plan: v })}>
                        <SelectTrigger className="h-8 w-full" aria-label={`Plan de ${g.code}`}>
                          <SelectValue placeholder="Elige el plan" />
                        </SelectTrigger>
                        <SelectContent>
                          {g.plans.map((p) => (
                            <SelectItem key={p.plan_version_id} value={p.plan_version_id}>
                              {p.label}
                              {p.operable ? "" : " (RVOE no vigente)"}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </TableCell>
                    <TableCell>
                      <Input
                        className="h-8 w-20"
                        type="number"
                        min={1}
                        max={20}
                        placeholder="?"
                        aria-label={`Cuatrimestre de ${g.code}`}
                        value={c.period}
                        onChange={(e) => set(g.calendar_group_id, { period: e.target.value })}
                      />
                    </TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        </div>
      )}
    </section>
  );
}

// --- Con pendiente: uno por carrera, con el botón que lo resuelve ---------------------

interface Pending {
  key: string;
  program: string | null;
  campus: string | null;
  action: Row["action"];
  reason: string | null;
  programId: string | null;
  calendarProgramId: string | null;
  codes: string[];
}

function BlockedSection({ rows, onLeave }: { rows: Row[]; onLeave: () => void }) {
  const pending = useMemo(() => {
    const byKey = new Map<string, Pending>();
    for (const g of rows) {
      const key = `${g.action}|${g.program ?? g.code}|${g.campus ?? ""}`;
      const entry = byKey.get(key) ?? {
        key,
        program: g.program,
        campus: g.campus,
        action: g.action,
        reason: g.reason,
        programId: g.program_id,
        calendarProgramId: g.calendar_program_id,
        codes: [],
      };
      entry.codes.push(g.code);
      byKey.set(key, entry);
    }
    return [...byKey.values()].sort((a, b) => (a.program ?? "~").localeCompare(b.program ?? "~"));
  }, [rows]);

  if (rows.length === 0) return null;
  return (
    <section>
      <SectionTitle count={rows.length}>Les falta algo en Scholar</SectionTitle>
      <div className="overflow-x-auto rounded-md border">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Carrera</TableHead>
              <TableHead>Grupos</TableHead>
              <TableHead>Qué falta</TableHead>
              <TableHead className="w-64" />
            </TableRow>
          </TableHeader>
          <TableBody>
            {pending.map((p) => (
              <TableRow key={p.key}>
                <TableCell className="font-semibold">
                  {p.program ?? "—"}
                  {p.campus && <span className="block text-xs font-normal text-muted-foreground">{p.campus}</span>}
                </TableCell>
                <TableCell className="max-w-56 text-sm whitespace-normal" data-numeric>
                  {p.codes.join(", ")}
                </TableCell>
                <TableCell className="text-sm whitespace-normal">{p.reason}</TableCell>
                <TableCell className="text-right">
                  <FixButton pending={p} onLeave={onLeave} />
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>
    </section>
  );
}

function FixButton({ pending, onLeave }: { pending: Pending; onLeave: () => void }) {
  const queryClient = useQueryClient();
  const allowed = useAllowed();
  const importProgram = useMutation({
    mutationFn: () =>
      api<{ created: string[]; linked: string[]; skipped: { name: string; reason: string }[] }>(
        "/catalog/programs/import-calendar",
        { method: "POST", body: JSON.stringify({ calendar_program_ids: [pending.calendarProgramId] }) },
      ),
    onSuccess: (r) => {
      queryClient.invalidateQueries({ queryKey: queryKeys.programs });
      queryClient.invalidateQueries({ queryKey: ["calendar-groups-preview"] });
      if (r.skipped.length) toast.warning(`${r.skipped[0].name}: ${r.skipped[0].reason}`, { duration: 10000 });
      else toast.success(`Carrera ${pending.program ?? ""} importada: ahora captura su RVOE y plan`);
    },
    onError: (e) => toast.error(errorText(e, "No se pudo importar la carrera")),
  });

  if (pending.action === "importar_carrera") {
    return allowed(EDIT.programas) ? (
      <Button size="sm" variant="outline" disabled={importProgram.isPending} onClick={() => importProgram.mutate()}>
        <Download className="size-4" /> {importProgram.isPending ? "Importando…" : "Importar la carrera"}
      </Button>
    ) : (
      <span className="text-xs text-muted-foreground">Pídelo a quien edita Carreras</span>
    );
  }
  if (pending.action === "capturar_plan" && pending.programId) {
    return (
      <Button size="sm" variant="outline" asChild>
        <Link to="/programas" search={{ programId: pending.programId }} onClick={onLeave}>
          Capturar RVOE y plan <ArrowRight className="size-4" />
        </Link>
      </Button>
    );
  }
  if (pending.action === "sincronizar_planteles") {
    return (
      <Button size="sm" variant="outline" asChild>
        <Link to="/planteles" onClick={onLeave}>
          Ir a Planteles <ArrowRight className="size-4" />
        </Link>
      </Button>
    );
  }
  return <span className="text-xs text-muted-foreground">Se corrige en el calendario</span>;
}

// --- Ya importados ----------------------------------------------------------------------

function ImportedSection({ rows }: { rows: Row[] }) {
  if (rows.length === 0) return null;
  return (
    <section>
      <SectionTitle count={rows.length}>Ya importados</SectionTitle>
      <p className="text-sm text-muted-foreground" data-numeric>
        {rows
          .map((g) => (g.group_code && g.group_code !== g.code ? `${g.code} → ${g.group_code}` : g.code))
          .join(", ")}
      </p>
      <p className="mt-1 text-xs text-muted-foreground">
        Están en la lista de grupos de este ciclo: ábrelos ahí para agregar materias o inscribir alumnos.
      </p>
    </section>
  );
}
