// Capturar calificaciones de una materia y verlas guardadas al volver a entrar.
import { expect, test, type Page } from "@playwright/test";
import { SESSION, seed } from "./fixtures";

test.use({ storageState: SESSION.admin });

async function chooseSubject(page: Page) {
  const { termName, groupCode, subjectName } = seed();
  await page.goto("/calificaciones");
  const pick = async (index: number, option: string | RegExp) => {
    await page.getByRole("main").getByRole("combobox").nth(index).click();
    await page.getByRole("option", { name: option }).click();
  };
  await pick(0, termName);
  await pick(1, groupCode);
  await pick(2, new RegExp(subjectName));
}

test("capturar y guardar calificaciones", async ({ page }) => {
  const { students } = seed();
  await chooseSubject(page);
  await page.getByLabel(`Ordinario de ${students.ana.name}`).fill("9.5");
  await page.getByLabel(`Ordinario de ${students.beto.name}`).fill("6");
  await page.getByRole("button", { name: "Guardar calificaciones" }).click();
  await expect(page.getByText("2 calificaciones guardadas")).toBeVisible();

  // al volver a entrar siguen ahí
  await chooseSubject(page);
  await expect(page.getByLabel(`Ordinario de ${students.ana.name}`)).toHaveValue("9.5");
  await expect(page.getByLabel(`Ordinario de ${students.beto.name}`)).toHaveValue("6");
});
