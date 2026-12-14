import { createFileRoute } from "@tanstack/react-router";
import { TesoreriaLayout } from "@/components/tesoreria-nav";
import { CajaBody } from "@/components/tesoreria/caja";

// ?studentId= deep-links into Caja with the student preloaded, so "Cobrar"
// anywhere in the app (cartera vencida, ⌘K) is one click away from charging.
export const Route = createFileRoute("/_auth/tesoreria")({
  component: TesoreriaPage,
  validateSearch: (search: Record<string, unknown>): { studentId?: string } =>
    typeof search.studentId === "string" && search.studentId
      ? { studentId: search.studentId }
      : {},
});

function TesoreriaPage() {
  return (
    <div className="space-y-6">
      <h1 className="text-3xl">Tesorería</h1>
      <TesoreriaLayout active="caja">
        <CajaBody />
      </TesoreriaLayout>
    </div>
  );
}
