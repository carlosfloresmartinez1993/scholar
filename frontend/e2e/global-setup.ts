// Antes de las pruebas: arma un catálogo pequeño en la base de pruebas por la API
// (carrera, RVOE, plan, materia con su evaluación, ciclo abierto, grupo), unos
// alumnos y un rol de solo «ver», y deja las sesiones iniciadas para cada prueba.
import { request, type APIRequestContext, type FullConfig } from "@playwright/test";
import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { ADMIN, READONLY, SESSION, DATA_FILE, type SeedData } from "./fixtures";

const API = "http://localhost:8810/api/v1";

async function ok<T>(res: Awaited<ReturnType<APIRequestContext["post"]>>): Promise<T> {
  if (!res.ok()) throw new Error(`${res.url()} → ${res.status()} ${await res.text()}`);
  return (await res.json()) as T;
}

const iso = (d: Date) => d.toISOString().slice(0, 10);
const days = (n: number) => iso(new Date(Date.now() + n * 86_400_000));

type Row = { id: string } & Record<string, unknown>;

export default async function globalSetup(config: FullConfig) {
  const baseURL = config.projects[0].use.baseURL!;
  const api = await request.newContext();
  await ok(await api.post(`${API}/auth/login`, { form: { username: ADMIN.email, password: ADMIN.password } }));

  const [campus] = await ok<Row[]>(await api.get(`${API}/catalog/campuses`));
  const program = await ok<Row>(await api.post(`${API}/catalog/programs`, {
    data: { code: "LP", name: "Licenciatura en Pruebas", level: "licenciatura" },
  }));
  const rvoe = await ok<Row>(await api.post(`${API}/catalog/rvoes`, {
    data: {
      program_id: program.id, campus_id: campus.id, agreement_number: "E2E-0001",
      authority: "federal", modality: "escolarizada", issue_date: "2025-01-15",
    },
  }));
  const plan = await ok<Row>(await api.post(`${API}/catalog/plan-versions`, {
    data: { rvoe_id: rvoe.id, version_label: "2026", period_type: "cuatrimestral", periods_count: 9, min_attendance_pct: 80 },
  }));
  const subject = await ok<Row>(await api.post(`${API}/catalog/plan-subjects`, {
    data: { plan_version_id: plan.id, code: "LP101", name: "Introducción a las Pruebas", period_number: 1, credits: 6 },
  }));
  await ok(await api.post(`${API}/catalog/evaluation-components`, {
    data: { plan_subject_id: subject.id, kind: "ordinario", label: "Ordinario", weight_pct: 100, sequence: 1 },
  }));
  const term = await ok<Row>(await api.post(`${API}/catalog/terms`, {
    data: { name: "E2E-1", period_type: "cuatrimestral", start_date: days(-30), end_date: days(70) },
  }));
  await ok(await api.patch(`${API}/catalog/terms/${term.id}`, { data: { grade_capture_open: true } }));
  const group = await ok<Row>(await api.post(`${API}/catalog/groups`, {
    data: { code: "PR-1A", period_number: 1, plan_version_id: plan.id, term_id: term.id },
  }));

  // alumnos ya inscritos en el grupo (alumno siempre con grupo)
  const students: Record<string, Row> = {};
  const people = [
    ["ana", "Ana Prueba López", "PULA010101MBCRPN01"],
    ["beto", "Beto Prueba Ruiz", "PURB020202HBCRZT02"],
    ["carla", "Carla Prueba Díaz", "PUDC030303MBCRZR03"],
  ] as const;
  for (const [key, name, curp] of people) {
    const s = await ok<Row>(await api.post(`${API}/students`, {
      data: { curp, full_name: name, campus_id: campus.id, email: `${key}@example.com` },
    }));
    await ok(await api.post(`${API}/students/group-enrollments`, { data: { student_id: s.id, group_id: group.id } }));
    students[key] = s;
  }
  // un adeudo para cobrar en la caja
  await ok(await api.post(`${API}/treasury/charges`, {
    data: { student_id: students.beto.id, description: "Colegiatura de prueba", amount: 1500, due_date: days(10) },
  }));

  // un rol que solo puede ver, y su usuario
  const views = ["inicio", "alumnos", "profesores", "inscripciones", "programas", "grupos", "egresados",
    "calificaciones", "asistencias", "tesoreria", "reportes", "periodos", "planteles", "configuracion",
    "usuarios", "auditoria", "roles"];
  const role = await ok<Row>(await api.post(`${API}/roles`, {
    data: { name: "Solo consulta", description: "Pruebas e2e", permissions: views },
  }));
  await ok(await api.post(`${API}/users`, {
    data: { email: READONLY.email, full_name: "Consulta E2E", role: role.code, password: READONLY.password, campuses: [campus.id] },
  }));

  const data: SeedData = {
    groupId: group.id, groupCode: "PR-1A", termName: "E2E-1", subjectName: "Introducción a las Pruebas",
    students: Object.fromEntries(Object.entries(students).map(([k, s]) => [k, { id: s.id, name: String(s.full_name) }])),
  };
  mkdirSync(path.dirname(DATA_FILE), { recursive: true });
  writeFileSync(DATA_FILE, JSON.stringify(data, null, 2));

  // sesiones iniciadas (la cookie es del frontend de pruebas, que pasa /api al backend)
  for (const [who, file] of [[ADMIN, SESSION.admin], [READONLY, SESSION.readonly]] as const) {
    const ctx = await request.newContext({ baseURL });
    await ok(await ctx.post("/api/v1/auth/login", { form: { username: who.email, password: who.password } }));
    await ctx.storageState({ path: file });
    await ctx.dispose();
  }
  await api.dispose();
}
