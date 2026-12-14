// Inscribir a un alumno nuevo con el asistente de 8 pasos: queda con matrícula y en su grupo.
import { expect, test, type Page } from "@playwright/test";
import { SESSION, seed } from "./fixtures";

test.use({ storageState: SESSION.admin });

// a valid 1×1 PNG for the required photo
const PHOTO = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAADElEQVR4nGP4z8AAAAMBAQDJ/pLvAAAAAElFTkSuQmCC",
  "base64",
);

async function choose(page: Page, field: string, option: string | RegExp) {
  await page.getByRole("combobox", { name: field }).click();
  await page.getByRole("option", { name: option, exact: typeof option === "string" }).click();
}

test("inscribir a un alumno nuevo", async ({ page }) => {
  const { termName, groupCode } = seed();
  await page.goto("/inscripciones");
  const next = page.getByRole("button", { name: "Siguiente" });

  // 1 · Datos personales (no avanza sin lo obligatorio)
  await next.click();
  await expect(page.getByText("El apellido paterno es obligatorio")).toBeVisible();
  await page.getByLabel("Apellido paterno *").fill("Nuevo");
  await page.getByLabel("Apellido materno").fill("Ingreso");
  await page.getByLabel("Nombre(s) *").fill("Diana");
  await choose(page, "Sexo *", "Femenino");
  await page.getByLabel("Fecha de nacimiento *").fill("2005-04-04");
  await choose(page, "Estado de nacimiento *", "Baja California");
  await page.getByLabel("CURP *").fill("NUID050404MBCVNN04");
  await next.click();
  // 2 · Domicilio
  await page.getByLabel("Calle *").fill("Av. Reforma 100");
  await next.click();
  // 3 · Contacto
  await page.getByLabel("Email *").fill("diana.nuevo@example.com");
  await page.getByLabel("Teléfono móvil *").fill("6461234567");
  await next.click();
  // 4 · Fotografía
  await page.locator('input[type="file"]').setInputFiles({ name: "foto.png", mimeType: "image/png", buffer: PHOTO });
  await next.click();
  // 5 · Familiares y 6 · Acceso: opcionales
  await next.click();
  await next.click();
  // 7 · Registro
  await choose(page, "Ciclo escolar *", new RegExp(termName));
  await choose(page, "Plantel *", "Campus Ensenada");
  await choose(page, "Carrera *", "Licenciatura en Pruebas");
  await choose(page, "RVOE *", "E2E-0001");
  await choose(page, "Plan de estudios *", "Plan 2026");
  await page.getByLabel("Escuela de procedencia *").fill("Preparatoria de Pruebas");
  await next.click();
  // 8 · Grupo
  await choose(page, "Grupo *", new RegExp(groupCode));
  await page.getByRole("button", { name: "Guardar e inscribir" }).click();

  await expect(page.getByText(/Alumno inscrito · matrícula /)).toBeVisible();
  await expect(page).toHaveURL(/\/alumnos\/[0-9a-f-]{36}/);
  await expect(page.getByRole("heading", { name: /Diana/ })).toBeVisible();
  await expect(page.getByText(groupCode).first()).toBeVisible();
});
