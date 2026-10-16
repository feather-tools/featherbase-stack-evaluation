import { expect, test } from "@playwright/test";
import { importIntoNewTable, signIn } from "./helpers";

// VERIFY-4 K29: one editor fixes a row's cells one at a time; its own save
// is never taken for someone else's change. (Someone else's change is still
// caught: slice-4's "a stale save after a refetch".)
test("fixing a row's cells one at a time in one editor", async ({ page }) => {
  await signIn(page, "siraj@example.com");
  await importIntoNewTable(page, "two-bad.xlsx", "Two bad cells", async () => {
    await page.getByRole("checkbox", { name: "Required" }).first().click();
    await expect(page.getByRole("checkbox", { name: "Required" }).first()).toBeChecked();
    await page.getByLabel("Type of Rating").selectOption("Whole number");
  });
  await page.getByRole("button", { name: /^Import/ }).click();
  await page.getByRole("link", { name: "1 sent to Rows to fix" }).click();
  await page.getByRole("button", { name: "Fix" }).click();
  await page.getByLabel("Rating of row 3").fill("3");
  await page.getByLabel("Rating of row 3").press("Enter");
  await expect(page.getByText("Name: is blank").first()).toBeVisible();
  await page.getByLabel("Name of row 3").fill("Vendor 3");
  await page.getByLabel("Name of row 3").press("Enter");
  await expect(page.getByText("changed this row while you were editing it")).toHaveCount(0);
  await expect(page.getByRole("tab", { name: "Rows (5)" })).toBeVisible();
  await expect(page.getByRole("tab", { name: "Rows to fix (0)" })).toBeVisible();
});
