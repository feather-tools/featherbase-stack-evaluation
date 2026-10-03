import path from "node:path";
import { expect, type Page } from "@playwright/test";

/** A file written by `cargo run --example e2e_files`. */
export const file = (name: string) => path.join(import.meta.dirname, "files", name);

/** Signs in as a seeded person (src/fixtures/users.yaml; every seeded password is the fixture's). */
export async function signIn(page: Page, email: string) {
  await page.goto("/login");
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password").fill("12341234");
  await page.getByRole("button", { name: /sign in/i }).click();
  await expect(page.getByRole("link", { name: "Import a file…" }).first()).toBeVisible();
}

/** Imports a file into a new table in Purchasing, through every step. */
export async function importIntoNewTable(page: Page, fileName: string, tableName: string, onColumns?: () => Promise<void>) {
  await page.getByRole("link", { name: "Import a file…" }).first().click();
  await page.getByLabel("File").setInputFiles(file(fileName));
  // One sheet: straight to the header row.
  await expect(page.getByText(/header/i).first()).toBeVisible();
  await page.getByRole("button", { name: "Next" }).click();
  // A table with matching columns may be offered first.
  await page.getByRole("radio", { name: "A new table" }).click();
  await page.locator("#tname").fill(tableName);
  await page.getByRole("button", { name: "Next" }).click();
  if (onColumns) await onColumns();
  await page.getByRole("button", { name: "Preview import" }).click();
}
