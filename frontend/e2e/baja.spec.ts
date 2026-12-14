// Dar de baja a un alumno con su motivo: queda como «Baja» y aparece en el reporte de bajas.
import { expect, test } from "@playwright/test";
import { SESSION, seed } from "./fixtures";

test.use({ storageState: SESSION.admin });

test("dar de baja con motivo", async ({ page }) => {
  const { students } = seed();
  await page.goto(`/alumnos/${students.carla.id}`);
  await page.getByRole("button", { name: "Dar de baja" }).click();

  const dialog = page.getByRole("dialog");
  await expect(dialog.getByRole("button", { name: "Siguiente" })).toBeDisabled();
  await dialog.getByRole("combobox", { name: "Motivo de la baja" }).click();
  await page.getByRole("option", { name: "Adeudo" }).click();
  await dialog.getByRole("button", { name: "Siguiente" }).click();
  await expect(dialog.getByText("Listas de asistencia:")).toBeVisible();
  await dialog.getByRole("button", { name: "Dar de baja" }).click();

  await expect(page.getByText("Baja registrada")).toBeVisible();
  await expect(page.getByRole("button", { name: "Reingresar" })).toBeVisible();

  // queda en el reporte de bajas de hoy, con su motivo
  await page.goto("/reportes/bajas");
  const row = page.getByRole("row", { name: new RegExp(students.carla.name) });
  await expect(row).toContainText("Adeudo");
});
