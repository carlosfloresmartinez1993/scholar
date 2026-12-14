// Carreras · alta y edición de una carrera y su vínculo con el calendario.
import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { CalendarDays, Plus } from "lucide-react";
import { api, ApiError, getCalendarPrograms, linkProgramToCalendar } from "@/api/client";
import { queryKeys } from "@/api/query-keys";
import type { EducationLevel, Program } from "@/api/types";
import { useEducationLevels } from "@/lib/levels";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Allowed, EDIT, useAllowed } from "@/components/allowed";

// --- Calendar link (calendar.inue.online) ---------------------------------------

const NONE = "__none__";

export function ProgramCalendarLink({ program }: { program: Program }) {
  const queryClient = useQueryClient();
  const { data: calendarPrograms, isError } = useQuery({
    queryKey: queryKeys.calendarPrograms,
    queryFn: getCalendarPrograms,
    retry: false,
  });

  const allowed = useAllowed();
  const link = useMutation({
    mutationFn: (calendarProgramId: string | null) =>
      linkProgramToCalendar(program.id, calendarProgramId),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: queryKeys.programs });
      toast.success("Vinculación con el calendario actualizada");
    },
    onError: (e) =>
      toast.error(e instanceof ApiError ? e.message : "Error al vincular"),
  });

  const linked = calendarPrograms?.find(
    (cp) => cp.id === program.calendar_program_id,
  );

  return (
    <section className="flex flex-wrap items-center gap-3 rounded-md border bg-card px-4 py-3">
      <CalendarDays className="size-4 text-muted-foreground" />
      <span className="text-sm font-semibold">Calendario</span>
      {isError ? (
        <span className="text-sm text-muted-foreground">
          Integración con el calendario no disponible
        </span>
      ) : (
        <>
          {program.calendar_program_id ? (
            <Badge variant="secondary">
              {linked?.name ?? program.calendar_program_id}
            </Badge>
          ) : (
            <span className="text-sm text-muted-foreground">Sin vincular</span>
          )}
          <div className="ml-auto w-72">
            <Select
              value={program.calendar_program_id ?? NONE}
              onValueChange={(v) => link.mutate(v === NONE ? null : v)}
              disabled={link.isPending || !allowed(EDIT.programas)}
            >
              <SelectTrigger className="w-full">
                <SelectValue placeholder="Vincular carrera del calendario" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value={NONE}>Sin vincular</SelectItem>
                {calendarPrograms?.map((cp) => (
                  <SelectItem key={cp.id} value={cp.id}>
                    {cp.name}
                    {cp.rvoe ? ` · RVOE ${cp.rvoe}` : ""}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        </>
      )}
    </section>
  );
}

// --- Programs -----------------------------------------------------------------

export function ProgramDialogButton({
  onCreated,
}: {
  onCreated?: (program: Program) => void;
}) {
  const queryClient = useQueryClient();
  const [open, setOpen] = useState(false);
  const [form, setForm] = useState({
    code: "",
    name: "",
    level: "licenciatura" as EducationLevel,
  });
  const { data: levels } = useEducationLevels();

  const save = useMutation({
    mutationFn: () =>
      api<Program>("/catalog/programs", {
        method: "POST",
        body: JSON.stringify(form),
      }),
    onSuccess: (program) => {
      queryClient.invalidateQueries({ queryKey: queryKeys.programs });
      toast.success("Carrera creada");
      setOpen(false);
      onCreated?.(program);
    },
    onError: (e) =>
      toast.error(e instanceof ApiError ? e.message : "Error al guardar"),
  });

  return (
    <>
      <Allowed any={EDIT.programas}>
        <Button
          className="font-bold"
          onClick={() => {
            setForm({ code: "", name: "", level: "licenciatura" });
            setOpen(true);
          }}
        >
          <Plus className="size-4" /> Nueva carrera
        </Button>
      </Allowed>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Nueva carrera</DialogTitle>
          </DialogHeader>
          <form
            className="grid gap-4"
            onSubmit={(e) => {
              e.preventDefault();
              save.mutate();
            }}
          >
            <div className="grid gap-2">
              <Label htmlFor="p-code">Clave</Label>
              <Input
                id="p-code"
                required
                value={form.code}
                onChange={(e) => setForm({ ...form, code: e.target.value })}
                placeholder="LIC-DER"
              />
            </div>
            <div className="grid gap-2">
              <Label htmlFor="p-name">Nombre</Label>
              <Input
                id="p-name"
                required
                value={form.name}
                onChange={(e) => setForm({ ...form, name: e.target.value })}
                placeholder="Licenciatura en Derecho"
              />
            </div>
            <div className="grid gap-2">
              <Label htmlFor="p-level">Nivel</Label>
              <Select
                value={form.level}
                onValueChange={(v) =>
                  setForm({ ...form, level: v as EducationLevel })
                }
              >
                <SelectTrigger id="p-level" className="w-full">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {levels?.map((l) => (
                    <SelectItem key={l.code} value={l.code}>
                      {l.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <DialogFooter>
              <Button
                type="submit"
                className="font-bold"
                disabled={save.isPending}
              >
                {save.isPending ? "Guardando…" : "Guardar"}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </>
  );
}
