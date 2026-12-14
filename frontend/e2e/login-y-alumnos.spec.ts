// Entrar con usuario y contraseña, y encontrar a un alumno en la lista.
import { expect, test } from "@playwright/test";
import { ADMIN, SESSION, seed } from "./fixtures";

test("entrar con usuario y contraseña", async ({ page }) => {
  await page.goto("/login");
  await page.getByPlaceholder("usuario@inue.edu.mx").fill(ADMIN.email);
  await page.getByLabel("Contraseña", { exact: true }).fill(ADMIN.password);
  await page.getByRole("button", { name: "Ingresar" }).click();
  await expect(page).not.toHaveURL(/login/);
  await expect(page.getByRole("link", { name: "Alumnos" })).toBeVisible();
});

test.describe("con sesión", () => {
  test.use({ storageState: SESSION.admin });

  test("buscar a un alumno y abrir su ficha", async ({ page }) => {
    const { students } = seed();
    await page.goto("/alumnos");
    await page.getByPlaceholder(/Buscar por nombre/).fill("Carla");
    await page.getByText(students.carla.name).click();
    await expect(page).toHaveURL(new RegExp(students.carla.id));
    await expect(page.getByRole("heading", { name: students.carla.name })).toBeVisible();
    await expect(page.getByText("PR-1A").first()).toBeVisible();
  });
});
