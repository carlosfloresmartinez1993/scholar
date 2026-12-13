import type {
  BulkIntakeResult,
  BulkIntakeRow,
  RosterParseResult,
  CalendarGroup,
  CalendarProgram,
  CalendarTerm,
  Group,
  Program,
  PromoteCycleResult,
  StudentCalendar,
  Term,
} from "./types";

const BASE_URL = "/api/v1";

let isRefreshing = false;
let refreshPromise: Promise<boolean> | null = null;

// Active campus scope, attached as the X-Campus header on every request. Set by
// CampusProvider; a campus id restricts the request, "__all__" (or null) means
// the all-campus view. The backend enforces membership regardless.
let activeCampus: string | null = null;

export function setActiveCampus(value: string | null): void {
  activeCampus = value;
}

async function attemptRefresh(): Promise<boolean> {
  try {
    const res = await fetch(`${BASE_URL}/auth/refresh`, {
      method: "POST",
      credentials: "include",
    });
    return res.ok;
  } catch {
    return false;
  }
}

export class ApiError extends Error {
  status: number;

  constructor(status: number, message: string) {
    super(message);
    this.name = "ApiError";
    this.status = status;
  }
}

/** The group is full (cupo): the server asks to confirm before going over. */
export function isFullGroup(e: unknown): e is ApiError {
  return e instanceof ApiError && e.status === 409 && e.message.includes("está lleno");
}

/** Runs an inscripción; when the group is full, asks to confirm and repeats it
 * allowing to go over the cupo. Not confirming leaves the error as it was. */
export async function withCapacityConfirm<T>(
  enroll: (allowOverCapacity: boolean) => Promise<T>,
): Promise<T> {
  try {
    return await enroll(false);
  } catch (e) {
    if (isFullGroup(e) && window.confirm(e.message)) return enroll(true);
    throw e;
  }
}

async function parseError(res: Response): Promise<ApiError> {
  // the server's own text is in Spanish; when there is none (a server failure, a
  // proxy page) say it in Spanish instead of the browser's English status text
  const body = await res.json().catch(() => ({}));
  // a validation error (422) is a list: say which data is wrong
  const invalid = Array.isArray(body.detail) ? body.detail[0] : null;
  const field = invalid?.loc?.[invalid.loc.length - 1];
  const detail =
    typeof body.detail === "string"
      ? body.detail
      : field === "email"
        ? "El correo no es válido"
        : invalid
          ? "Revisa los datos capturados"
          : res.status >= 500
            ? "Ocurrió un error en el servidor. Intenta de nuevo; si sigue pasando, avisa a soporte"
            : res.status === 404
              ? "No se encontró lo que buscabas"
              : res.status === 403
                ? "No tienes permiso para hacer esto"
                : "No se pudo completar la operación";
  return new ApiError(res.status, detail);
}

/** The request with the session handled (refresh on 401, logout when suspended);
 * resolves to the successful Response. */
async function request(path: string, options: RequestInit = {}): Promise<Response> {
  const doFetch = () =>
    fetch(`${BASE_URL}${path}`, {
      ...options,
      credentials: "include",
      headers: {
        "Content-Type": "application/json",
        ...(activeCampus ? { "X-Campus": activeCampus } : {}),
        ...options.headers,
      },
    });

  let res = await doFetch();

  if (res.status === 401) {
    // Attempt token refresh (deduplicate concurrent refreshes)
    if (!isRefreshing) {
      isRefreshing = true;
      refreshPromise = attemptRefresh().finally(() => {
        isRefreshing = false;
        refreshPromise = null;
      });
    }

    const refreshed = await refreshPromise;
    if (refreshed) {
      res = await doFetch();
      if (res.ok) return res;
      throw await parseError(res);
    }

    // Refresh failed — redirect to login
    if (window.location.pathname !== "/login") {
      window.location.href = "/login";
    }
    throw new ApiError(401, "No autorizado");
  }

  if (!res.ok) {
    const error = await parseError(res);
    if (res.status === 403 && error.message.startsWith("Tu acceso está suspendido")) {
      await fetch(`${BASE_URL}/auth/logout`, { method: "POST", credentials: "include" }).catch(
        () => undefined,
      );
      if (window.location.pathname !== "/login") window.location.href = "/login";
    }
    throw error;
  }
  return res;
}

