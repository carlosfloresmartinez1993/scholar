// Lo que comparten las pruebas: usuarios de la base de pruebas, sesiones y datos sembrados.
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));

// Solo existen en scholar_e2e (ver .env.e2e y global-setup.ts)
export const ADMIN = { email: "admin@inue.edu.mx", password: "e2e-pruebas-2026" };
export const READONLY = { email: "consulta.e2e@example.com", password: "consulta-e2e-2026" };

export const SESSION = {
  admin: path.join(here, ".auth", "admin.json"),
  readonly: path.join(here, ".auth", "readonly.json"),
};
export const DATA_FILE = path.join(here, ".auth", "data.json");

export interface SeedData {
  groupId: string;
  groupCode: string;
  termName: string;
  subjectName: string;
  students: Record<string, { id: string; name: string }>;
}

export function seed(): SeedData {
  return JSON.parse(readFileSync(DATA_FILE, "utf-8")) as SeedData;
}
