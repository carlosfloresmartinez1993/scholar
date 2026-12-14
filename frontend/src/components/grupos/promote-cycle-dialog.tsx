// Grupos · «Promoción de ciclo»: pasa a los alumnos al siguiente cuatrimestre.
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { ApiError, promoteCycle } from "@/api/client";
import { queryKeys } from "@/api/query-keys";
import type { PromoteCycleResult } from "@/api/types";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";

// --- Cycle promotion -----------------------------------------

export function PromoteCycleDialog({
  open,
  onOpenChange,
}: {
  open: boolean;
  onOpenChange: (v: boolean) => void;
}) {
  const queryClient = useQueryClient();
  const preview = useQuery({
    queryKey: queryKeys.promoteCyclePreview,
    queryFn: () => promoteCycle(true),
    enabled: open,
    staleTime: 0,
  });

  const run = useMutation({
    mutationFn: () => promoteCycle(false),
    onSuccess: (r: PromoteCycleResult) => {
      toast.success(
        `${r.promoted_count} promovidos, ${r.skipped_count} omitidos`,
      );
      queryClient.invalidateQueries({ queryKey: ["groups"] });
      preview.refetch();
    },
    onError: (e) =>
      toast.error(e instanceof ApiError ? e.message : "Error al promover"),
  });

  const data = preview.data;
  const isEmpty =
    data && data.promoted_count === 0 && data.skipped_count === 0;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[85vh] max-w-3xl overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Promoción de ciclo</DialogTitle>
          <DialogDescription>
            Mueve a los alumnos que acreditaron y continúan al grupo del siguiente
            cuatrimestre y les genera el cargo de reinscripción. Normalmente se ejecuta de forma
            automática antes de cada cuatrimestre; esta es una vista previa y
            ejecución manual.
          </DialogDescription>
        </DialogHeader>

        {preview.isLoading && <Skeleton className="h-24 w-full" />}
        {preview.isError && (
          <p className="text-sm text-destructive">
            No se pudo cargar la vista previa.
          </p>
        )}

        {data && (
          <div className="space-y-4">
            {isEmpty ? (
              <p className="py-6 text-center text-muted-foreground">
                No hay alumnos por promover en este momento.
              </p>
            ) : (
              <>
                <p className="text-sm">
                  <span className="font-semibold" data-numeric>
                    {data.promoted_count}
                  </span>{" "}
                  alumnos se promoverán ·{" "}
                  <span className="font-semibold" data-numeric>
                    {data.skipped_count}
                  </span>{" "}
                  omitidos
                </p>

                {data.promoted.length > 0 && (
                  <div className="rounded-md border bg-card">
                    <Table>
                      <TableHeader>
                        <TableRow>
                          <TableHead>Alumno</TableHead>
                          <TableHead>Matrícula</TableHead>
                          <TableHead>Grupo destino</TableHead>
                          <TableHead>Ciclo</TableHead>
                          <TableHead>Nota</TableHead>
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {data.promoted.map((p, i) => (
                          <TableRow key={`p-${i}`}>
                            <TableCell className="font-semibold">
                              {p.student}
                            </TableCell>
                            <TableCell data-numeric>{p.matricula}</TableCell>
                            <TableCell data-numeric>{p.target_group}</TableCell>
                            <TableCell>{p.term ?? "—"}</TableCell>
                            {/* e.g. «avanza con 2 reprobada(s)» (reglamento) */}
                            <TableCell className="text-muted-foreground">
                              {p.reason ?? "—"}
                            </TableCell>
                          </TableRow>
                        ))}
                      </TableBody>
                    </Table>
                  </div>
                )}

                {data.skipped.length > 0 && (
                  <div className="rounded-md border bg-card">
                    <Table>
                      <TableHeader>
                        <TableRow>
                          <TableHead>Alumno</TableHead>
                          <TableHead>Matrícula</TableHead>
                          <TableHead>Motivo</TableHead>
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {data.skipped.map((p, i) => (
                          <TableRow key={`s-${i}`}>
                            <TableCell className="font-semibold">
                              {p.student}
                            </TableCell>
                            <TableCell data-numeric>{p.matricula}</TableCell>
                            <TableCell className="text-muted-foreground">
                              {p.reason ?? "—"}
                            </TableCell>
                          </TableRow>
                        ))}
                      </TableBody>
                    </Table>
                  </div>
                )}
              </>
            )}
          </div>
        )}

        <DialogFooter>
          <Button
            className="font-bold"
            disabled={
              run.isPending ||
              preview.isFetching ||
              preview.isError ||
              !data ||
              isEmpty
            }
            onClick={() => run.mutate()}
          >
            {run.isPending ? "Promoviendo…" : "Promover y facturar"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
