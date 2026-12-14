// Ficha del alumno · pestaña «Documentos»: expediente, subir y emitir documentos.
import { useEffect, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import {
  Check,
  Eye,
  FilePlus,
  FileText,
  Printer,
  TriangleAlertIcon,
  Upload,
  X,
} from "lucide-react";
import { api, apiUpload, ApiError } from "@/api/client";
import { queryKeys } from "@/api/query-keys";
import type {
  Expediente,
  IssuedDocumentKind,
  PlanEnrollment,
  Requirement,
  Student,
} from "@/api/types";
import { printConstancia } from "@/lib/constancia-print";
import { type FichaAction } from "@/components/student-ficha";
import {
  formatDate,
  formatDateTime,
  formatMoney,
  ISSUED_DOC_KIND_LABELS,
  REVIEW_STATUS_LABELS,
} from "@/lib/format";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Skeleton } from "@/components/ui/skeleton";
import { Card, CardContent } from "@/components/ui/card";
import { EmptyState } from "@/components/empty-state";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Allowed, EDIT } from "@/components/allowed";
import { usePlanVersionLabels } from "@/components/ficha/academico-tab";

const NONE = "__none__";

// --- Expediente --------------------------------------------------------------

export function ExpedienteTab({
  student,
  action,
  onActionDone,
}: {
  student: Student;
  action: FichaAction | null;
  onActionDone: () => void;
}) {
  const queryClient = useQueryClient();
  const { data: expediente, isLoading, error } = useQuery({
    queryKey: queryKeys.expediente(student.id),
    queryFn: () => api<Expediente>(`/documents/students/${student.id}/expediente`),
  });
  const { data: requirements } = useQuery({
    queryKey: queryKeys.requirements,
    queryFn: () => api<Requirement[]>("/documents/requirements"),
  });

  const [uploadOpen, setUploadOpen] = useState(false);
  const [issueOpen, setIssueOpen] = useState(false);
  useEffect(() => {
    if (action === "emitir") setIssueOpen(true);
    else if (action === "subir") setUploadOpen(true);
    else return;
    onActionDone();
  }, [action, onActionDone]);
  const [rejecting, setRejecting] = useState<string | null>(null);
  const [rejectReason, setRejectReason] = useState("");

  const review = useMutation({
    mutationFn: ({
      documentId,
      status,
      reason,
    }: {
      documentId: string;
      status: "aceptado" | "rechazado";
      reason?: string;
    }) =>
      api(`/documents/student-documents/${documentId}/review`, {
        method: "POST",
        body: JSON.stringify({ status, reject_reason: reason ?? "" }),
      }),
    onSuccess: (_, { status }) => {
      queryClient.invalidateQueries({
        queryKey: queryKeys.expediente(student.id),
      });
      toast.success(
        status === "aceptado" ? "Documento aceptado" : "Documento rechazado",
      );
      setRejecting(null);
      setRejectReason("");
    },
    onError: (e) =>
      toast.error(e instanceof ApiError ? e.message : "Error al revisar"),
  });

  if (error) {
    return (
      <EmptyState
        icon={TriangleAlertIcon}
        title="No se pudo cargar el expediente"
        description={
          error instanceof ApiError ? error.message : "Intenta de nuevo más tarde."
        }
      />
    );
  }
  if (isLoading || !expediente) {
    return <Skeleton className="h-64 w-full rounded-md" />;
  }

  return (
    <div className="space-y-6">
      {expediente.overdue_balance > 0 && (
        <p className="rounded-md border border-destructive/40 bg-red-50 px-4 py-3 text-sm font-semibold text-destructive dark:bg-destructive/10">
          El alumno tiene adeudo vencido por{" "}
          {formatMoney(expediente.overdue_balance)}. La emisión de documentos
          oficiales puede estar bloqueada.
        </p>
      )}

      <div className="grid gap-6 lg:grid-cols-2">
        <Card className="rounded-md">
          <CardContent className="space-y-3 p-6">
            <h2 className="text-lg font-bold">Checklist de requisitos</h2>
            {expediente.checklist.length === 0 && (
              <p className="text-sm text-muted-foreground">
                No hay requisitos configurados.
              </p>
            )}
            {expediente.checklist.map((item) => (
              <div
                key={item.requirement_id}
                className="flex items-center gap-3 text-sm"
              >
                {item.delivered ? (
                  <Check className="size-4 text-green-600" />
                ) : (
                  <X className="size-4 text-destructive" />
                )}
                <span className="font-semibold">{item.name}</span>
                <span className="ml-auto flex gap-2">
                  {item.required && <Badge variant="outline">Obligatorio</Badge>}
                  <Badge variant={item.delivered ? "secondary" : "destructive"}>
                    {item.delivered ? "Entregado" : "Pendiente"}
                  </Badge>
                </span>
              </div>
            ))}
          </CardContent>
        </Card>

        <Card className="rounded-md">
          <CardContent className="space-y-3 p-6">
            <div className="flex items-center justify-between">
              <h2 className="text-lg font-bold">Documentos emitidos</h2>
              <Allowed any={EDIT.alumnos}>
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => setIssueOpen(true)}
                >
                  <FilePlus className="size-4" /> Emitir documento
                </Button>
              </Allowed>
            </div>
            {expediente.issued_documents.length === 0 && (
              <p className="text-sm text-muted-foreground">
                Sin documentos emitidos.
              </p>
            )}
            {expediente.issued_documents.map((d) => (
              <div key={d.id} className="flex items-center gap-3 text-sm">
                <FileText className="size-4 text-muted-foreground" />
                <span className="font-semibold">
                  {ISSUED_DOC_KIND_LABELS[d.kind]}
                </span>
                <span className="ml-auto text-muted-foreground" data-numeric>
                  {d.folio}
                </span>
                <span className="text-muted-foreground">
                  {formatDate(d.issued_at)}
                </span>
                {d.kind === "constancia_estudios" && (
                  <Button
                    variant="ghost"
                    size="icon-sm"
                    aria-label={`Imprimir ${d.folio}`}
                    title="Imprimir"
                    onClick={() => void printConstancia(d.payload, d.folio, d.issued_at)}
                  >
                    <Printer className="size-4" />
                  </Button>
                )}
              </div>
            ))}
          </CardContent>
        </Card>
      </div>

      <section className="space-y-3">
        <div className="flex items-center justify-between">
          <h2 className="text-xl font-bold">Documentos entregados</h2>
          <Allowed any={EDIT.alumnos}>
            <Button variant="outline" onClick={() => setUploadOpen(true)}>
              <Upload className="size-4" /> Subir documento
            </Button>
          </Allowed>
        </div>
        <div className="rounded-md border bg-card">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Documento</TableHead>
                <TableHead>Archivo</TableHead>
                <TableHead>Versión</TableHead>
                <TableHead>Subido</TableHead>
                <TableHead>Revisión</TableHead>
                <TableHead className="w-40" />
              </TableRow>
            </TableHeader>
            <TableBody>
              {expediente.documents.map((d) => (
                <TableRow key={d.id}>
                  <TableCell className="font-semibold">{d.title}</TableCell>
                  <TableCell className="max-w-52 truncate text-muted-foreground">
                    {d.filename}
                  </TableCell>
                  <TableCell data-numeric>v{d.version}</TableCell>
                  <TableCell className="text-muted-foreground">
                    {formatDateTime(d.uploaded_at)}
                  </TableCell>
                  <TableCell>
                    <Badge
                      variant={
                        d.status === "aceptado"
                          ? "default"
                          : d.status === "rechazado"
                            ? "destructive"
                            : "outline"
                      }
                      title={d.reject_reason || undefined}
                    >
                      {REVIEW_STATUS_LABELS[d.status]}
                    </Badge>
                  </TableCell>
                  <TableCell className="whitespace-nowrap">
                    <Button variant="ghost" size="sm" asChild>
                      <a
                        href={`/api/v1/documents/files/${d.id}`}
                        target="_blank"
                        rel="noreferrer"
                      >
                        <Eye className="size-4" /> Ver
                      </a>
                    </Button>
                    {d.status === "pendiente" && (
                      <>
                        <Allowed any={EDIT.alumnos}>
                          <Button
                            variant="ghost"
                            size="sm"
                            disabled={review.isPending}
                            onClick={() =>
                              review.mutate({
                                documentId: d.id,
                                status: "aceptado",
                              })
                            }
                          >
                            <Check className="size-4 text-green-600" /> Aceptar
                          </Button>
                        </Allowed>
                        <Allowed any={EDIT.alumnos}>
                          <Button
                            variant="ghost"
                            size="sm"
                            disabled={review.isPending}
                            onClick={() => setRejecting(d.id)}
                          >
                            <X className="size-4 text-destructive" /> Rechazar
                          </Button>
                        </Allowed>
                      </>
                    )}
                  </TableCell>
                </TableRow>
              ))}
              {expediente.documents.length === 0 && (
                <TableRow>
                  <TableCell
                    colSpan={6}
                    className="py-8 text-center text-muted-foreground"
                  >
                    Sin documentos entregados
                  </TableCell>
                </TableRow>
              )}
            </TableBody>
          </Table>
        </div>
      </section>

      <UploadDocumentDialog
        open={uploadOpen}
        onOpenChange={setUploadOpen}
        student={student}
        requirements={requirements ?? []}
      />
      <IssueDocumentDialog
        open={issueOpen}
        onOpenChange={setIssueOpen}
        student={student}
      />

      <Dialog
        open={!!rejecting}
        onOpenChange={(v) => {
          if (!v) setRejecting(null);
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Rechazar documento</DialogTitle>
          </DialogHeader>
          <form
            className="grid gap-4"
            onSubmit={(e) => {
              e.preventDefault();
              if (rejecting)
                review.mutate({
                  documentId: rejecting,
                  status: "rechazado",
                  reason: rejectReason,
                });
            }}
          >
            <div className="grid gap-2">
              <Label htmlFor="reject-reason">Motivo de rechazo</Label>
              <Textarea
                id="reject-reason"
                required
                value={rejectReason}
                onChange={(e) => setRejectReason(e.target.value)}
              />
            </div>
            <DialogFooter>
              <Button
                type="submit"
                variant="destructive"
                className="font-bold"
                disabled={review.isPending}
              >
                {review.isPending ? "Rechazando…" : "Rechazar"}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}

function UploadDocumentDialog({
  open,
  onOpenChange,
  student,
  requirements,
}: {
  open: boolean;
  onOpenChange: (v: boolean) => void;
  student: Student;
  requirements: Requirement[];
}) {
  const queryClient = useQueryClient();
  const [title, setTitle] = useState("");
  const [requirementId, setRequirementId] = useState(NONE);
  const [file, setFile] = useState<File | null>(null);

  const upload = useMutation({
    mutationFn: () => {
      const form = new FormData();
      form.append("file", file!);
      const params = new URLSearchParams({ title });
      if (requirementId !== NONE) params.set("requirement_id", requirementId);
      return apiUpload(
        `/documents/students/${student.id}/documents?${params}`,
        form,
      );
    },
    onSuccess: () => {
      queryClient.invalidateQueries({
        queryKey: queryKeys.expediente(student.id),
      });
      toast.success("Documento subido");
      setTitle("");
      setRequirementId(NONE);
      setFile(null);
      onOpenChange(false);
    },
    onError: (e) =>
      toast.error(e instanceof ApiError ? e.message : "Error al subir"),
  });

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Subir documento</DialogTitle>
        </DialogHeader>
        <form
          className="grid gap-4"
          onSubmit={(e) => {
            e.preventDefault();
            if (!file) {
              toast.error("Seleccione un archivo");
              return;
            }
            upload.mutate();
          }}
        >
          <div className="grid gap-2">
            <Label htmlFor="u-title">Título</Label>
            <Input
              id="u-title"
              required
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="Acta de nacimiento"
            />
          </div>
          <div className="grid gap-2">
            <Label>Requisito (opcional)</Label>
            <Select
              value={requirementId}
              onValueChange={(v) => {
                setRequirementId(v);
                // default the title to the requirement name (unless already typed)
                const r = requirements.find((x) => x.id === v);
                if (r && !title.trim()) setTitle(r.name);
              }}
            >
              <SelectTrigger className="w-full">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value={NONE}>Sin requisito asociado</SelectItem>
                {requirements.map((r) => (
                  <SelectItem key={r.id} value={r.id}>
                    {r.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div className="grid gap-2">
            <Label htmlFor="u-file">Archivo</Label>
            <Input
              id="u-file"
              type="file"
              required
              onChange={(e) => setFile(e.target.files?.[0] ?? null)}
            />
          </div>
          <DialogFooter>
            <Button
              type="submit"
              className="font-bold"
              disabled={upload.isPending}
            >
              {upload.isPending ? "Subiendo…" : "Subir"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function IssueDocumentDialog({
  open,
  onOpenChange,
  student,
}: {
  open: boolean;
  onOpenChange: (v: boolean) => void;
  student: Student;
}) {
  const queryClient = useQueryClient();
  const [kind, setKind] = useState<IssuedDocumentKind>("constancia_estudios");
  const [planVersionId, setPlanVersionId] = useState(NONE);
  const [notes, setNotes] = useState("");

  const { data: enrollments } = useQuery({
    queryKey: queryKeys.planEnrollments(student.id),
    queryFn: () =>
      api<PlanEnrollment[]>(`/students/${student.id}/plan-enrollments`),
    enabled: open,
  });
  // a student usually has one plan — default to it instead of "sin plan"
  useEffect(() => {
    if (planVersionId === NONE && enrollments?.length === 1) {
      setPlanVersionId(enrollments[0].plan_version_id);
    }
  }, [enrollments, planVersionId]);
  const planVersionLabels = usePlanVersionLabels();

  const issue = useMutation({
    mutationFn: () =>
      api<{ folio: string; payload: string; issued_at: string; kind: string }>(`/documents/issue`, {
        method: "POST",
        body: JSON.stringify({
          student_id: student.id,
          kind,
          plan_version_id: planVersionId === NONE ? null : planVersionId,
          notes,
        }),
      }),
    onSuccess: (doc) => {
      queryClient.invalidateQueries({
        queryKey: queryKeys.expediente(student.id),
      });
      toast.success(`Documento emitido con folio ${doc.folio}`);
      onOpenChange(false);
      // the constancia de estudios comes out ready to print (or save as PDF)
      if (doc.kind === "constancia_estudios") void printConstancia(doc.payload, doc.folio, doc.issued_at);
    },
    onError: (e) =>
      toast.error(
        e instanceof ApiError && e.status === 409
          ? `Emisión bloqueada: ${e.message}`
          : e instanceof ApiError
            ? e.message
            : "Error al emitir",
      ),
  });

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Emitir documento oficial</DialogTitle>
          <DialogDescription>
            Se asignará un folio consecutivo. Si el alumno tiene adeudo vencido
            la emisión será rechazada.
          </DialogDescription>
        </DialogHeader>
        <form
          className="grid gap-4"
          onSubmit={(e) => {
            e.preventDefault();
            issue.mutate();
          }}
        >
          <div className="grid gap-2">
            <Label>Tipo de documento</Label>
            <Select
              value={kind}
              onValueChange={(v) => setKind(v as IssuedDocumentKind)}
            >
              <SelectTrigger className="w-full">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {(
                  Object.keys(ISSUED_DOC_KIND_LABELS) as IssuedDocumentKind[]
                ).map((k) => (
                  <SelectItem key={k} value={k}>
                    {ISSUED_DOC_KIND_LABELS[k]}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div className="grid gap-2">
            <Label>Plan de estudios (para kárdex y certificados)</Label>
            <Select value={planVersionId} onValueChange={setPlanVersionId}>
              <SelectTrigger className="w-full">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value={NONE}>Sin plan específico</SelectItem>
                {enrollments?.map((en) => (
                  <SelectItem key={en.id} value={en.plan_version_id}>
                    {planVersionLabels.get(en.plan_version_id) ??
                      en.plan_version_id}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div className="grid gap-2">
            <Label htmlFor="i-notes">Notas</Label>
            <Input
              id="i-notes"
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
            />
          </div>
          <DialogFooter>
            <Button
              type="submit"
              className="font-bold"
              disabled={issue.isPending}
            >
              {issue.isPending ? "Emitiendo…" : "Emitir"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
