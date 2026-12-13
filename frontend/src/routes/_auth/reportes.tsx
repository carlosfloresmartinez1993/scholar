// Reportes: un catálogo de tarjetas agrupadas por tema. Cada tarjeta abre su
// reporte en /reportes/<id>.
import { useState } from "react";
import { createFileRoute, Link } from "@tanstack/react-router";
import { Search } from "lucide-react";
import { GROUP_ICONS, REPORT_GROUPS, useVisibleReports } from "@/lib/reports-catalog";
import { norm } from "@/components/report-parts";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";

export const Route = createFileRoute("/_auth/reportes")({
  component: ReportesCatalog,
});

function ReportesCatalog() {
  const reports = useVisibleReports();
  const [search, setSearch] = useState("");
  const words = norm(search.trim()).split(/\s+/).filter(Boolean);
  const found = reports.filter((r) => {
    if (!words.length) return true;
    const text = norm(`${r.title} ${r.description} ${r.keywords ?? ""}`);
    return words.every((w) => text.includes(w));
  });

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold">Reportes</h1>
          <p className="text-sm text-muted-foreground">
            Elige un reporte. Todos se filtran y se descargan en Excel o PDF.
          </p>
        </div>
        <div className="relative w-full max-w-sm">
          <Search className="absolute left-2.5 top-2.5 h-4 w-4 text-muted-foreground" />
          <Input
            className="pl-8"
            placeholder="Buscar reporte (ej. reprobados, bajas)"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            autoFocus
          />
        </div>
      </div>

      {!found.length && (
        <p className="text-sm text-muted-foreground">
          Ningún reporte coincide con «{search}».
        </p>
      )}

      {REPORT_GROUPS.map((group) => {
        const items = found.filter((r) => r.group === group.id);
        if (!items.length) return null;
        const GroupIcon = GROUP_ICONS[group.id];
        return (
          <section key={group.id} className="space-y-3">
            <h2 className="flex items-center gap-2 text-sm font-semibold uppercase tracking-wide text-muted-foreground">
              {GroupIcon && <GroupIcon className="h-4 w-4" />}
              {group.label}
            </h2>
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
              {items.map((r) => (
                <Link
                  key={r.id}
                  to="/reportes/$reporte"
                  params={{ reporte: r.id }}
                  className="group rounded-md focus:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                  <Card className="h-full rounded-md transition-colors group-hover:border-primary/60 group-hover:bg-muted/40">
                    <CardContent className="flex gap-3 p-4">
                      <r.icon className="mt-0.5 h-5 w-5 shrink-0 text-primary" />
                      <div>
                        <p className="font-semibold">{r.title}</p>
                        <p className="text-sm text-muted-foreground">{r.description}</p>
                      </div>
                    </CardContent>
                  </Card>
                </Link>
              ))}
            </div>
          </section>
        );
      })}
    </div>
  );
}