export async function api<T>(path: string, options: RequestInit = {}): Promise<T> {
  const res = await request(path, options);
  if (res.status === 204) return undefined as T;
  return res.json();
}

/** Download a file the server generates (Excel, CSV…) with the session and campus. */
export async function apiDownload(path: string, filename: string): Promise<void> {
  const res = await request(path);
  const url = URL.createObjectURL(await res.blob());
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/** One page of a list plus how many match in all (the server's X-Total-Count). */
export interface Page<T> {
  items: T[];
  total: number;
}

export async function apiPage<T>(path: string): Promise<Page<T>> {
  const res = await request(path);
  const items = (await res.json()) as T[];
  const total = Number(res.headers.get("X-Total-Count") ?? items.length);
  return { items, total: Number.isFinite(total) ? total : items.length };
}

// Form-encoded POST (for OAuth2 login)
export async function apiForm<T>(
  path: string,
  body: URLSearchParams,
): Promise<T> {
  const res = await fetch(`${BASE_URL}${path}`, {
    method: "POST",
    credentials: "include",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body,
  });

  if (!res.ok) throw await parseError(res);
  return res.json();
}

// Multipart POST (file uploads)
export async function apiUpload<T>(path: string, form: FormData): Promise<T> {
  const res = await fetch(`${BASE_URL}${path}`, {
    method: "POST",
    credentials: "include",
    headers: activeCampus ? { "X-Campus": activeCampus } : undefined,
    body: form,
  });

  if (!res.ok) throw await parseError(res);
  return res.json();
}

// --- Calendar system (calendar.inue.online) ---------------------------------

export const getCalendarPrograms = () =>
  api<CalendarProgram[]>("/catalog/calendar/programs");

export const getCalendarTerms = () =>
  api<CalendarTerm[]>("/catalog/calendar/terms");

export const importCalendarTerm = (calendarTermId: string) =>
  api<Term>("/catalog/terms/import", {
    method: "POST",
    body: JSON.stringify({ calendar_term_id: calendarTermId }),
  });

export const syncTermCalendar = (termId: string) =>
  api<Term>(`/catalog/terms/${termId}/sync-calendar`, { method: "POST" });

export const getCalendarGroups = (filters?: {
  term_id?: string;
  program_id?: string;
}) => {
  const params = new URLSearchParams();
  if (filters?.term_id) params.set("term_id", filters.term_id);
  if (filters?.program_id) params.set("program_id", filters.program_id);
  const qs = params.toString();
  return api<CalendarGroup[]>(`/catalog/calendar/groups${qs ? `?${qs}` : ""}`);
};

export const linkProgramToCalendar = (
  programId: string,
  calendarProgramId: string | null,
) =>
  api<Program>(`/catalog/programs/${programId}`, {
    method: "PATCH",
    body: JSON.stringify({ calendar_program_id: calendarProgramId }),
  });

export const linkGroupToCalendar = (
  groupId: string,
  calendarGroupId: string | null,
) =>
  api<Group>(`/catalog/groups/${groupId}`, {
    method: "PATCH",
    body: JSON.stringify({ calendar_group_id: calendarGroupId }),
  });

export const getStudentCalendar = (studentId: string) =>
  api<StudentCalendar>(`/students/${studentId}/calendar`);

// --- Cycle promotion (reinscripción) ----------------------------------------

export const promoteCycle = (dryRun: boolean) =>
  api<PromoteCycleResult>(`/students/promote-cycle?dry_run=${dryRun}`, {
    method: "POST",
  });

// --- Onboarding (Inscripciones) ---------------------------------------------

export const parseRoster = (file: File | Blob, filename: string) => {
  const form = new FormData();
  form.append("file", file, filename);
  return apiUpload<RosterParseResult>("/students/bulk-intake/parse", form);
};

export const bulkIntake = (body: {
  group_id: string;
  rows: BulkIntakeRow[];
  override_prerequisites?: boolean;
  waive_enrollment_fee?: boolean;
  allow_over_capacity?: boolean;
}) =>
  api<BulkIntakeResult>("/students/bulk-intake", {
    method: "POST",
    body: JSON.stringify(body),
  });
