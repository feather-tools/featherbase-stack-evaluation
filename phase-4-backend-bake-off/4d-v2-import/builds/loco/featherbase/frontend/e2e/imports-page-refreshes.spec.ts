import { expect, test } from "@playwright/test";
import { importIntoNewTable, signIn } from "./helpers";

// VERIFY-4 K30: the Imports page follows a running line (as after Run
// again) until it finishes, without a reload.
test("the Imports page follows a running import to its end", async ({ page }) => {
  test.setTimeout(240_000);
  await signIn(page, "siraj@example.com");
  await importIntoNewTable(page, "big.xlsx", "Followed");
  await page.getByRole("button", { name: "Import 50,000 rows" }).click();
  await expect(page.getByTestId("progress")).toBeVisible();
  await page.getByRole("link", { name: "Imports", exact: true }).click();
  const line = page.getByRole("row").filter({ hasText: "Followed" });
  await expect(line).not.toContainText("50,000 added");
  await expect(line).toContainText("50,000 added", { timeout: 200_000 });
});
