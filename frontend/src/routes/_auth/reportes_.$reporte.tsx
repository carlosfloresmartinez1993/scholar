// Un reporte del catálogo, en su propia dirección (/reportes/reprobados, …).
import { createFileRoute, Link } from "@tanstack/react-router";
import { ArrowLeft, FileQuestion } from "lucide-react";
import { REPORTS, useVisibleReports } from "@/lib/reports-catalog";
import { EmptyState } from "@/components/empty-state";
import { Button } from "@/components/ui/button";

export const Route = createFileRoute("/_auth/reportes_/$reporte")({
  component: ReportPage,
});

function ReportPage() {
  const { reporte } = Route.useParams();
  const visible = useVisibleReports();
  const report = visible.find((r) => r.id === reporte);
  const exists = REPORTS.some((r) => r.id === reporte);

  return (
    <div className="space-y-4">
      <Link
        to="/reportes"
        className="inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground"
      >
        <ArrowLeft className="h-4 w-4" />
        Todos los reportes
      </Link>
      {report ? (
        // key: going from one report to another starts with clean filters
        <div key={report.id}>{report.render()}</div>
      ) : (
        <EmptyState
          icon={FileQuestion}
          title={exists ? "No tienes acceso a este reporte" : "Ese reporte no existe"}
          description={
            exists
              ? "Tu rol no incluye esta sección de reportes."
              : "Puede que el enlace esté mal escrito."
          }
        >
          <Button variant="outline" asChild>
            <Link to="/reportes">Ver los reportes</Link>
          </Button>
        </EmptyState>
      )}
    </div>
  );
}
