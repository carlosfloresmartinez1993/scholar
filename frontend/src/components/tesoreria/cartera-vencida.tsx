// Tesorería · cartera vencida: la lista de trabajo del cajero.
import { useMemo, useState } from "react";
import { useNavigate } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { Check, ChevronLeft, ChevronRight } from "lucide-react";
import { api } from "@/api/client";
import { queryKeys } from "@/api/query-keys";
import type { AgingRow } from "@/api/types";
import { formatMoney } from "@/lib/format";
import { EmptyState } from "@/components/empty-state";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Allowed, EDIT } from "@/components/allowed";

// --- Cartera vencida: the cashier's work queue ----------------------------------------

type AgingBucket = AgingRow["bucket"];

const CARTERA_PAGE_SIZE = 5;

export function CarteraVencidaSection() {
  const navigate = useNavigate();
  const [page, setPage] = useState(0);
  const { data: aging, isLoading, isError, refetch } = useQuery({
    queryKey: queryKeys.aging,
    queryFn: () => api<AgingRow[]>("/treasury/reports/aging"),
  });

  // Aggregate one row per student across all their overdue charges.
  const rows = useMemo(() => {
    const byStudent = new Map<
      string,
      {
        student_id: string;
        student_name: string;
        enrollment_number: string;
        total: number;
        max_days: number;
        bucket: AgingBucket;
        count: number;
      }
    >();
    for (const r of aging ?? []) {
      const cur = byStudent.get(r.student_id);
      if (cur) {
        cur.total += r.balance;
        cur.count += 1;
        if (r.days_overdue > cur.max_days) {
          cur.max_days = r.days_overdue;
          cur.bucket = r.bucket;
        }
      } else {
        byStudent.set(r.student_id, {
          student_id: r.student_id,
          student_name: r.student_name,
          enrollment_number: r.enrollment_number,
          total: r.balance,
          max_days: r.days_overdue,
          bucket: r.bucket,
          count: 1,
        });
      }
    }
    return [...byStudent.values()].sort((a, b) => b.total - a.total);
  }, [aging]);

  const total = rows.reduce((sum, r) => sum + r.total, 0);
  // 5 per page, biggest debt first; clamp so a shrinking list never strands the page.
  const pages = Math.max(1, Math.ceil(rows.length / CARTERA_PAGE_SIZE));
  const current = Math.min(page, pages - 1);
  const start = current * CARTERA_PAGE_SIZE;
  const pageRows = rows.slice(start, start + CARTERA_PAGE_SIZE);

  if (isError) {
    return (
      <EmptyState
        icon={Check}
        title="No se pudo cargar la cartera vencida"
        description="Ocurrió un error al consultar los cargos. Intente de nuevo."
      >
        <Button variant="outline" onClick={() => refetch()}>
          Reintentar
        </Button>
      </EmptyState>
    );
  }
  // empty state only for a SUCCESSFUL empty response (not a failed/loading one)
  if (!isLoading && !isError && rows.length === 0) {
    return (
      <EmptyState
        icon={Check}
        title="Sin cartera vencida"
        description="Ningún alumno tiene cargos vencidos por cobrar."
      />
    );
  }

  return (
    <section className="space-y-2">
      <h3 className="text-sm font-semibold text-muted-foreground">
        Cartera vencida{" "}
        <span data-numeric>· {formatMoney(total)}</span>
      </h3>
      <div className="rounded-md border bg-card">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Matrícula</TableHead>
              <TableHead>Alumno</TableHead>
              <TableHead># cargos</TableHead>
              <TableHead>Días</TableHead>
              <TableHead>Total vencido</TableHead>
              <TableHead className="text-right">Acción</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {isLoading && (
              <TableRow>
                <TableCell colSpan={6}>
                  <Skeleton className="h-6 w-full" />
                </TableCell>
              </TableRow>
            )}
            {pageRows.map((r) => (
              <TableRow key={r.student_id}>
                <TableCell data-numeric>{r.enrollment_number}</TableCell>
                <TableCell className="font-semibold">{r.student_name}</TableCell>
                <TableCell data-numeric>{r.count}</TableCell>
                <TableCell>
                  <Badge
                    variant={
                      r.bucket === "1-30"
                        ? "outline"
                        : r.bucket === "31-60"
                          ? "secondary"
                          : "destructive"
                    }
                  >
                    {r.max_days} días
                  </Badge>
                </TableCell>
                <TableCell data-numeric className="font-semibold">
                  {formatMoney(r.total)}
                </TableCell>
                <TableCell className="text-right">
                  <Allowed any={EDIT.tesoreria}>
                    <Button
                      size="sm"
                      onClick={() =>
                        navigate({
                          to: "/tesoreria",
                          search: { studentId: r.student_id },
                        })
                      }
                    >
                      Cobrar
                    </Button>
                  </Allowed>
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
        {pages > 1 && (
          <div className="flex items-center justify-between border-t px-3 py-2 text-sm text-muted-foreground">
            <span data-numeric>
              {start + 1}–{Math.min(start + CARTERA_PAGE_SIZE, rows.length)} de{" "}
              {rows.length} alumnos
            </span>
            <div className="flex gap-1">
              <Button
                variant="ghost"
                size="sm"
                aria-label="Página anterior"
                disabled={current === 0}
                onClick={() => setPage(current - 1)}
              >
                <ChevronLeft className="size-4" />
              </Button>
              <Button
                variant="ghost"
                size="sm"
                aria-label="Página siguiente"
                disabled={current >= pages - 1}
                onClick={() => setPage(current + 1)}
              >
                <ChevronRight className="size-4" />
              </Button>
            </div>
          </div>
        )}
      </div>
    </section>
  );
}
