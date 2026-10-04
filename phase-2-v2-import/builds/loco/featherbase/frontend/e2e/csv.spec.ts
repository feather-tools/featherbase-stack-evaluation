import { expect, test } from "@playwright/test";
import { file, signIn } from "./helpers";

// VERIFY-2 K16: a CSV saved by Excel on Windows (Windows-1252, semicolons).
test("a Windows CSV with semicolons reads its columns and accents", async ({ page }) => {
  await signIn(page, "siraj@example.com");
  await page.getByRole("link", { name: "Import a file…" }).first().click();
  await page.getByLabel("File").setInputFiles(file("windows.csv"));
  await expect(page.getByRole("cell", { name: "Café Noir" }).first()).toBeVisible();
  await page.getByRole("button", { name: "Next" }).click();
  await page.getByRole("radio", { name: "A new table" }).click();
  await page.locator("#tname").fill("Windows CSV");
  await page.getByRole("button", { name: "Next" }).click();
  for (const header of ["Name", "Code", "City"]) await expect(page.getByLabel(`Name of ${header}`)).toBeVisible();
  await expect(page.getByText("Café Noir").first()).toBeVisible();
  await expect(page.getByText("00042").first()).toBeVisible();
});
