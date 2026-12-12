// Reporte de matrícula: activos, dados de baja, inscritos en un ciclo y por estatus.
// The server returns one row per student; nivel/carrera/cuatrimestre/grupo filter on
// screen (their options are only what the list has) and go to the server for the
// Excel, so the file is the same list you see.
import { useMemo, useState } from "react";
import { Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { toast } from "sonner";
import { Download, Search, Users } from "lucide-react";
import { api, apiDownload } from "@/api/client";
import type { Group, StudentStatus, Term } from "@/api/types";
import { formatDate, STUDENT_STATUS_LABELS } from "@/lib/format";
import { useLevelLabel } from "@/lib/levels";
import { useCampus } from "@/lib/campus-context";
import { useDebouncedValue } from "@/lib/use-debounced";
import { DateRangeFilter, presetRange, type DateRange } from "@/components/date-range-filter";
import { Paginator, usePaged } from "@/components/paginator";
import { EmptyState } from "@/components/empty-state";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Skeleton } from "@/components/ui/skeleton";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";

type View = "activos" | "bajas" | "inscritos" | "estatus";
const ALL = "__all__";

interface MatriculaRow {
  student_id: string;
  enrollment_number: string;
  control_number: string | null;
  full_name: string;
  curp: string;
  sex: "F" | "M" | null;
  age: number | null;
  campus: string;
  level: string | null;
  program_id: string | null;
  program: string | null;
  period_number: number | null;
  group_id: string | null;
  group: string | null;
  term: string | null;
  status: StudentStatus;
  // inscritos
  kind?: "nuevo_ingreso" | "reinscripcion";
  enrollment_status?: "activa" | "baja";
  // bajas
  leave_date?: string;
  leave_kind?: StudentStatus;
  reason?: string;
  actor?: string;
}

const VIEW_HINTS: Record<View, string> = {
  activos: "Los alumnos que están cursando, con el grupo en el que están.",
  bajas: "Cada baja temporal o definitiva registrada en las fechas que elijas, con su motivo.",
  inscritos:
    "Todos los que tuvieron grupo en el ciclo, aunque después se hayan dado de baja.",
  estatus: "Los alumnos en el estatus que elijas; los que ya no cursan muestran su último grupo.",
};

const norm = (s: string) =>
  s
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase();

/** The ciclo in course today, else the most recent one. */
function defaultTerm(terms: Term[]): string {
  const today = new Date().toLocaleDateString("sv-SE");
  const sorted = [...terms].sort((a, b) => b.start_date.localeCompare(a.start_date));
  return (
    sorted.find((t) => t.start_date <= today && today <= t.end_date)?.id ?? sorted[0]?.id ?? ""
  );
}

