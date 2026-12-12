// Reporte de reprobados: cada materia reprobada (calificación final) con su alumno,
// grupo, carrera y profesor, y el índice de reprobación por materia de grupo.
// Filters work on screen and go to the server for the Excel and the PDF.
import { useMemo, useState } from "react";
import { Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { Search, Users } from "lucide-react";
import { api } from "@/api/client";
import type { Group, StudentStatus, Term } from "@/api/types";
import { STUDENT_STATUS_LABELS } from "@/lib/format";
import { useLevelLabel } from "@/lib/levels";
import { useCampus } from "@/lib/campus-context";
import { useDebouncedValue } from "@/lib/use-debounced";
import { Paginator, usePaged } from "@/components/paginator";
import { EmptyState } from "@/components/empty-state";
import {
  ALL,
  ExportButtons,
  FilterSelect,
  norm,
  Stat,
  uniq,
  uniqBy,
} from "@/components/report-parts";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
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

interface Place {
  group_subject_id: string;
  plan_subject_id: string;
  subject_code: string;
  subject: string;
  teacher_id: string | null;
  teacher: string | null;
  group_id: string;
  group: string;
  period_number: number;
  program_id: string | null;
  program: string | null;
  level: string | null;
  campus: string;
  term: string | null;
}

interface FailedRow extends Place {
  student_id: string;
  enrollment_number: string;
  control_number: string | null;
  full_name: string;
  status: StudentStatus;
  final_grade: number | null;
  attempt_number: number;
  passed_later: boolean;
}

interface SubjectIndex extends Place {
  evaluated: number;
  failed: number;
}

interface FailedData {
  rows: FailedRow[];
  subjects: SubjectIndex[];
}

const ALL_TERMS = "__all_terms__";

/** The ciclo in course today, else the most recent one. */
function defaultTerm(terms: Term[]): string {
  const today = new Date().toLocaleDateString("sv-SE");
  return (
    terms.find((t) => t.start_date <= today && today <= t.end_date)?.id ?? terms[0]?.id ?? ""
  );
}

const pct = (failed: number, evaluated: number) =>
  evaluated ? `${Math.round((failed / evaluated) * 100)} %` : "—";

export function FailedReport() {
  const levelLabel = useLevelLabel();
  const { campusId } = useCampus();
  const [termChoice, setTermChoice] = useState("");
  const [onlyPending, setOnlyPending] = useState(false);
  const [level, setLevel] = useState(ALL);
  const [program, setProgram] = useState(ALL);
  const [period, setPeriod] = useState(ALL);
  const [group, setGroup] = useState(ALL);
  const [subject, setSubject] = useState(ALL);
  const [teacher, setTeacher] = useState(ALL);
  const [search, setSearch] = useState("");
  const q = useDebouncedValue(search);

  const { data: terms } = useQuery({
    queryKey: ["terms"],
    queryFn: () => api<Term[]>("/catalog/terms"),
  });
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

  const base = useMemo(() => {
    const p = new URLSearchParams();
    if (termId && termId !== ALL_TERMS) p.set("term_id", termId);
    if (onlyPending) p.set("only_pending", "true");
    return p.toString();
  }, [termId, onlyPending]);

  const { data, isLoading, isError, refetch } = useQuery({
    queryKey: ["reports", "reprobados", base, campusId],
    queryFn: () => api<FailedData>(`/reports/reprobados?${base}`),
    enabled: !!termId,
  });

  const keep = (r: Place, upTo: number) =>
    (level === ALL || r.level === level) &&
    (upTo < 2 || program === ALL || r.program_id === program) &&
    (upTo < 3 || period === ALL || String(r.period_number) === period) &&
    (upTo < 4 || group === ALL || r.group_id === group) &&
    (upTo < 5 || subject === ALL || r.plan_subject_id === subject) &&
    (upTo < 6 || teacher === ALL || r.teacher_id === teacher);

  const rows = data?.rows ?? [];
  const levels = uniq(rows.map((r) => r.level));
  const programs = uniqBy(rows.filter((r) => keep(r, 1)), (r) => r.program_id, (r) => r.program ?? "");
  const periods = uniq(rows.filter((r) => keep(r, 2)).map((r) => r.period_number)).sort(
    (a, b) => a - b,
  );
  const groups = uniqBy(rows.filter((r) => keep(r, 3)), (r) => r.group_id, (r) => r.group);
  const subjects = uniqBy(
    rows.filter((r) => keep(r, 4)),
    (r) => r.plan_subject_id,
    (r) => `${r.subject} (${r.subject_code})`,
  );
  const teachers = uniqBy(
    rows.filter((r) => keep(r, 5)),
    (r) => r.teacher_id,
    (r) => r.teacher ?? "",
  );

  const filtered = useMemo(() => {
    const words = norm(q.trim()).split(/\s+/).filter(Boolean);
    return rows
      .filter((r) => keep(r, 6))
      .filter((r) => {
        if (!words.length) return true;
        const text = norm(`${r.full_name} ${r.enrollment_number} ${r.control_number ?? ""}`);
        return words.every((w) => text.includes(w));
      });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rows, level, program, period, group, subject, teacher, q]);
  const index = (data?.subjects ?? []).filter((s) => keep(s, 6) && s.failed > 0);

  const resetBelow = (from: number) => {
    if (from <= 1) setProgram(ALL);
    if (from <= 2) setPeriod(ALL);
    if (from <= 3) setGroup(ALL);
    if (from <= 4) setSubject(ALL);
    if (from <= 5) setTeacher(ALL);
  };

  const exportQuery = useMemo(() => {
    const p = new URLSearchParams(base);
    if (level !== ALL) p.set("level", level);
    if (program !== ALL) p.set("program_id", program);
    if (period !== ALL) p.set("period_number", period);
    if (group !== ALL) p.set("group_id", group);
    if (subject !== ALL) p.set("plan_subject_id", subject);
    if (teacher !== ALL) p.set("teacher_id", teacher);
    return p.toString();
  }, [base, level, program, period, group, subject, teacher]);

  const paged = usePaged(filtered, [base, level, program, period, group, subject, teacher, q]);
  const students = new Set(filtered.map((r) => r.student_id)).size;
  const evaluated = (data?.subjects ?? [])
    .filter((s) => keep(s, 6))
    .reduce((n, s) => n + s.evaluated, 0);

  return (
    <section className="space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 className="text-xl font-bold">Reprobados</h2>
          <p className="text-sm text-muted-foreground">
            Materias con calificación final reprobatoria, por materia, grupo, carrera y
            profesor.
          </p>
        </div>
        <ExportButtons
          path="/reports/reprobados"
          query={exportQuery}
          filename="reprobados"
          disabled={!filtered.length}
        />
      </div>

      <Card className="rounded-md">
        <CardContent className="flex flex-wrap items-end gap-4 p-4">
          <FilterSelect
            label="Ciclo escolar"
            value={termId}
            onChange={(v) => {
              setTermChoice(v);
              setLevel(ALL);
              resetBelow(1);
            }}
            options={[
              ...sortedTerms.map((t) => ({ value: t.id, label: t.name })),
              { value: ALL_TERMS, label: "Todos los ciclos" },
            ]}
          />
          <FilterSelect
            label="Nivel"
            value={level}
            onChange={(v) => {
              setLevel(v);
              resetBelow(1);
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
              resetBelow(2);
            }}
            options={[{ value: ALL, label: "Todas las carreras" }, ...programs]}
            wide
          />
          <FilterSelect
            label="Cuatrimestre"
            value={period}
            onChange={(v) => {
              setPeriod(v);
              resetBelow(3);
            }}
            options={[
              { value: ALL, label: "Todos" },
              ...periods.map((p) => ({ value: String(p), label: `${p}.º` })),
            ]}
          />
          <FilterSelect
            label="Grupo"
            value={group}
            onChange={(v) => {
              setGroup(v);
              resetBelow(4);
            }}
            options={[{ value: ALL, label: "Todos los grupos" }, ...groups]}
          />
          <FilterSelect
            label="Materia"
            value={subject}
            onChange={(v) => {
              setSubject(v);
              resetBelow(5);
            }}
            options={[{ value: ALL, label: "Todas las materias" }, ...subjects]}
            wide
          />
          <FilterSelect
            label="Profesor"
            value={teacher}
            onChange={setTeacher}
            options={[{ value: ALL, label: "Todos los profesores" }, ...teachers]}
            wide
          />
          <div className="relative min-w-56 flex-1 space-y-1">
            <Label>Buscar alumno</Label>
            <Search className="absolute bottom-2.5 left-2.5 h-4 w-4 text-muted-foreground" />
            <Input
              className="pl-8"
              placeholder="Nombre, matrícula o número de control"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
          </div>
          <label className="flex items-center gap-2 pb-2 text-sm">
            <Checkbox
              checked={onlyPending}
              onCheckedChange={(v) => setOnlyPending(v === true)}
            />
            Solo los que aún no la acreditan
          </label>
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
            <Stat label="Materias reprobadas" value={filtered.length} />
            <Stat label="Alumnos" value={students} />
            <Stat label="Índice de reprobación" value={pct(filtered.length, evaluated)} />
            <Stat
              label="Ya acreditadas después"
              value={filtered.filter((r) => r.passed_later).length}
            />
          </div>

          {index.length > 0 && (
            <div className="rounded-md border">
              <p className="border-b px-3 py-2 text-sm font-semibold">
                Índice de reprobación por materia
              </p>
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Materia</TableHead>
                    <TableHead>Grupo</TableHead>
                    <TableHead>Carrera</TableHead>
                    <TableHead>Profesor</TableHead>
                    <TableHead className="text-right">Evaluados</TableHead>
                    <TableHead className="text-right">Reprobados</TableHead>
                    <TableHead className="text-right">%</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {index.slice(0, 15).map((s) => (
                    <TableRow key={s.group_subject_id}>
                      <TableCell>
                        {s.subject}
                        <span className="ml-2 text-xs text-muted-foreground">
                          {s.subject_code}
                        </span>
                      </TableCell>
                      <TableCell>{s.group}</TableCell>
                      <TableCell className="text-sm">{s.program}</TableCell>
                      <TableCell className="text-sm">
                        {s.teacher ?? <span className="text-muted-foreground">Sin asignar</span>}
                      </TableCell>
                      <TableCell className="text-right tabular-nums">{s.evaluated}</TableCell>
                      <TableCell className="text-right tabular-nums">{s.failed}</TableCell>
                      <TableCell className="text-right font-semibold tabular-nums">
                        {pct(s.failed, s.evaluated)}
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
              {index.length > 15 && (
                <p className="border-t px-3 py-2 text-xs text-muted-foreground">
                  Se muestran las 15 materias con más reprobación de {index.length}.
                </p>
              )}
            </div>
          )}

          {!filtered.length ? (
            <EmptyState
              icon={Users}
              title="No hay reprobados con estos filtros"
              description="Cambia el ciclo o los filtros."
            />
          ) : (
            <div className="rounded-md border">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Matrícula</TableHead>
                    <TableHead>Nombre</TableHead>
                    <TableHead>Carrera</TableHead>
                    <TableHead>Cuatr.</TableHead>
                    <TableHead>Grupo</TableHead>
                    <TableHead>Materia</TableHead>
                    <TableHead>Profesor</TableHead>
                    <TableHead className="text-center">Calif.</TableHead>
                    <TableHead>¿Ya la acreditó?</TableHead>
                    <TableHead>Estatus</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {paged.pageItems.map((r) => (
                    <TableRow key={`${r.student_id}-${r.group_subject_id}`}>
                      <TableCell className="font-mono text-xs">{r.enrollment_number}</TableCell>
                      <TableCell>
                        <Link
                          to="/alumnos/$studentId"
                          params={{ studentId: r.student_id }}
                          className="font-medium hover:underline"
                        >
                          {r.full_name}
                        </Link>
                      </TableCell>
                      <TableCell className="text-sm">{r.program}</TableCell>
                      <TableCell>{r.period_number}.º</TableCell>
                      <TableCell>{r.group}</TableCell>
                      <TableCell className="text-sm">{r.subject}</TableCell>
                      <TableCell className="text-sm">
                        {r.teacher ?? <span className="text-muted-foreground">Sin asignar</span>}
                      </TableCell>
                      <TableCell className="text-center font-semibold tabular-nums text-destructive">
                        {r.final_grade ?? "—"}
                      </TableCell>
                      <TableCell className="text-sm">
                        {r.passed_later ? "Sí" : "No"}
                      </TableCell>
                      <TableCell>
                        <Badge variant={r.status === "activo" ? "default" : "secondary"}>
                          {STUDENT_STATUS_LABELS[r.status]}
                        </Badge>
                      </TableCell>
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
