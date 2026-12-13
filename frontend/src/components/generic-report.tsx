// Un reporte del catálogo genérico (/reports/r/<id>): pide lo que el reporte
// necesita (ciclo, fechas, grupo, mínimo), muestra filtros por las columnas que lo
// permiten, totales, la lista con paginador, y descarga en Excel o PDF.
import { useMemo, useState } from "react";
import { Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { FileQuestion, Search } from "lucide-react";
import { api } from "@/api/client";
import type { Group, Term } from "@/api/types";
import { useCampus } from "@/lib/campus-context";
import { useDebouncedValue } from "@/lib/use-debounced";
import { DateRangeFilter, presetRange, type DateRange } from "@/components/date-range-filter";
import { Paginator, usePaged } from "@/components/paginator";
import { EmptyState } from "@/components/empty-state";
import { ALL, ExportButtons, FilterSelect, norm, Stat } from "@/components/report-parts";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Skeleton } from "@/components/ui/skeleton";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { cn } from "@/lib/utils";

interface ReportColumn {
  key: string;
  label: string;
  align: "L" | "C" | "R";
  filter: boolean;
  fmt: "text" | "money" | "pct" | "number";
}

type Row = Record<string, string | number | null> & { student_id?: string };

interface ReportData {
  id: string;
  title: string;
  subtitle: string;
  params: string[];
  threshold_label: string;
  threshold_default: number | null;
  count_label: string;
  columns: ReportColumn[];
  rows: Row[];
}

const ALL_TERMS = "__all_terms__";
const money = new Intl.NumberFormat("es-MX", { style: "currency", currency: "MXN" });

function show(value: Row[string], fmt: ReportColumn["fmt"]) {
  if (value === null || value === undefined || value === "") return "";
  if (fmt === "money" && typeof value === "number") return money.format(value);
  if (fmt === "pct" && typeof value === "number") return `${value} %`;
  return String(value);
}

function defaultTerm(terms: Term[]): string {
  const today = new Date().toLocaleDateString("sv-SE");
  return (
    terms.find((t) => t.start_date <= today && today <= t.end_date)?.id ?? terms[0]?.id ?? ""
  );
}

