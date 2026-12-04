// Auditoría: every movement, newest first, with filters — by alumno (everything
// about them: ficha, materias, calificaciones, pagos…), by who did it, by kind of
// movement, by dates and by text.
import { useMemo, useState } from "react";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useInfiniteQuery, useQuery } from "@tanstack/react-query";
import { X } from "lucide-react";
import { api } from "@/api/client";
import { queryKeys } from "@/api/query-keys";
import type { AuditEntry, Student } from "@/api/types";
import { formatDateTime } from "@/lib/format";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Skeleton } from "@/components/ui/skeleton";
import { SearchableSelect } from "@/components/searchable-select";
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

export const Route = createFileRoute("/_auth/auditoria")({
  component: AuditoriaPage,
  // ?alumno=<id> opens the page already filtered to that alumno
  validateSearch: (search: Record<string, unknown>): { alumno?: string } =>
    typeof search.alumno === "string" ? { alumno: search.alumno } : {},
});

const PAGE = 100;
const ALL = "__all__";

interface AuditRow extends AuditEntry {
  student: { id: string; full_name: string; enrollment_number: string } | null;
}

interface AuditFilters {
  categories: { code: string; label: string }[];
  actors: string[];
}

// the movements people look for most, in plain words; others show their code
const ACTION_LABELS: Record<string, string> = {
  "student.created": "Alta de alumno",
  "student.updated": "Cambio en datos o estatus del alumno",
  "student.photo_uploaded": "Foto del alumno",
  "student_relative.created": "Familiar agregado",
  "student_relative.deleted": "Familiar eliminado",
  "student_document.uploaded": "Documento subido",
  "student_document.reviewed": "Documento revisado",
  "portal_access.granted": "Acceso al portal habilitado",
  "portal_access.disabled": "Acceso al portal desactivado",
  "bulk_intake.completed": "Inscripción masiva",
  "group_enrollment.created": "Inscripción a grupo",
  "group_enrollment.group_changed": "Cambio de grupo",
  "group_enrollment.dropped": "Salida de grupo",
  "group_enrollment.other_group": "Materia en otro grupo",
  "subject_enrollment.added": "Materia agregada",
  "subject_enrollment.dropped": "Materia dada de baja",
  "subject_enrollment.corrected": "Corrección de calificación",
  "subject_enrollment.official_grade": "Calificación oficial",
  "subject_enrollment.recognized": "Reconocimiento (EQ/REV/CONV)",
  "subject_enrollment.recognition_undone": "Reconocimiento deshecho",
  "plan_enrollment.created": "Inscripción al plan",
  "plan_enrollment.rvoe_changed": "Cambio de RVOE",
  "plan_enrollment.rvoe_change_reverted": "Cambio de RVOE revertido",
  "cycle.promoted": "Promoción",
  "grade.captured": "Calificación capturada",
  "grade.updated": "Calificación modificada",
  "acta.generated": "Acta generada",
  "acta.signed": "Acta firmada",
  "document.issued": "Documento oficial emitido",
  "degree.registered": "Título registrado",
  "attendance.recorded": "Asistencia",
  "justification.created": "Justificante",
  "justification.reviewed": "Justificante revisado",
  "charge.created": "Cargo",
  "charge.cancelled": "Cargo cancelado",
  "charge.condoned": "Cargo condonado",
  "charges.generated": "Cargos generados",
  "group_charges.generated": "Cargos de grupo generados",
  "payment.registered": "Pago",
  "payment.cancelled": "Pago cancelado",
  "scholarship.requested": "Beca solicitada",
  "scholarship.authorized": "Beca autorizada",
  "scholarship.rejected": "Beca rechazada",
  "late_fees.applied": "Recargos aplicados",
  "user.created": "Usuario creado",
  "user.updated": "Usuario modificado",
  "user.deactivated": "Usuario desactivado",
  "role.created": "Rol creado",
  "role.updated": "Rol modificado",
  "role.deleted": "Rol eliminado",
  "teacher.created": "Profesor dado de alta",
  "teacher.updated": "Profesor modificado",
  "group.created": "Grupo creado",
  "group.updated": "Grupo modificado",
  "group.deleted": "Grupo eliminado",
  "term.created": "Ciclo escolar creado",
  "term.updated": "Ciclo escolar modificado",
  "institution.updated": "Configuración modificada",
};

