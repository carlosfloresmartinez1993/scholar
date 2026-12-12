// Paginador: «Mostrando 26–50 de 132», page numbers and how many per page. Works
// for lists paged by the server (pass `total`) and for lists already loaded
// (usePaged below cuts them into pages).
import { useEffect, useMemo, useState } from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";

export const PAGE_SIZES = [25, 50, 100];

/** Pages to show: first, last, the current one and its neighbours, «…» between. */
function pageList(page: number, pages: number): (number | "…")[] {
  const shown = new Set([1, pages, page - 1, page, page + 1].filter((p) => p >= 1 && p <= pages));
  const sorted = [...shown].sort((a, b) => a - b);
  const out: (number | "…")[] = [];
  sorted.forEach((p, i) => {
    if (i > 0 && p - sorted[i - 1] > 1) out.push("…");
    out.push(p);
  });
  return out;
}

export function Paginator({
  page,
  pageSize,
  total,
  onPageChange,
  onPageSizeChange,
  className,
}: {
  page: number; // 1-based
  pageSize: number;
  total: number;
  onPageChange: (page: number) => void;
  onPageSizeChange?: (size: number) => void;
  className?: string;
}) {
  const pages = Math.max(1, Math.ceil(total / pageSize));
  if (total === 0) return null;
  const from = (page - 1) * pageSize + 1;
  const to = Math.min(page * pageSize, total);
  return (
    <div className={cn("flex flex-wrap items-center justify-between gap-3 text-sm", className)}>
      <span className="text-muted-foreground" data-numeric>
        Mostrando <b className="text-foreground">{from}–{to}</b> de{" "}
        <b className="text-foreground">{total}</b>
      </span>
      <div className="flex flex-wrap items-center gap-1">
        {onPageSizeChange && (
          <Select value={String(pageSize)} onValueChange={(v) => onPageSizeChange(Number(v))}>
            <SelectTrigger className="mr-2 h-8 w-32" aria-label="Filas por página">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {PAGE_SIZES.map((s) => (
                <SelectItem key={s} value={String(s)}>
                  {s} por página
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        )}
        <Button
          variant="outline"
          size="sm"
          disabled={page <= 1}
          onClick={() => onPageChange(page - 1)}
          aria-label="Página anterior"
        >
          <ChevronLeft className="size-4" /> Anterior
        </Button>
        {pageList(page, pages).map((p, i) =>
          p === "…" ? (
            <span key={`gap-${i}`} className="px-1 text-muted-foreground">
              …
            </span>
          ) : (
            <Button
              key={p}
              size="sm"
              variant={p === page ? "default" : "ghost"}
              className={cn("min-w-8 px-2", p === page && "font-bold")}
              onClick={() => onPageChange(p)}
              aria-current={p === page ? "page" : undefined}
              data-numeric
            >
              {p}
            </Button>
          ),
        )}
        <Button
          variant="outline"
          size="sm"
          disabled={page >= pages}
          onClick={() => onPageChange(page + 1)}
          aria-label="Página siguiente"
        >
          Siguiente <ChevronRight className="size-4" />
        </Button>
      </div>
    </div>
  );
}

/** Page state that goes back to page 1 whenever `resetKey` (filters) changes. */
export function usePageState(resetKey: unknown, initialSize = PAGE_SIZES[0]) {
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(initialSize);
  const key = JSON.stringify(resetKey);
  useEffect(() => setPage(1), [key]);
  return {
    page,
    pageSize,
    setPage,
    setPageSize: (s: number) => {
      setPageSize(s);
      setPage(1);
    },
  };
}

/** A list already loaded, cut into pages. */
export function usePaged<T>(items: T[] | undefined, resetKey: unknown = null) {
  const state = usePageState([resetKey, items?.length ?? 0]);
  const pageItems = useMemo(
    () => (items ?? []).slice((state.page - 1) * state.pageSize, state.page * state.pageSize),
    [items, state.page, state.pageSize],
  );
  return { ...state, pageItems, total: items?.length ?? 0 };
}