export function GenericReport({
  id,
  title,
  description,
  params,
}: {
  id: string;
  title: string;
  description: string;
  /** what the report asks: term / term! / dates / group! / threshold */
  params: string[];
}) {
  const { campusId } = useCampus();
  const needsTerm = params.includes("term") || params.includes("term!");
  const termRequired = params.includes("term!");
  const needsGroup = params.includes("group!");
  const needsDates = params.includes("dates");
  const needsThreshold = params.includes("threshold");

  const [termChoice, setTermChoice] = useState("");
  const [groupId, setGroupId] = useState("");
  const [range, setRange] = useState<DateRange>(() => presetRange("mes"));
  const [threshold, setThreshold] = useState("");
  const [filters, setFilters] = useState<Record<string, string>>({});
  const [search, setSearch] = useState("");
  const q = useDebouncedValue(search);

  const { data: terms } = useQuery({
    queryKey: ["terms"],
    queryFn: () => api<Term[]>("/catalog/terms"),
    enabled: needsTerm,
  });
  const { data: allGroups } = useQuery({
    queryKey: ["groups", "all"],
    queryFn: () => api<Group[]>("/catalog/groups"),
    enabled: needsTerm,
  });
  const sortedTerms = useMemo(() => {
    const withGroups = new Set((allGroups ?? []).map((g) => g.term_id));
    return [...(terms ?? [])]
      .filter((t) => withGroups.has(t.id))
      .sort((a, b) => b.start_date.localeCompare(a.start_date));
  }, [terms, allGroups]);
  const termId = termChoice || defaultTerm(sortedTerms);
  const termGroups = useMemo(
    () =>
      (allGroups ?? [])
        .filter((g) => g.term_id === termId)
        .sort((a, b) => a.code.localeCompare(b.code, "es")),
    [allGroups, termId],
  );

  const base = useMemo(() => {
    const p = new URLSearchParams();
    if (needsTerm && termId && termId !== ALL_TERMS) p.set("term_id", termId);
    if (needsGroup && groupId) p.set("group_id", groupId);
    if (needsDates) {
      p.set("date_from", range.from);
      p.set("date_to", range.to);
    }
    if (needsThreshold && threshold.trim()) p.set("threshold", threshold.trim());
    return p.toString();
  }, [needsTerm, needsGroup, needsDates, needsThreshold, termId, groupId, range, threshold]);

  const ready = (!termRequired || (!!termId && termId !== ALL_TERMS)) && (!needsGroup || !!groupId);
  const { data, isLoading, isError, error, refetch } = useQuery({
    queryKey: ["reports", "r", id, base, campusId],
    queryFn: () => api<ReportData>(`/reports/r/${id}?${base}`),
    enabled: ready,
  });

  const columns = useMemo(() => data?.columns ?? [], [data]);
  const filterColumns = columns.filter((c) => c.filter);
  const rows = useMemo(() => data?.rows ?? [], [data]);
  const filtered = useMemo(() => {
    const words = norm(q.trim()).split(/\s+/).filter(Boolean);
    return rows.filter((r) => {
      for (const [key, value] of Object.entries(filters)) {
        if (value !== ALL && String(r[key] ?? "") !== value) return false;
      }
      if (!words.length) return true;
      const text = norm(columns.map((c) => String(r[c.key] ?? "")).join(" "));
      return words.every((w) => text.includes(w));
    });
  }, [rows, filters, q, columns]);

  const optionsFor = (key: string) => {
    // each filter offers what is left after the other filters
    const pool = rows.filter((r) =>
      Object.entries(filters).every(
        ([k, v]) => k === key || v === ALL || String(r[k] ?? "") === v,
      ),
    );
    return [...new Set(pool.map((r) => String(r[key] ?? "")).filter(Boolean))].sort((a, b) =>
      a.localeCompare(b, "es", { numeric: true }),
    );
  };

  const exportQuery = useMemo(() => {
    const p = new URLSearchParams(base);
    for (const [key, value] of Object.entries(filters)) {
      if (value !== ALL) p.set(`f.${key}`, value);
    }
    return p.toString();
  }, [base, filters]);

  const paged = usePaged(filtered, [base, filters, q]);
  const students = new Set(filtered.map((r) => r.student_id).filter(Boolean)).size;
  const resetFilters = () => setFilters({});

  return (
    <section className="min-w-0 space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 className="text-xl font-bold">{title}</h2>
          <p className="text-sm text-muted-foreground">{description}</p>
        </div>
        <ExportButtons
          path={`/reports/r/${id}`}
          query={exportQuery}
          filename={id}
          disabled={!ready || !filtered.length}
        />
      </div>

      <Card className="rounded-md">
        <CardContent className="flex flex-wrap items-end gap-4 p-4">
          {needsTerm && (
            <FilterSelect
              label="Ciclo escolar"
              value={termId}
              onChange={(v) => {
                setTermChoice(v);
                setGroupId("");
                resetFilters();
              }}
              options={[
                ...sortedTerms.map((t) => ({ value: t.id, label: t.name })),
                ...(termRequired ? [] : [{ value: ALL_TERMS, label: "Todos los ciclos" }]),
              ]}
            />
          )}
          {needsGroup && (
            <FilterSelect
              label="Grupo"
              value={groupId || "__none__"}
              onChange={(v) => {
                setGroupId(v === "__none__" ? "" : v);
                resetFilters();
              }}
              options={[
                { value: "__none__", label: "Elige un grupo" },
                ...termGroups.map((g) => ({ value: g.id, label: g.code })),
              ]}
            />
          )}
          {needsDates && (
            <div className="space-y-1">
              <Label>Fechas</Label>
              <DateRangeFilter value={range} onChange={setRange} />
            </div>
          )}
          {needsThreshold && (
            <div className="space-y-1">
              <Label>{data?.threshold_label || "Mínimo"}</Label>
              <Input
                type="number"
                min={0}
                className="w-40"
                placeholder={String(data?.threshold_default ?? "")}
                value={threshold}
                onChange={(e) => setThreshold(e.target.value)}
              />
            </div>
          )}
          {filterColumns.map((c) => (
            <FilterSelect
              key={c.key}
              label={c.label}
              value={filters[c.key] ?? ALL}
              onChange={(v) => setFilters((f) => ({ ...f, [c.key]: v }))}
              options={[
                { value: ALL, label: "Todos" },
                ...optionsFor(c.key).map((v) => ({ value: v, label: v })),
              ]}
              wide={["program", "subject", "teacher", "missing", "kind"].includes(c.key)}
            />
          ))}
          <div className="relative min-w-56 flex-1 space-y-1">
            <Label>Buscar</Label>
            <Search className="absolute bottom-2.5 left-2.5 h-4 w-4 text-muted-foreground" />
            <Input
              className="pl-8"
              placeholder="Escribe para buscar en la lista"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
          </div>
        </CardContent>
      </Card>

      {!ready ? (
        <EmptyState
          icon={FileQuestion}
          title={needsGroup ? "Elige el grupo" : "Elige el ciclo escolar"}
          description="El reporte aparece en cuanto lo elijas."
        />
      ) : isLoading ? (
        <Skeleton className="h-40 w-full" />
      ) : isError ? (
        <EmptyState
          icon={FileQuestion}
          title="No se pudo cargar el reporte"
          description={error instanceof Error ? error.message : "Inténtalo de nuevo."}
        >
          <Button variant="outline" onClick={() => refetch()}>
            Reintentar
          </Button>
        </EmptyState>
      ) : (
        <>
          {data?.subtitle && <p className="text-sm text-muted-foreground">{data.subtitle}</p>}
          <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
            <Stat
              label={data?.count_label ? data.count_label[0].toUpperCase() + data.count_label.slice(1) : "Registros"}
              value={filtered.length}
            />
            {students > 0 && students !== filtered.length && (
              <Stat label="Alumnos" value={students} />
            )}
          </div>
          {!filtered.length ? (
            <EmptyState
              icon={FileQuestion}
              title="Sin resultados"
              description="No hay datos con estos filtros."
            />
          ) : (
            <div className="max-w-full overflow-x-auto rounded-md border">
              <Table>
                <TableHeader>
                  <TableRow>
                    {columns.map((c) => (
                      <TableHead
                        key={c.key}
                        className={cn(
                          c.align === "C" && "text-center",
                          c.align === "R" && "text-right",
                        )}
                      >
                        {c.label}
                      </TableHead>
                    ))}
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {paged.pageItems.map((r, i) => (
                    <TableRow key={i}>
                      {columns.map((c) => (
                        <TableCell
                          key={c.key}
                          className={cn(
                            "text-sm",
                            c.align === "C" && "text-center",
                            c.align === "R" && "text-right tabular-nums",
                          )}
                        >
                          {c.key === "full_name" && r.student_id ? (
                            <Link
                              to="/alumnos/$studentId"
                              params={{ studentId: r.student_id }}
                              className="font-medium hover:underline"
                            >
                              {show(r[c.key], c.fmt)}
                            </Link>
                          ) : (
                            show(r[c.key], c.fmt)
                          )}
                        </TableCell>
                      ))}
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
              <Paginator
                className="border-t px-3 py-2"
                page={paged.page}
                pageSize={paged.pageSize}
                total={paged.total}
                onPageChange={paged.setPage}
                onPageSizeChange={paged.setPageSize}
              />
            </div>
          )}
        </>
      )}
    </section>
  );
}
