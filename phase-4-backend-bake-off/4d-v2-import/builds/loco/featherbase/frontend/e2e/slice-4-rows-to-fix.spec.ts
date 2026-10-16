import { expect, test, type Page } from "@playwright/test";
import { importIntoNewTable, signIn } from "./helpers";

/** problems.xlsx: "n/a" ratings in rows 17 and 31, a blank name in row 25. */
async function importProblems(page: Page, tableName: string) {
  await importIntoNewTable(page, "problems.xlsx", tableName, async () => {
    await page.getByRole("checkbox", { name: "Required" }).first().click();
    await expect(page.getByRole("checkbox", { name: "Required" }).first()).toBeChecked();
    await page.getByLabel("Type of Rating").selectOption("Whole number");
  });
  await expect(page.getByTestId("counts")).toHaveText(/37 will be added · 3 will go to Rows to fix/);
  await page.getByRole("button", { name: /^Import/ }).click();
  await expect(page.getByTestId("summary")).toHaveText("37 added · 3 sent to Rows to fix");
  await page.getByRole("link", { name: "3 sent to Rows to fix" }).click();
}

const waiting = (page: Page, code: string) => page.getByRole("row").filter({ hasText: code });

// README "Slice 4 — rows to fix".
test("rows that don't fit wait in Rows to fix and can be fixed, discarded and exported", async ({ page }) => {
  await signIn(page, "siraj@example.com");
  await importProblems(page, "Suppliers slice 4");
  await expect(waiting(page, "SUP-017")).toContainText("Rating: “n/a” isn't a whole number");

  // Fix: the row joins the table when it fits.
  await waiting(page, "SUP-017").getByRole("button", { name: "Fix" }).click();
  await page.getByLabel("Rating of row 17").fill("3");
  await page.getByLabel("Rating of row 17").press("Enter");
  await expect(waiting(page, "SUP-017")).toHaveCount(0);
  await expect(page.getByRole("tab", { name: "Rows (38)" })).toBeVisible();

  // Discard asks why; Cancel doesn't discard (VERIFY-2 K13).
  await waiting(page, "SUP-031").getByRole("button", { name: "Discard" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Cancel" }).click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(waiting(page, "SUP-031").getByRole("button", { name: "Discard" })).toBeVisible();
  await waiting(page, "SUP-031").getByRole("button", { name: "Discard" }).click();
  const dialog = page.getByRole("dialog");
  await expect(dialog.getByRole("button", { name: "Discard" })).toBeDisabled();
  await dialog.getByLabel("Reason").fill("Supplier closed");
  await dialog.getByRole("button", { name: "Discard" }).click();
  await expect(waiting(page, "SUP-031")).toHaveCount(0);
  await expect(page.getByRole("tab", { name: "Rows to fix (1)" })).toBeVisible();

  // Export the list.
  const download = page.waitForEvent("download");
  await page.getByRole("button", { name: "Export the list" }).click();
  expect((await download).suggestedFilename()).toMatch(/\.xlsx$/);
});

// Review item 20: the editor keeps the version it opened with through a
// refetch, so a stale save is refused with the typed text kept and the row
// as it is now shown.
test("a stale save after a refetch is refused and keeps what I typed", async ({ page, browser }) => {
  await signIn(page, "siraj@example.com");
  await importProblems(page, "Suppliers item 20");
  const url = page.url();
  await waiting(page, "SUP-017").getByRole("button", { name: "Fix" }).click();
  await page.getByLabel("Rating of row 17").fill("4");

  // Another session saves the same row (it stays open: "three" doesn't fit).
  const other = await (await browser.newContext()).newPage();
  await signIn(other, "siraj@example.com");
  await other.goto(url);
  await waiting(other, "SUP-017").getByRole("button", { name: "Fix" }).click();
  await other.getByLabel("Rating of row 17").fill("three");
  await other.getByLabel("Rating of row 17").press("Enter");
  await expect(other.getByText("Rating: “three” isn't a whole number").first()).toBeVisible();

  // My tab refetches the list under the open editor.
  const refetched = page.waitForResponse((r) => r.url().includes("/rows-to-fix") && r.request().method() === "GET");
  await page.evaluate(() => window.dispatchEvent(new Event("visibilitychange")));
  await refetched;
  await expect(page.getByLabel("Rating of row 17")).toHaveValue("4");

  await page.getByLabel("Rating of row 17").press("Enter");
  await expect(page.getByText("Siraj changed this row while you were editing it. Your change wasn't saved.")).toBeVisible();
  await expect(page.getByLabel("Rating of row 17")).toHaveValue("4");
  await expect(page.getByLabel("The row as it is now")).toContainText("Rating “three”");
});
