// Mostrar un botón solo a quien su rol le permite usarlo. Mirrors the permission
// the server asks for on that action (api/deps.py): a role with only «ver» doesn't
// see buttons that would end in «no tienes permiso».
import type { ReactNode } from "react";
import { useQuery } from "@tanstack/react-query";
import { api } from "@/api/client";
import { queryKeys } from "@/api/query-keys";
import type { UserPublic } from "@/api/types";
import { can } from "@/lib/teacher";

/** Who may do each kind of change — the same lists as the server's Can…Edit. */
export const EDIT = {
  alumnos: ["alumnos.editar"],
  inscripciones: ["inscripciones.editar", "alumnos.editar"],
  // inscribir, cambiar de grupo, dar de baja materias, reingreso
  movimientos: ["grupos.editar", "alumnos.editar", "inscripciones.editar"],
  justificantes: ["asistencias.editar", "alumnos.editar"],
  profesores: ["profesores.editar"],
  programas: ["programas.editar"],
  grupos: ["grupos.editar"],
  egresados: ["egresados.editar"],
  calificaciones: ["calificaciones.editar"],
  asistencias: ["asistencias.editar"],
  tesoreria: ["tesoreria.editar"],
  periodos: ["periodos.editar"],
  planteles: ["planteles.editar"],
  configuracion: ["configuracion.editar"],
  usuarios: ["usuarios.editar"],
  roles: ["roles.editar"],
  // acciones especiales
  kardex: ["kardex_corregir"],
  rvoe: ["rvoe_cambio"],
  promocion: ["promocion_ciclo"],
  actas: ["actas"],
  cancelarPagos: ["pagos_cancelar"],
  becas: ["becas_autorizar"],
} as const;

export type Permissions = readonly string[];

/** `allowed(EDIT.alumnos)`: whether the signed-in user has any of those permissions. */
export function useAllowed(): (permissions: Permissions) => boolean {
  const { data: me } = useQuery({
    queryKey: queryKeys.me,
    queryFn: () => api<UserPublic>("/auth/me"),
  });
  return (permissions) => permissions.some((p) => can(me, p));
}

/** Renders its children only for who has any of `any`. */
export function Allowed({ any, children }: { any: Permissions; children: ReactNode }) {
  const allowed = useAllowed();
  return allowed(any) ? <>{children}</> : null;
}
