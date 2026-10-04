import { expect, test, type Page } from "@playwright/test";
import { importIntoNewTable, signIn } from "./helpers";

async function newSuppliers(page: Page, name: string) {
  await importIntoNewTable(page, "suppliers.xlsx", name);
  await page.getByRole("button", { name: "Import 40 rows" }).click();
  await expect(page.getByTestId("summary")).toHaveText("40 added");
  await page.getByRole("link", { name: "Open table" }).click();
}

// README "Slice 6 — history and undo".
test("undo an import that created a table, then restore it from the trash", async ({ page }) => {
  await signIn(page, "siraj@example.com");
  await newSuppliers(page, "Undo me");
  await page.getByRole("tab", { name: "Imports" }).click();
  const line = page.getByRole("row").filter({ hasText: "suppliers.xlsx" });
  await expect(line).toContainText("40 added");
  await expect(line.getByRole("button", { name: "Download file" })).toBeVisible();
  await line.getByRole("button", { name: "Undo" }).click();
  const dialog = page.getByRole("dialog");
  await expect(dialog).toContainText("This removes Undo me and its 40 rows.");
  // Cancel undoes nothing.
  await dialog.getByRole("button", { name: "Cancel" }).click();
  await expect(page.getByRole("tab", { name: "Rows (40)" })).toBeVisible();
  await line.getByRole("button", { name: "Undo" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Undo import" }).click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(page.getByRole("link", { name: "Undo me" })).toHaveCount(0);

  await page.getByRole("link", { name: "Trash" }).click();
  const trashed = page.getByRole("listitem").filter({ hasText: "Undo me" });
  await trashed.getByRole("button", { name: "Restore" }).click();
  await expect(page.getByText("The trash is empty.")).toBeVisible();
  await page.getByRole("link", { name: "Undo me" }).click();
  await expect(page.getByRole("tab", { name: "Rows (40)" })).toBeVisible();
});

test("a removed table's imports stay on the app's Imports page", async ({ page }) => {
  await signIn(page, "siraj@example.com");
  await newSuppliers(page, "Remove me");
  page.once("dialog", (d) => void d.accept());
  await page.getByRole("button", { name: "Remove table" }).click();
  await expect(page.getByRole("heading", { name: "Trash" })).toBeVisible();
  await page.getByRole("link", { name: "Imports", exact: true }).click();
  const line = page.getByRole("row").filter({ hasText: "Remove me" });
  await expect(line).toContainText("table removed");
  await expect(line).toContainText("suppliers.xlsx");
});
