// Fotografía de un usuario (profesores y personal): the avatar with initials as
// fallback, and the dialog to take or upload it (same camera/file capture as the
// student's photo).
import { useEffect, useState } from "react";
import { useMutation } from "@tanstack/react-query";
import { toast } from "sonner";
import { ApiError } from "@/api/client";
import { PhotoCapture } from "@/components/photo-capture";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { cn } from "@/lib/utils";

function initials(name: string): string {
  const parts = name.trim().split(/\s+/);
  return ((parts[0]?.[0] ?? "") + (parts[1]?.[0] ?? "")).toUpperCase() || "?";
}

export function UserAvatar({
  userId,
  name,
  hasPhoto,
  version,
  className,
}: {
  userId: string;
  name: string;
  hasPhoto?: boolean;
  version?: number; // bump after an upload to skip the browser cache
  className?: string;
}) {
  const [failed, setFailed] = useState(false);
  useEffect(() => setFailed(false), [userId, version, hasPhoto]);
  if (!hasPhoto || failed) {
    return (
      <span
        aria-hidden
        className={cn(
          "flex shrink-0 select-none items-center justify-center rounded-full bg-muted font-bold text-muted-foreground",
          className,
        )}
      >
        {initials(name)}
      </span>
    );
  }
  return (
    <img
      src={`/api/v1/users/${userId}/photo${version ? `?v=${version}` : ""}`}
      alt={`Fotografía de ${name}`}
      onError={() => setFailed(true)}
      className={cn("shrink-0 rounded-full object-cover", className)}
    />
  );
}

export function photoForm(blob: Blob): FormData {
  const form = new FormData();
  form.append("file", blob, blob.type === "image/png" ? "foto.png" : "foto.jpg");
  return form;
}

export function UserPhotoDialog({
  open,
  onOpenChange,
  title,
  name,
  upload,
  onSaved,
}: {
  open: boolean;
  onOpenChange: (v: boolean) => void;
  title: string;
  name: string;
  upload: (blob: Blob) => Promise<unknown>;
  onSaved?: () => void;
}) {
  const [blob, setBlob] = useState<Blob | null>(null);
  const save = useMutation({
    mutationFn: () => upload(blob!),
    onSuccess: () => {
      toast.success("Fotografía guardada");
      setBlob(null);
      onSaved?.();
      onOpenChange(false);
    },
    onError: (e) => toast.error(e instanceof ApiError ? e.message : "No se pudo guardar la foto"),
  });
  return (
    <Dialog
      open={open}
      onOpenChange={(v) => {
        if (!v) setBlob(null);
        onOpenChange(v);
      }}
    >
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription>{name}</DialogDescription>
        </DialogHeader>
        {open && <PhotoCapture value={blob} onChange={setBlob} />}
        <DialogFooter>
          <Button className="font-bold" disabled={!blob || save.isPending} onClick={() => save.mutate()}>
            {save.isPending ? "Guardando…" : "Guardar"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
