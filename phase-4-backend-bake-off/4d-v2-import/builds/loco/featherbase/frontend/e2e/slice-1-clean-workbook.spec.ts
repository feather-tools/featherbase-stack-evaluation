import { expect, test } from "@playwright/test";
import { importIntoNewTable, signIn } from "./helpers";

// README "Slice 1 — a clean workbook becomes a table".
test("a clean 40-row workbook becomes a table", async ({ page }) => {
  await signIn(page, "siraj@example.com");
  await importIntoNewTable(page, "suppliers.xlsx", "Suppliers e2e", async () => {
    await expect(page.getByText("all 40 fit").first()).toBeVisible();
  });
  await expect(page.getByTestId("counts")).toHaveText(/40 will be added/);
  await page.getByRole("button", { name: "Import 40 rows" }).click();
  await expect(page.getByTestId("summary")).toHaveText("40 added");
  await page.getByRole("link", { name: "Open table" }).click();
  await expect(page.getByRole("tab", { name: "Rows (40)" })).toBeVisible();
  await expect(page.getByRole("cell", { name: "SUP-040" })).toBeVisible();
});
