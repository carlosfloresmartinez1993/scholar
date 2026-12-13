// Elegir un alumno buscándolo en el servidor mientras se escribe: no carga la lista
// completa, así funciona igual con 500 que con 50,000 alumnos.
import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Check, ChevronsUpDown, Loader2, Search, X } from "lucide-react";
import { api } from "@/api/client";
import type { Student } from "@/api/types";
import { useDebouncedValue } from "@/lib/use-debounced";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { cn } from "@/lib/utils";

const RESULTS = 20;

export function StudentPicker({
  value,
  onChange,
  filters = {},
  placeholder = "Buscar alumno…",
  clearable = false,
  className,
}: {
  value: string;
  onChange: (id: string) => void;
  /** extra filters of /students, e.g. campus_id, carrera_of_plan_version_id */
  filters?: Record<string, string>;
  placeholder?: string;
  /** shows an × to go back to «nobody» (e.g. «Todos los alumnos» in a filter) */
  clearable?: boolean;
  className?: string;
}) {
  const [open, setOpen] = useState(false);
  const [text, setText] = useState("");
  const q = useDebouncedValue(text.trim());

  const params = new URLSearchParams({ ...filters, limit: String(RESULTS) });
  if (q) params.set("q", q);
  const { data: found, isFetching } = useQuery({
    queryKey: ["students", "picker", params.toString()],
    queryFn: () => api<Student[]>(`/students?${params.toString()}`),
    enabled: open,
  });
  // the chosen one's name, also when it arrives already chosen (e.g. from a link)
  const { data: chosen } = useQuery({
    queryKey: ["students", "one", value],
    queryFn: () => api<Student>(`/students/${value}`),
    enabled: !!value,
    staleTime: 60_000,
  });

  const pick = (id: string) => {
    onChange(id);
    setOpen(false);
  };

  return (
    <div className={cn("flex gap-1", className)}>
      <Popover
        open={open}
        onOpenChange={(v) => {
          setOpen(v);
          if (v) setText("");
        }}
      >
        <PopoverTrigger asChild>
          <Button
            type="button"
            variant="outline"
            role="combobox"
            aria-expanded={open}
            className="min-w-0 flex-1 justify-between font-normal"
          >
            <span className={cn("truncate", !(value && chosen) && "text-muted-foreground")}>
              {value && chosen ? chosen.full_name : placeholder}
            </span>
            <ChevronsUpDown className="size-4 shrink-0 text-muted-foreground" />
          </Button>
        </PopoverTrigger>
        <PopoverContent align="start" className="w-[--radix-popover-trigger-width] min-w-72 p-0">
          <div className="relative border-b p-2">
            <Search className="pointer-events-none absolute left-4 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
            <Input
              autoFocus
              value={text}
              onChange={(e) => setText(e.target.value)}
              placeholder="Nombre, matrícula, número de control o CURP…"
              className="h-8 pl-8"
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  e.preventDefault();
                  if (found?.length === 1) pick(found[0]!.id);
                }
              }}
            />
            {isFetching && (
              <Loader2 className="absolute right-4 top-1/2 size-4 -translate-y-1/2 animate-spin text-muted-foreground" />
            )}
          </div>
          <div className="max-h-64 overflow-y-auto p-1">
            {(found ?? []).map((s) => (
              <button
                key={s.id}
                type="button"
                onClick={() => pick(s.id)}
                className={cn(
                  "flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-sm hover:bg-muted",
                  s.id === value && "bg-muted font-semibold",
                )}
              >
                <Check
                  className={cn("size-4 shrink-0", s.id === value ? "opacity-100" : "opacity-0")}
                />
                <span className="truncate">{s.full_name}</span>
                <span className="ml-auto shrink-0 truncate text-xs text-muted-foreground">
                  {s.enrollment_number || s.curp}
                </span>
              </button>
            ))}
            {found && found.length === 0 && (
              <p className="px-2 py-4 text-center text-sm text-muted-foreground">
                {q ? `Sin resultados para «${q}»` : "No hay alumnos"}
              </p>
            )}
            {found && found.length === RESULTS && (
              <p className="px-2 py-2 text-center text-xs text-muted-foreground">
                Se muestran los primeros {RESULTS}. Escribe más para afinar la búsqueda.
              </p>
            )}
          </div>
        </PopoverContent>
      </Popover>
      {clearable && value && (
        <Button
          type="button"
          variant="ghost"
          size="icon"
          aria-label="Quitar el alumno elegido"
          onClick={() => onChange("")}
        >
          <X className="size-4" />
        </Button>
      )}
    </div>
  );
}
