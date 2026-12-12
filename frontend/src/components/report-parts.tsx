// Piezas comunes de los reportes: filtros, totales y descarga en Excel o PDF.
import { useState } from "react";
import { toast } from "sonner";
import { FileSpreadsheet, FileText } from "lucide-react";
import { apiDownload } from "@/api/client";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";

export const ALL = "__all__";

export const norm = (s: string) =>
  s
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase();

/** «Excel» and «PDF»: the server builds the file from `path` + `/excel|pdf?query`. */
export function ExportButtons({
  path,
  query,
  filename,
  disabled,
}: {
  path: string;
  query: string;
  filename: string;
  disabled?: boolean;
}) {
  const [busy, setBusy] = useState<"excel" | "pdf" | null>(null);
  async function download(fmt: "excel" | "pdf") {
    setBusy(fmt);
    try {
      await apiDownload(
        `${path}/${fmt}?${query}`,
        `${filename}.${fmt === "excel" ? "xlsx" : "pdf"}`,
      );
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "No se pudo generar el archivo");
    } finally {
      setBusy(null);
    }
  }
  return (
    <div className="flex gap-2">
      <Button variant="outline" onClick={() => download("excel")} disabled={disabled || !!busy}>
        <FileSpreadsheet className="mr-2 h-4 w-4" />
        {busy === "excel" ? "Generando…" : "Excel"}
      </Button>
      <Button variant="outline" onClick={() => download("pdf")} disabled={disabled || !!busy}>
        <FileText className="mr-2 h-4 w-4" />
        {busy === "pdf" ? "Generando…" : "PDF"}
      </Button>
    </div>
  );
}

export function uniq<T>(values: (T | null | undefined)[]): T[] {
  return [...new Set(values.filter((v): v is T => v !== null && v !== undefined))];
}

export function uniqBy<T>(
  rows: T[],
  key: (r: T) => string | null,
  label: (r: T) => string,
): { value: string; label: string }[] {
  const seen = new Map<string, string>();
  for (const r of rows) {
    const k = key(r);
    if (k && !seen.has(k)) seen.set(k, label(r));
  }
  return [...seen.entries()]
    .map(([value, l]) => ({ value, label: l }))
    .sort((a, b) => a.label.localeCompare(b.label, "es"));
}

export function FilterSelect({
  label,
  value,
  onChange,
  options,
  wide,
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  options: { value: string; label: string }[];
  wide?: boolean;
}) {
  return (
    <div className="space-y-1">
      <Label>{label}</Label>
      <Select value={value} onValueChange={onChange}>
        <SelectTrigger className={wide ? "w-72" : "w-44"}>
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          {options.map((o) => (
            <SelectItem key={o.value} value={o.value}>
              {o.label}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </div>
  );
}

export function Stat({ label, value }: { label: string; value: number | string }) {
  return (
    <Card className="rounded-md">
      <CardContent className="p-4">
        <p className="text-xs uppercase tracking-wide text-muted-foreground">{label}</p>
        <p className="text-2xl font-bold tabular-nums">{value}</p>
      </CardContent>
    </Card>
  );
}