export function MatriculaReport() {
  const levelLabel = useLevelLabel();
  const { campusId } = useCampus();
  const [view, setView] = useState<View>("activos");
  const [status, setStatus] = useState<string>("baja_definitiva");
  const [range, setRange] = useState<DateRange>(() => presetRange("mes"));
  const [termChoice, setTermChoice] = useState("");
  const [level, setLevel] = useState(ALL);
  const [program, setProgram] = useState(ALL);
  const [period, setPeriod] = useState(ALL);
  const [group, setGroup] = useState(ALL);
  const [search, setSearch] = useState("");
  const q = useDebouncedValue(search);
  const [downloading, setDownloading] = useState(false);

  const { data: terms } = useQuery({
    queryKey: ["terms"],
    queryFn: () => api<Term[]>("/catalog/terms"),
  });
  // only ciclos that have groups: one without them has nobody enrolled
  const { data: allGroups } = useQuery({
    queryKey: ["groups", "all"],
    queryFn: () => api<Group[]>("/catalog/groups"),
  });
  const sortedTerms = useMemo(() => {
    const withGroups = new Set((allGroups ?? []).map((g) => g.term_id));
    return [...(terms ?? [])]
      .filter((t) => withGroups.has(t.id))
      .sort((a, b) => b.start_date.localeCompare(a.start_date));
  }, [terms, allGroups]);
  const termId = termChoice || defaultTerm(sortedTerms);

  // what the server is asked (the list itself)
  const base = useMemo(() => {
    const p = new URLSearchParams();
    if (view === "activos") p.set("status", "activo");
    if (view === "estatus") {
      p.set("status", status === ALL ? "" : status);
    }
    if (view === "bajas") {
      p.set("view", "bajas");
      p.set("date_from", range.from);
      p.set("date_to", range.to);
    }
    if (view === "inscritos") {
      p.set("view", "inscritos");
      p.set("term_id", termId);
    }
    return p.toString();
  }, [view, status, range, termId]);

  const { data: rows, isLoading, isError, refetch } = useQuery({
    queryKey: ["reports", "matricula", base, campusId],
    queryFn: () => api<MatriculaRow[]>(`/reports/matricula?${base}`),
    enabled: view !== "inscritos" || !!termId,
  });

  // filter options: only what the list has, each narrowed by the filters before it
  const byLevel = useMemo(
    () => (rows ?? []).filter((r) => level === ALL || r.level === level),
    [rows, level],
  );
  const byProgram = useMemo(
    () => byLevel.filter((r) => program === ALL || r.program_id === program),
    [byLevel, program],
  );
  const byPeriod = useMemo(
    () => byProgram.filter((r) => period === ALL || String(r.period_number) === period),
    [byProgram, period],
  );
  const filtered = useMemo(() => {
    const words = norm(q.trim()).split(/\s+/).filter(Boolean);
    return byPeriod
      .filter((r) => group === ALL || r.group_id === group)
      .filter((r) => {
        if (!words.length) return true;
        const text = norm(
          `${r.full_name} ${r.enrollment_number} ${r.control_number ?? ""} ${r.curp}`,
        );
        return words.every((w) => text.includes(w));
      });
  }, [byPeriod, group, q]);

  const levels = uniq((rows ?? []).map((r) => r.level));
  const programs = uniqBy(byLevel, (r) => r.program_id, (r) => r.program ?? "");
  const periods = uniq(byProgram.map((r) => r.period_number)).sort((a, b) => a - b);
  const groups = uniqBy(byPeriod, (r) => r.group_id, (r) => r.group ?? "");

  const resetFilters = () => {
    setLevel(ALL);
    setProgram(ALL);
    setPeriod(ALL);
    setGroup(ALL);
  };

  const { page, pageSize, setPage, setPageSize, pageItems, total } = usePaged(filtered, [
    base,
    level,
    program,
    period,
    group,
    q,
  ]);

  async function downloadExcel() {
    const p = new URLSearchParams(base);
    if (level !== ALL) p.set("level", level);
    if (program !== ALL) p.set("program_id", program);
    if (period !== ALL) p.set("period_number", period);
    if (group !== ALL) p.set("group_id", group);
    setDownloading(true);
    try {
      await apiDownload(`/reports/matricula/excel?${p}`, `matricula-${view}.xlsx`);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "No se pudo descargar el Excel");
    } finally {
      setDownloading(false);
    }
  }

  const women = filtered.filter((r) => r.sex === "F").length;
  const men = filtered.filter((r) => r.sex === "M").length;

  return (
    <section className="space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 className="text-xl font-bold">Matrícula</h2>
          <p className="text-sm text-muted-foreground">{VIEW_HINTS[view]}</p>
        </div>
        <Button
          variant="outline"
          onClick={downloadExcel}
          disabled={downloading || !filtered.length}
        >
          <Download className="mr-2 h-4 w-4" />
          {downloading ? "Generando…" : "Descargar Excel"}
        </Button>
      </div>

      <Tabs
        value={view}
        onValueChange={(v) => {
          setView(v as View);
          resetFilters();
        }}
      >
        <TabsList>
          <TabsTrigger value="activos">Activos</TabsTrigger>
          <TabsTrigger value="bajas">Dados de baja</TabsTrigger>
          <TabsTrigger value="inscritos">Inscritos en un ciclo</TabsTrigger>
          <TabsTrigger value="estatus">Por estatus</TabsTrigger>
        </TabsList>
      </Tabs>

      <Card className="rounded-md">
        <CardContent className="flex flex-wrap items-end gap-4 p-4">
          {view === "bajas" && (
            <div className="space-y-1">
              <Label>Fechas de la baja</Label>
              <DateRangeFilter value={range} onChange={setRange} />
            </div>
          )}
          {view === "inscritos" && (
            <FilterSelect
              label="Ciclo escolar"
              value={termId}
              onChange={(v) => {
                setTermChoice(v);
                resetFilters();
              }}
              options={sortedTerms.map((t) => ({ value: t.id, label: t.name }))}
            />
          )}
          {view === "estatus" && (
            <FilterSelect
              label="Estatus"
              value={status}
              onChange={(v) => {
                setStatus(v);
                resetFilters();
              }}
              options={[
                { value: ALL, label: "Todos" },
                ...Object.entries(STUDENT_STATUS_LABELS).map(([value, label]) => ({
                  value,
                  label,
                })),
              ]}
            />
          )}
          <FilterSelect
            label="Nivel"
            value={level}
            onChange={(v) => {
              setLevel(v);
              setProgram(ALL);
              setPeriod(ALL);
              setGroup(ALL);
            }}
            options={[
              { value: ALL, label: "Todos los niveles" },
              ...levels.map((l) => ({ value: l, label: levelLabel(l) })),
            ]}
          />
          <FilterSelect
            label="Carrera"
            value={program}
            onChange={(v) => {
              setProgram(v);
              setPeriod(ALL);
              setGroup(ALL);
            }}
            options={[{ value: ALL, label: "Todas las carreras" }, ...programs]}
            wide
          />
          <FilterSelect
            label="Cuatrimestre"
            value={period}
            onChange={(v) => {
              setPeriod(v);
              setGroup(ALL);
            }}
            options={[
              { value: ALL, label: "Todos" },
              ...periods.map((p) => ({ value: String(p), label: `${p}.º` })),
            ]}
          />
          <FilterSelect
            label="Grupo"
            value={group}
            onChange={setGroup}
            options={[{ value: ALL, label: "Todos los grupos" }, ...groups]}
          />
          <div className="relative min-w-56 flex-1 space-y-1">
            <Label>Buscar</Label>
            <Search className="absolute bottom-2.5 left-2.5 h-4 w-4 text-muted-foreground" />
            <Input
              className="pl-8"
              placeholder="Nombre, matrícula, número de control o CURP"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
          </div>
        </CardContent>
      </Card>

      {isLoading ? (
        <Skeleton className="h-40 w-full" />
      ) : isError ? (
        <EmptyState
          icon={Users}
          title="No se pudo cargar el reporte"
          description="Revisa tu conexión e inténtalo de nuevo."
        >
          <Button variant="outline" onClick={() => refetch()}>
            Reintentar
          </Button>
        </EmptyState>
      ) : (
        <>
          <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
            <Stat label="Alumnos" value={filtered.length} />
            <Stat label="Mujeres" value={women} />
            <Stat label="Hombres" value={men} />
            {view === "inscritos" ? (
              <Stat
                label="Nuevo ingreso / reinscritos"
                value={`${filtered.filter((r) => r.kind === "nuevo_ingreso").length} / ${
                  filtered.filter((r) => r.kind === "reinscripcion").length
                }`}
              />
            ) : (
              <Stat label="Sin sexo capturado" value={filtered.length - women - men} />
            )}
          </div>

          <Breakdown rows={filtered} levelLabel={levelLabel} />

          {!filtered.length ? (
            <EmptyState
              icon={Users}
              title="No hay alumnos con estos filtros"
              description="Cambia los filtros o el periodo."
            />
          ) : (
            <div className="rounded-md border">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Matrícula</TableHead>
                    <TableHead>Número de control</TableHead>
                    <TableHead>Nombre</TableHead>
                    <TableHead>Carrera</TableHead>
                    <TableHead>Cuatr.</TableHead>
                    <TableHead>Grupo</TableHead>
                    <TableHead>Plantel</TableHead>
                    {view === "inscritos" && <TableHead>Tipo</TableHead>}
                    {view === "bajas" && (
                      <>
                        <TableHead>Fecha</TableHead>
                        <TableHead>Baja</TableHead>
                        <TableHead>Motivo</TableHead>
                      </>
                    )}
                    {view !== "activos" && <TableHead>Estatus actual</TableHead>}
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {pageItems.map((r, i) => (
                    <TableRow key={`${r.student_id}-${r.leave_date ?? ""}-${i}`}>
                      <TableCell className="font-mono text-xs">{r.enrollment_number}</TableCell>
                      <TableCell className="text-xs">
                        {r.control_number ?? (
                          <span className="text-muted-foreground">Sin capturar</span>
                        )}
                      </TableCell>
                      <TableCell>
                        <Link
                          to="/alumnos/$studentId"
                          params={{ studentId: r.student_id }}
                          className="font-medium hover:underline"
                        >
                          {r.full_name}
                        </Link>
                      </TableCell>
                      <TableCell className="text-sm">
                        {r.program ?? <span className="text-muted-foreground">Sin grupo</span>}
                      </TableCell>
                      <TableCell>{r.period_number ? `${r.period_number}.º` : "—"}</TableCell>
                      <TableCell>{r.group ?? "—"}</TableCell>
                      <TableCell className="text-sm">{r.campus}</TableCell>
                      {view === "inscritos" && (
                        <TableCell className="text-sm">
                          {r.kind === "nuevo_ingreso" ? "Nuevo ingreso" : "Reinscripción"}
                          {r.enrollment_status === "baja" && (
                            <span className="block text-xs text-muted-foreground">
                              Salió del grupo
                            </span>
                          )}
                        </TableCell>
                      )}
                      {view === "bajas" && (
                        <>
                          <TableCell className="whitespace-nowrap text-sm">
                            {r.leave_date ? formatDate(r.leave_date) : ""}
                          </TableCell>
                          <TableCell className="text-sm">
                            {r.leave_kind === "baja_definitiva" ? "Definitiva" : "Temporal"}
                          </TableCell>
                          <TableCell className="max-w-64 text-sm">{r.reason}</TableCell>
                        </>
                      )}
                      {view !== "activos" && (
                        <TableCell>
                          <Badge variant={r.status === "activo" ? "default" : "secondary"}>
                            {STUDENT_STATUS_LABELS[r.status]}
                          </Badge>
                        </TableCell>
                      )}
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
              <Paginator
                className="border-t px-3 py-2"
                page={page}
                pageSize={pageSize}
                total={total}
                onPageChange={setPage}
                onPageSizeChange={setPageSize}
              />
            </div>
          )}
        </>
      )}
    </section>
  );
}

// --- piezas -------------------------------------------------------------------------

function uniq<T>(values: (T | null | undefined)[]): T[] {
  return [...new Set(values.filter((v): v is T => v !== null && v !== undefined))];
}

function uniqBy<T>(
  rows: T[],
  key: (r: T) => string | null,
  label: (r: T) => string,
): { value: string; label: string }[] {
  const seen = new Map<string, string>();
  for (const r of rows) {
    const k = key(r);
    if (k && !seen.has(k)) seen.set(k, label(r));
  }
  return [...seen.entries()]
    .map(([value, l]) => ({ value, label: l }))
    .sort((a, b) => a.label.localeCompare(b.label, "es"));
}

function FilterSelect({
  label,
  value,
  onChange,
  options,
  wide,
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  options: { value: string; label: string }[];
  wide?: boolean;
}) {
  return (
    <div className="space-y-1">
      <Label>{label}</Label>
      <Select value={value} onValueChange={onChange}>
        <SelectTrigger className={wide ? "w-72" : "w-44"}>
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          {options.map((o) => (
            <SelectItem key={o.value} value={o.value}>
              {o.label}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </div>
  );
}

function Stat({ label, value }: { label: string; value: number | string }) {
  return (
    <Card className="rounded-md">
      <CardContent className="p-4">
        <p className="text-xs uppercase tracking-wide text-muted-foreground">{label}</p>
        <p className="text-2xl font-bold tabular-nums">{value}</p>
      </CardContent>
    </Card>
  );
}

/** Carrera × cuatrimestre: how many students in each. */
function Breakdown({
  rows,
  levelLabel,
}: {
  rows: MatriculaRow[];
  levelLabel: (code: string | null | undefined) => string;
}) {
  const { programs, periods } = useMemo(() => {
    const byProgram = new Map<
      string,
      { name: string; level: string | null; counts: Map<number, number>; total: number }
    >();
    const periodSet = new Set<number>();
    for (const r of rows) {
      const key = r.program_id ?? "";
      const entry = byProgram.get(key) ?? {
        name: r.program ?? "Sin grupo",
        level: r.level,
        counts: new Map(),
        total: 0,
      };
      if (r.period_number) {
        periodSet.add(r.period_number);
        entry.counts.set(r.period_number, (entry.counts.get(r.period_number) ?? 0) + 1);
      }
      entry.total += 1;
      byProgram.set(key, entry);
    }
    return {
      programs: [...byProgram.values()].sort((a, b) => a.name.localeCompare(b.name, "es")),
      periods: [...periodSet].sort((a, b) => a - b),
    };
  }, [rows]);

  if (programs.length < 1 || !rows.length) return null;
  return (
    <div className="rounded-md border">
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>Carrera</TableHead>
            {periods.map((p) => (
              <TableHead key={p} className="text-right">
                {p}.º
              </TableHead>
            ))}
            <TableHead className="text-right">Total</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {programs.map((p) => (
            <TableRow key={p.name}>
              <TableCell>
                {p.name}
                {p.level && (
                  <span className="ml-2 text-xs text-muted-foreground">
                    {levelLabel(p.level)}
                  </span>
                )}
              </TableCell>
              {periods.map((n) => (
                <TableCell key={n} className="text-right tabular-nums">
                  {p.counts.get(n) ?? ""}
                </TableCell>
              ))}
              <TableCell className="text-right font-semibold tabular-nums">{p.total}</TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </div>
  );
}
