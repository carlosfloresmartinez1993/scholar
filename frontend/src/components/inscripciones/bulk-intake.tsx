// Inscripciones · «Alta masiva»: pegar o subir una lista de alumnos.
import { useMemo, useRef, useState } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { toast } from "sonner";
import { ClipboardList } from "lucide-react";
import { api, ApiError, bulkIntake, parseRoster } from "@/api/client";
import { queryKeys } from "@/api/query-keys";
import type {
  BulkIntakeResult,
  BulkIntakeRow,
  RosterField,
  RosterParseResult,
  Group,
  Term,
} from "@/api/types";
import { ROSTER_FIELDS } from "@/api/types";
import { EmptyState } from "@/components/empty-state";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Checkbox } from "@/components/ui/checkbox";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Allowed, EDIT } from "@/components/allowed";

const PREVIEW_CAP = 50;
const MAX_ROWS = 1000; // mirrors the backend cap on bulk-intake rows
const NONE = "__none__"; // Radix Select rejects "" as an item value

const ROSTER_FIELD_LABELS: Record<RosterField, string> = {
  curp: "CURP",
  enrollment_number: "Matrícula (se conserva)",
  full_name: "Nombre completo",
  first_names: "Nombre(s)",
  last_name_p: "Apellido paterno",
  last_name_m: "Apellido materno",
  email: "Correo",
  phone: "Teléfono",
  sex: "Sexo",
  birth_date: "Fecha de nacimiento",
};

type RosterMapping = RosterParseResult["mapping"];

// ponytail: names containing a comma break comma-separated parsing
// (curp,nombre,email). Paste from Excel (tab-separated) to avoid it.
function parseRows(text: string): BulkIntakeRow[] {
  const lines = text
    .replace(/^﻿/, "") // strip a UTF-8 BOM (Excel .csv) before parsing
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);
  const rows: BulkIntakeRow[] = [];
  lines.forEach((line, i) => {
    const cells = (line.includes("\t") ? line.split("\t") : line.split(",")).map(
      (c) => c.trim(),
    );
    // only skip an EXPLICIT header row — a real (even invalid) CURP is kept and
    // reported by the backend, never silently dropped
    if (i === 0 && cells[0].toUpperCase() === "CURP") return;
    rows.push({
      curp: cells[0] ?? "",
      full_name: cells[1] ?? "",
      email: cells[2] ?? "",
    });
  });
  return rows;
}

function rowsFromRoster(rows: string[][], mapping: RosterMapping): BulkIntakeRow[] {
  const cell = (row: string[], field: RosterField): string | undefined => {
    const col = mapping[field];
    return col == null ? undefined : (row[col] ?? "").trim();
  };
  return rows.map((row) => {
    const out: BulkIntakeRow = {
      curp: cell(row, "curp") ?? "",
      full_name: cell(row, "full_name") ?? "",
      email: cell(row, "email") ?? "",
    };
    for (const field of ROSTER_FIELDS) {
      if (field === "curp" || field === "full_name" || field === "email") continue;
      const value = cell(row, field);
      if (value) out[field] = value; // blank cells mean "not provided"
    }
    return out;
  });
}

function displayName(row: BulkIntakeRow): string {
  return (
    row.full_name ||
    [row.first_names, row.last_name_p, row.last_name_m].filter(Boolean).join(" ")
  );
}