function AuditoriaPage() {
  const { alumno } = Route.useSearch();
  const [studentId, setStudentId] = useState(alumno ?? "");
  const [actor, setActor] = useState(ALL);
  const [category, setCategory] = useState(ALL);
  const [dateFrom, setDateFrom] = useState("");
  const [dateTo, setDateTo] = useState("");
  const [text, setText] = useState("");

  const { data: filters } = useQuery({
    queryKey: [...queryKeys.audit, "filters"],
    queryFn: () => api<AuditFilters>("/audit/filters"),
  });
  const { data: students } = useQuery({
    queryKey: ["students", "audit-picker"],
    queryFn: () => api<Student[]>("/students?limit=1000"),
  });

  const params = useMemo(() => {
    const p = new URLSearchParams({ limit: String(PAGE) });
    if (studentId) p.set("student_id", studentId);
    if (actor !== ALL) p.set("actor", actor);
    if (category !== ALL) p.set("category", category);
    if (dateFrom) p.set("date_from", dateFrom);
    if (dateTo) p.set("date_to", dateTo);
    if (text.trim()) p.set("text", text.trim());
    return p.toString();
  }, [studentId, actor, category, dateFrom, dateTo, text]);

  const { data, isLoading, fetchNextPage, hasNextPage, isFetchingNextPage } = useInfiniteQuery({
    queryKey: [...queryKeys.audit, params],
    queryFn: ({ pageParam }) => api<AuditRow[]>(`/audit?${params}&offset=${pageParam}`),
    initialPageParam: 0,
    getNextPageParam: (last, pages) => (last.length === PAGE ? pages.length * PAGE : undefined),
  });
  const entries = data?.pages.flat();

  const filtered =
    !!studentId || actor !== ALL || category !== ALL || !!dateFrom || !!dateTo || !!text.trim();
  const clear = () => {
    setStudentId("");
    setActor(ALL);
    setCategory(ALL);
    setDateFrom("");
    setDateTo("");
    setText("");
  };

  return (
    <div className="space-y-6">
      <h1 className="text-3xl">Auditoría</h1>

      <div className="grid gap-3 rounded-md border bg-card p-4 sm:grid-cols-2 lg:grid-cols-3">
        <div className="grid gap-1">
          <Label>Alumno</Label>
          <SearchableSelect
            value={studentId}
            onChange={setStudentId}
            options={(students ?? []).map((s) => ({
              value: s.id,
              label: s.full_name,
              hint: s.enrollment_number || s.curp,
            }))}
            placeholder="Todos los alumnos"
            searchPlaceholder="Nombre, matrícula o CURP…"
          />
        </div>
        <div className="grid gap-1">
          <Label>Tipo de movimiento</Label>
          <Select value={category} onValueChange={setCategory}>
            <SelectTrigger className="w-full">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value={ALL}>Todos</SelectItem>
              {filters?.categories.map((c) => (
                <SelectItem key={c.code} value={c.code}>
                  {c.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        <div className="grid gap-1">
          <Label>Quién lo hizo</Label>
          <Select value={actor} onValueChange={setActor}>
            <SelectTrigger className="w-full">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value={ALL}>Todos</SelectItem>
              {filters?.actors.map((a) => (
                <SelectItem key={a} value={a}>
                  {a}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        <div className="grid grid-cols-2 gap-2">
          <div className="grid gap-1">
            <Label htmlFor="audit-from">Desde</Label>
            <Input id="audit-from" type="date" value={dateFrom} onChange={(e) => setDateFrom(e.target.value)} />
          </div>
          <div className="grid gap-1">
            <Label htmlFor="audit-to">Hasta</Label>
            <Input id="audit-to" type="date" value={dateTo} onChange={(e) => setDateTo(e.target.value)} />
          </div>
        </div>
        <div className="grid gap-1">
          <Label htmlFor="audit-text">Texto en el detalle</Label>
          <Input
            id="audit-text"
            value={text}
            onChange={(e) => setText(e.target.value)}
            placeholder="Ej. motivo, clave de materia, folio…"
          />
        </div>
        <div className="flex items-end">
          {filtered && (
            <Button variant="outline" onClick={clear}>
              <X className="size-4" /> Quitar filtros
            </Button>
          )}
        </div>
      </div>

      <div className="rounded-md border bg-card">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Fecha</TableHead>
              <TableHead>Quién</TableHead>
              <TableHead>Movimiento</TableHead>
              <TableHead>Alumno</TableHead>
              <TableHead>Detalle</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {isLoading &&
              [1, 2, 3, 4, 5].map((i) => (
                <TableRow key={i}>
                  <TableCell colSpan={5}>
                    <Skeleton className="h-6 w-full" />
                  </TableCell>
                </TableRow>
              ))}
            {entries?.map((e) => (
              <TableRow key={e.id}>
                <TableCell className="whitespace-nowrap text-muted-foreground">
                  {formatDateTime(e.created_at)}
                </TableCell>
                <TableCell className="font-semibold">{e.actor}</TableCell>
                <TableCell>
                  <Badge variant="outline" title={e.action}>
                    {ACTION_LABELS[e.action] ?? e.action}
                  </Badge>
                </TableCell>
                <TableCell className="whitespace-nowrap">
                  {e.student ? (
                    <Link
                      to="/alumnos/$studentId"
                      params={{ studentId: e.student.id }}
                      className="font-semibold hover:underline"
                    >
                      {e.student.full_name}
                      <span className="block text-xs font-normal text-muted-foreground" data-numeric>
                        {e.student.enrollment_number}
                      </span>
                    </Link>
                  ) : (
                    "—"
                  )}
                </TableCell>
                <TableCell className="max-w-lg whitespace-normal break-words text-muted-foreground">
                  {e.detail || "—"}
                </TableCell>
              </TableRow>
            ))}
            {entries && entries.length === 0 && (
              <TableRow>
                <TableCell colSpan={5} className="py-10 text-center text-muted-foreground">
                  {filtered ? "Ningún movimiento con estos filtros" : "Sin registros de auditoría"}
                </TableCell>
              </TableRow>
            )}
          </TableBody>
        </Table>
      </div>
      {hasNextPage && (
        <div className="flex justify-center">
          <Button variant="outline" onClick={() => fetchNextPage()} disabled={isFetchingNextPage}>
            {isFetchingNextPage ? "Cargando…" : "Cargar más"}
          </Button>
        </div>
      )}
    </div>
  );
}
