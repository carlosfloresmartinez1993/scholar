// Grupos: editar o borrar un grupo. La importación del calendario está en
// grupos/calendar-import-dialog.tsx.
import { useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Pencil, Trash2 } from "lucide-react";
import { api, ApiError } from "@/api/client";
import type { Group } from "@/api/types";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Allowed, EDIT } from "@/components/allowed";

const errorText = (e: unknown, fallback: string) => (e instanceof ApiError ? e.message : fallback);

// --- Editar / borrar ------------------------------------------------------------------

export function GroupAdminButtons({ group, onDeleted }: { group: Group; onDeleted: () => void }) {
  const queryClient = useQueryClient();
  const [editing, setEditing] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const remove = useMutation({
    mutationFn: () => api(`/catalog/groups/${group.id}`, { method: "DELETE" }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["groups"] });
      toast.success(`Grupo ${group.code} eliminado`);
      onDeleted();
    },
    onError: (e) => {
      setConfirming(false);
      toast.error(errorText(e, "No se pudo eliminar"), { duration: 8000 });
    },
  });
  return (
    <div className="flex flex-wrap items-center gap-2">
      <Allowed any={EDIT.grupos}>
        <Button variant="outline" size="sm" onClick={() => setEditing(true)}>
          <Pencil className="size-4" /> Editar grupo
        </Button>
      </Allowed>
      <Allowed any={EDIT.grupos}>
        <Button
          variant={confirming ? "destructive" : "outline"}
          size="sm"
          disabled={remove.isPending}
          onClick={() => (confirming ? remove.mutate() : setConfirming(true))}
        >
          <Trash2 className="size-4" /> {confirming ? "Confirmar: eliminar grupo" : "Eliminar grupo"}
        </Button>
      </Allowed>
      {editing && <EditGroupDialog group={group} onClose={() => setEditing(false)} />}
    </div>
  );
}

function EditGroupDialog({ group, onClose }: { group: Group; onClose: () => void }) {
  const queryClient = useQueryClient();
  const [code, setCode] = useState(group.code);
  const [period, setPeriod] = useState(String(group.period_number));
  const [active, setActive] = useState(group.is_active);
  const [capacity, setCapacity] = useState(group.capacity ? String(group.capacity) : "");
  const save = useMutation({
    mutationFn: () =>
      api<Group>(`/catalog/groups/${group.id}`, {
        method: "PATCH",
        body: JSON.stringify({
          code: code.trim(),
          period_number: Number(period),
          is_active: active,
          capacity: capacity.trim() ? Number(capacity) : null,
        }),
      }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["groups"] });
      queryClient.invalidateQueries({ queryKey: ["group-subjects", group.id] });
      toast.success("Grupo actualizado");
      onClose();
    },
    onError: (e) => toast.error(errorText(e, "No se pudo guardar"), { duration: 8000 }),
  });
  return (
    <Dialog open onOpenChange={(v) => !v && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Editar grupo {group.code}</DialogTitle>
          <DialogDescription>
            El cuatrimestre solo cambia mientras el grupo no tenga alumnos; al cambiarlo toma las
            materias de ese cuatrimestre. Un grupo con alumnos se desactiva en lugar de borrarse.
            {group.calendar_group_id ? " Viene del calendario: el calendario no se modifica." : ""}
          </DialogDescription>
        </DialogHeader>
        <form
          className="grid gap-4"
          onSubmit={(e) => {
            e.preventDefault();
            save.mutate();
          }}
        >
          <div className="grid gap-4 sm:grid-cols-3">
            <div className="grid gap-2">
              <Label htmlFor="eg-code">Código</Label>
              <Input
                id="eg-code"
                required
                maxLength={32}
                value={code}
                onChange={(e) => setCode(e.target.value)}
              />
            </div>
            <div className="grid gap-2">
              <Label htmlFor="eg-period">Cuatrimestre</Label>
              <Input
                id="eg-period"
                type="number"
                min={1}
                max={20}
                required
                value={period}
                onChange={(e) => setPeriod(e.target.value)}
              />
            </div>
            <div className="grid gap-2">
              <Label htmlFor="eg-capacity">Cupo (opcional)</Label>
              <Input
                id="eg-capacity"
                type="number"
                min={1}
                max={1000}
                placeholder="Sin límite"
                value={capacity}
                onChange={(e) => setCapacity(e.target.value)}
              />
            </div>
          </div>
          <label className="flex items-center gap-2 text-sm font-medium">
            <Checkbox checked={active} onCheckedChange={(v) => setActive(v === true)} />
            Grupo activo
          </label>
          <DialogFooter>
            <Button type="submit" className="font-bold" disabled={save.isPending || !code.trim()}>
              {save.isPending ? "Guardando…" : "Guardar"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
