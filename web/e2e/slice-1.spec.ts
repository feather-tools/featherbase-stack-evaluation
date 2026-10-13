import { expect, test } from "@playwright/test";
import { makeFile, signIn } from "./helpers";

test("A workbook with one sheet", async ({ page }) => {
  await signIn(page, "siraj");
  await page.getByRole("region", { name: "Purchasing" }).getByRole("link", { name: "Import from Excel or CSV" }).click();
  await page.getByLabel("Spreadsheet file").setInputFiles(makeFile("suppliers-40", "suppliers.xlsx"));
  await expect(page.getByRole("heading", { name: "Which row holds the column names?" })).toBeVisible();
  await expect(page.getByRole("listitem").filter({ hasText: "Sheet" })).toHaveCount(0);
});