export function BulkTab() {
  const { data: terms } = useQuery({
    queryKey: queryKeys.terms,
    queryFn: () => api<Term[]>("/catalog/terms"),
  });
  const [selectedTerm, setSelectedTerm] = useState<string | null>(null);
  const termId = selectedTerm ?? terms?.find((t) => t.is_open)?.id ?? null;

  const { data: groups } = useQuery({
    queryKey: queryKeys.groups(termId ?? undefined),
    queryFn: () => api<Group[]>(`/catalog/groups?term_id=${termId}`),
    enabled: !!termId,
  });

  const [groupId, setGroupId] = useState<string | null>(null);
  const group = groups?.find((g) => g.id === groupId) ?? null;
  const [waiveEnrollmentFee, setWaiveEnrollmentFee] = useState(false);
  const [overCapacity, setOverCapacity] = useState(false);
  const [override, setOverride] = useState(false);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center gap-2">
        <Select
          value={termId ?? ""}
          onValueChange={(v) => {
            setSelectedTerm(v);
            setGroupId(null);
          }}
        >
          <SelectTrigger className="w-56">
            <SelectValue placeholder="Seleccione un ciclo" />
          </SelectTrigger>
          <SelectContent>
            {terms?.map((t) => (
              <SelectItem key={t.id} value={t.id}>
                {t.name}
                {t.is_open ? " · abierto" : ""}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <Select value={groupId ?? ""} onValueChange={setGroupId} disabled={!termId}>
          <SelectTrigger className="w-56">
            <SelectValue placeholder="Seleccione un grupo" />
          </SelectTrigger>
          <SelectContent>
            {groups?.map((g) => (
              <SelectItem key={g.id} value={g.id}>
                {g.code} · P{g.period_number}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <label className="ml-2 flex items-center gap-2 text-sm font-medium">
          <Checkbox
            checked={waiveEnrollmentFee}
            onCheckedChange={(v) => setWaiveEnrollmentFee(v === true)}
          />
          Condonar inscripción
        </label>
        <label className="flex items-center gap-2 text-sm font-medium">
          <Checkbox
            checked={override}
            onCheckedChange={(v) => setOverride(v === true)}
          />
          Omitir seriación
        </label>
        <label className="flex items-center gap-2 text-sm font-medium">
          <Checkbox
            checked={overCapacity}
            onCheckedChange={(v) => setOverCapacity(v === true)}
          />
          Inscribir aunque se pase el cupo del grupo
        </label>
      </div>

      {!group ? (
        <EmptyState
          icon={ClipboardList}
          title="Seleccione un grupo"
          description="Elija el ciclo y el grupo al que inscribirá a los alumnos. El plantel se toma del grupo."
        />
      ) : (
        <BulkIntake
          group={group}
          options={{
            waive_enrollment_fee: waiveEnrollmentFee,
            override_prerequisites: override,
            allow_over_capacity: overCapacity,
          }}
        />
      )}
    </div>
  );
}

type SharedOptions = {
  waive_enrollment_fee: boolean;
  override_prerequisites: boolean;
  allow_over_capacity: boolean;
};

function BulkIntake({
  group,
  options,
}: {
  group: Group;
  options: SharedOptions;
}) {
  const [raw, setRaw] = useState("");
  const [roster, setRoster] = useState<RosterParseResult | null>(null);
  const [fileName, setFileName] = useState("");
  const [mapping, setMapping] = useState<RosterMapping | null>(null);
  const [result, setResult] = useState<BulkIntakeResult | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  const rows = useMemo(
    () => (roster && mapping ? rowsFromRoster(roster.rows, mapping) : parseRows(raw)),
    [roster, mapping, raw],
  );

  // in file mode the mapping must at least identify a CURP and some name
  const mappingProblem = useMemo(() => {
    if (!roster || !mapping) return null;
    if (mapping.curp == null) return "Asigne la columna de CURP.";
    const hasName =
      mapping.full_name != null ||
      mapping.first_names != null ||
      mapping.last_name_p != null;
    if (!hasName) return "Asigne el nombre completo o nombre(s) y apellidos.";
    return null;
  }, [roster, mapping]);

  const parse = useMutation({
    mutationFn: (file: File) => parseRoster(file, file.name),
    onSuccess: (parsed, file) => {
      setRoster(parsed);
      setMapping(parsed.mapping);
      setFileName(file.name);
      setRaw("");
      setResult(null);
      if (parsed.header_row === null) {
        toast.info("Sin encabezado reconocido: se asumió CURP, Nombre, Email");
      }
      if (parsed.truncated) {
        toast.warning(`El archivo excede ${MAX_ROWS} filas; solo se cargaron las primeras`);
      }
    },
    onError: (e) =>
      toast.error(e instanceof ApiError ? e.message : "No se pudo leer el archivo"),
  });

  function clearFile() {
    setRoster(null);
    setMapping(null);
    setFileName("");
  }

  const submit = useMutation({
    mutationFn: () => bulkIntake({ group_id: group.id, rows, ...options }),
    onSuccess: (r: BulkIntakeResult) => {
      setResult(r);
      if (r.errors.length === 0) {
        toast.success(`${r.enrolled} alumnos inscritos`);
        setRaw(""); // all done — clear the editor
        clearFile();
        return;
      }
      toast.warning(`${r.enrolled} inscritos · ${r.errors.length} con error`);
      // keep ONLY the failed rows so a resubmit doesn't re-send the ones that
      // already succeeded (which would come back as "ya existe")
      const failedIdx = r.errors.map((e) => e.row - 1);
      if (roster) {
        setRoster({
          ...roster,
          rows: failedIdx.map((i) => roster.rows[i]).filter(Boolean),
        });
      } else {
        const failed = failedIdx
          .map((i) => rows[i])
          .filter((row): row is BulkIntakeRow => Boolean(row))
          .map((row) => [row.curp, row.full_name, row.email].join("\t"));
        setRaw(failed.join("\n"));
      }
    },
    onError: () => toast.error("Error en la carga masiva"),
  });

  function onFile(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    parse.mutate(file);
    if (fileRef.current) fileRef.current.value = "";
  }

  const truncated = rows.length > PREVIEW_CAP;
  const showMatricula = rows.some((r) => r.enrollment_number);
  const canSubmit =
    !submit.isPending &&
    !parse.isPending && // rows still point at the previous file while it parses
    rows.length > 0 &&
    rows.length <= MAX_ROWS &&
    mappingProblem === null;

  return (
    <Card>
      <CardHeader>
        <CardTitle>Carga masiva</CardTitle>
        <CardDescription>
          Cargue la exportación de alumnos de servoescolar.mx (.xlsx) o cualquier
          archivo .xlsx/.csv con encabezados (CURP, Matrícula, Apellido paterno,
          Apellido materno, Nombre(s), Correo, Teléfono, Sexo, Fecha de
          nacimiento, en cualquier orden). También puede pegar líneas{" "}
          <code>CURP, Nombre, Email</code> desde Excel. Si el archivo trae
          matrícula, se conserva.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        <div className="flex flex-wrap items-center gap-3">
          <input
            ref={fileRef}
            type="file"
            accept=".xlsx,.csv,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
            onChange={onFile}
            disabled={parse.isPending}
            className="text-sm file:mr-3 file:rounded-md file:border file:bg-muted file:px-3 file:py-1.5 file:text-sm file:font-semibold"
          />
          {parse.isPending && (
            <span className="text-sm text-muted-foreground">Leyendo archivo…</span>
          )}
          {roster && (
            <>
              <span className="text-sm">
                <span className="font-semibold">{fileName}</span>
                {" · "}
                {roster.rows.length} filas
                {" · "}
                {roster.header_row === null
                  ? "sin encabezado (CURP, Nombre, Email)"
                  : "encabezado detectado"}
              </span>
              <Button variant="ghost" size="sm" onClick={clearFile}>
                Quitar archivo
              </Button>
            </>
          )}
        </div>

        {/* what the file lost stays on screen: a toast is gone by the time the
            operator reviews the preview and reads «1000 filas» as the whole file */}
        {roster?.truncated && (
          <p className="text-sm font-semibold text-destructive">
            El archivo excede {MAX_ROWS} filas: solo se cargaron las primeras{" "}
            {MAX_ROWS}. Divida el archivo para cargar el resto.
          </p>
        )}
        {roster != null && roster.skipped > 0 && (
          <p className="text-sm text-muted-foreground">
            Se omitieron {roster.skipped} filas sin CURP ni nombre (títulos, totales
            o filas incompletas). Revise el mapeo de columnas si esperaba más
            alumnos.
          </p>
        )}

        {roster && mapping ? (
          <div className="space-y-2">
            <p className="text-sm font-semibold">Columnas del archivo</p>
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {ROSTER_FIELDS.map((field) => (
                <div key={field} className="space-y-1">
                  <Label className="text-xs" htmlFor={`map-${field}`}>
                    {ROSTER_FIELD_LABELS[field]}
                  </Label>
                  <Select
                    value={mapping[field] == null ? NONE : String(mapping[field])}
                    onValueChange={(v) =>
                      setMapping({ ...mapping, [field]: v === NONE ? null : Number(v) })
                    }
                  >
                    <SelectTrigger className="h-8" id={`map-${field}`}>
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value={NONE}>— Sin asignar —</SelectItem>
                      {roster.columns.map((name, i) => (
                        <SelectItem key={i} value={String(i)}>
                          {i + 1}. {name}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
              ))}
            </div>
            {mappingProblem && (
              <p className="text-sm font-semibold text-destructive">{mappingProblem}</p>
            )}
          </div>
        ) : (
          <Textarea
            value={raw}
            onChange={(e) => setRaw(e.target.value)}
            rows={8}
            placeholder={
              "XAXX010101HDFXXX01\tJuan Pérez López\tjuan@correo.com\nXEXX020202MDFXXX02\tMaría Ruiz"
            }
            className="font-mono text-sm"
          />
        )}

        {rows.length > 0 && (
          <div className="space-y-2">
            <p className="text-sm font-semibold">
              {rows.length} alumnos a inscribir
              {truncated ? ` (mostrando los primeros ${PREVIEW_CAP})` : ""}
            </p>
            {rows.length > MAX_ROWS && (
              <p className="text-sm font-semibold text-destructive">
                Máximo {MAX_ROWS} alumnos por carga. Divida el archivo.
              </p>
            )}
            <div className="rounded-md border bg-card">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead className="w-12">#</TableHead>
                    <TableHead>CURP</TableHead>
                    {showMatricula && <TableHead>Matrícula</TableHead>}
                    <TableHead>Nombre</TableHead>
                    <TableHead>Email</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {rows.slice(0, PREVIEW_CAP).map((r, i) => (
                    <TableRow key={i}>
                      <TableCell data-numeric>{i + 1}</TableCell>
                      <TableCell className="font-mono">{r.curp}</TableCell>
                      {showMatricula && (
                        <TableCell className="font-mono">
                          {r.enrollment_number || "—"}
                        </TableCell>
                      )}
                      <TableCell>{displayName(r) || "—"}</TableCell>
                      <TableCell className="text-muted-foreground">
                        {r.email || "—"}
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          </div>
        )}

        <div>
          <Allowed any={EDIT.inscripciones}>
            <Button
              className="font-bold"
              disabled={!canSubmit}
              onClick={() => submit.mutate()}
            >
              {submit.isPending
                ? "Inscribiendo…"
                : `Inscribir ${rows.length || ""} alumnos`.trim()}
            </Button>
          </Allowed>
        </div>

        {result && (
          <div className="space-y-2">
            <p className="text-sm font-semibold text-emerald-600">
              {result.enrolled} inscritos
            </p>
            {result.errors.length > 0 && (
              <div className="rounded-md border bg-card">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead className="w-16">Fila</TableHead>
                      <TableHead>CURP</TableHead>
                      <TableHead>Motivo</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {result.errors.map((err) => (
                      <TableRow key={`${err.row}-${err.curp}`}>
                        <TableCell data-numeric>{err.row}</TableCell>
                        <TableCell className="font-mono">{err.curp}</TableCell>
                        <TableCell className="text-destructive">
                          {err.detail}
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </div>
            )}
          </div>
        )}
      </CardContent>
    </Card>
  );
}
