// Cobrar un adeudo en la caja: el alumno queda sin saldo y el pago en «Pagos recientes».
import { expect, test } from "@playwright/test";
import { SESSION, seed } from "./fixtures";

test.use({ storageState: SESSION.admin });

test("cobrar la colegiatura de un alumno", async ({ page, context }) => {
  const { students } = seed();
  // the receipt opens to print: let it open and close it
  context.on("page", (popup) => popup.close().catch(() => {}));
  await page.goto(`/tesoreria?studentId=${students.beto.id}`);
  await expect(page.getByText(students.beto.name).first()).toBeVisible();

  await page.getByLabel("Seleccionar Colegiatura de prueba").check();
  await page.getByRole("button", { name: /^Cobrar \(1\)/ }).click();
  await page.getByRole("button", { name: "Registrar pago e imprimir" }).click();
  await expect(page.getByText(/Pago registrado · /)).toBeVisible();

  await expect(page.getByText("Sin cargos pendientes")).toBeVisible();
  await expect(page.getByRole("cell", { name: "$1,500.00" }).first()).toBeVisible();
});
