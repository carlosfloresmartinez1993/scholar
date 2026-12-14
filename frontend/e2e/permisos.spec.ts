// Un rol que solo puede «ver» entra a todo, pero no ve botones para modificar.
import { expect, test } from "@playwright/test";
import { SESSION, seed } from "./fixtures";

test.use({ storageState: SESSION.readonly });

test("solo lectura: ve la ficha sin botones de cambio", async ({ page }) => {
  const { students } = seed();
  await page.goto(`/alumnos/${students.ana.id}`);
  await expect(page.getByRole("heading", { name: students.ana.name })).toBeVisible();
  await expect(page.getByText("Solo lectura.")).toBeVisible();
  for (const name of ["Dar de baja", "Editar"]) {
    await expect(page.getByRole("button", { name, exact: true })).toHaveCount(0);
  }
  await page.getByRole("tab", { name: "Pagos" }).click();
  await expect(page.getByText("Saldo").first()).toBeVisible();
  for (const name of ["Nuevo cargo", "Registrar pago", "Nueva beca"]) {
    await expect(page.getByRole("button", { name })).toHaveCount(0);
  }
});

test("solo lectura: la caja no deja cobrar", async ({ page }) => {
  const { students } = seed();
  await page.goto(`/tesoreria?studentId=${students.ana.id}`);
  await expect(page.getByText(students.ana.name).first()).toBeVisible();
  await expect(page.getByRole("button", { name: /^Cobrar/ })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Cobro libre" })).toHaveCount(0);
});
