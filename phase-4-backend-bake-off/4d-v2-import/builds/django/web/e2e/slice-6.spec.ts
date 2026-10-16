import { expect, test, type Page } from "@playwright/test";
import { chooseNewTable, makeFile, signIn } from "./helpers";

async function importNewTable(page: Page, table: string) {
  await page.goto(`${process.env.E2E_BASE_URL}/import?module=1`);
  await page.getByLabel("Spreadsheet file").setInputFiles(makeFile("suppliers-40", `${table}.xlsx`));
  await page.getByRole("button", { name: "Next" }).click();
  await chooseNewTable(page);
  await page.getByLabel("Table name").fill(table);
  await page.getByLabel("Table name").press("Enter");
  await expect(page.getByText(`The new table “${table}” will be in Purchasing.`)).toBeVisible();
  await page.getByRole("button", { name: "Next" }).click();
  await page.getByRole("button", { name: "Preview import" }).click();
  await page.getByRole("button", { name: "Import 40 rows" }).click();
  await expect(page.getByText("40 added")).toBeVisible({ timeout: 30_000 });
  await page.getByRole("link", { name: "Open table" }).click();
  await expect(page.getByRole("heading", { name: table })).toBeVisible();
}

test("Try it: undo an import that created a table, then restore it from the trash", async ({ page }) => {
  await signIn(page, "siraj");
  await importNewTable(page, "Undo e2e");

  await page.getByRole("tab", { name: "Imports" }).click();
  const line = page.getByRole("row", { name: "Import of Undo e2e.xlsx" });
  await expect(line.getByText("40 added")).toBeVisible();
  await expect(line.getByText("Done")).toBeVisible();
  await expect(line.getByRole("link", { name: "Download file" })).toBeVisible();

  await line.getByRole("button", { name: "Undo" }).click();
  await expect(page.getByText("This removes Undo e2e and its 40 rows.")).toBeVisible();
  await page.getByRole("button", { name: "Undo import" }).click();
  await expect(page.getByRole("heading", { name: "Trash" })).toBeVisible();
  await page.getByRole("button", { name: "Restore Undo e2e" }).click();
  await expect(page.getByText("Undo e2e is back.")).toBeVisible();
  await page.getByRole("link", { name: "Open it" }).click();
  await expect(page.getByText("40 records")).toBeVisible();
  await page.getByRole("tab", { name: "Imports" }).click();
  await expect(page.getByRole("row", { name: "Import of Undo e2e.xlsx" }).getByText(/^Undone by Siraj, \d+ \w{3} \d\d:\d\d$/))
    .toBeVisible();
});

test("Try it: remove a table and find its imports on the app's Imports page", async ({ page }) => {
  await signIn(page, "siraj");
  await importNewTable(page, "Remove e2e");
  await page.getByRole("button", { name: "Remove table" }).click();
  await page.getByRole("button", { name: "Remove Remove e2e" }).click();
  await expect(page.getByRole("heading", { name: "Trash" })).toBeVisible();

  await page.getByRole("link", { name: "Imports" }).click();
  const line = page.getByRole("row", { name: "Import of Remove e2e.xlsx" });
  await expect(line.getByRole("cell", { name: "Remove e2e table removed" })).toBeVisible();
  await expect(line.getByText("table removed")).toBeVisible();
});

test("Try it: an undo the server refuses shows its sentence in the dialog (item 29)", async ({ page }) => {
  // Refusals rendered in the browser (design review item 29), through the dialog's own path.
  await signIn(page, "siraj");
  await importNewTable(page, "Linked e2e");
  await page.route(`**/api/imports/*/undo`, (route) =>
    route.request().method() === "POST"
      ? route.fulfill({ status: 409, json: { message: "3 rows of Orders link to rows this import added." } })
      : route.continue(),
  );
  await page.getByRole("tab", { name: "Imports" }).click();
  await page.getByRole("row", { name: "Import of Linked e2e.xlsx" }).getByRole("button", { name: "Undo" }).click();
  await page.getByRole("button", { name: "Undo import" }).click();
  await expect(page.getByRole("alert").getByText("3 rows of Orders link to rows this import added.")).toBeVisible();
  await page.getByRole("button", { name: "Keep it" }).click();
  await expect(page.getByRole("heading", { name: "Linked e2e" })).toBeVisible();
});
