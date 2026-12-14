// Tesorería: el usuario y la institución, que usan varias secciones de la caja.
import { useQuery } from "@tanstack/react-query";
import { api } from "@/api/client";
import { queryKeys } from "@/api/query-keys";
import type { Institution, UserPublic } from "@/api/types";

export function useMe() {
  return useQuery({ queryKey: queryKeys.me, queryFn: () => api<UserPublic>("/auth/me") });
}

export function useInstitution() {
  return useQuery({
    queryKey: queryKeys.institution,
    queryFn: () => api<Institution>("/catalog/institution"),
  });
}
