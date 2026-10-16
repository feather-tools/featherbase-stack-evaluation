import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { expect, type Page } from "@playwright/test";

const SERVER = path.resolve(import.meta.dirname, "../../server");

export const base = () => process.env.E2E_BASE_URL!;

/** A spreadsheet from server/tests/make_file.py, written to a temp folder. */
export function makeFile(kind: string, name: string): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "fb2-e2e-"));
  const file = path.join(dir, name);
  execFileSync("uv", ["run", "python", "-m", "tests.make_file", kind, file], { cwd: SERVER });
  return file;
}

/** Sign in as a seeded demo user (server/accounts/management/commands/seed.py). */
export async function signIn(page: Page, username: string) {
  await page.goto(`${base()}/sign-in`);
  await page.getByLabel("Username").fill(username);
  await page.getByLabel("Password").fill("featherbase");
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page.getByRole("heading", { name: "Modules" })).toBeVisible();
}

/** On the destination step: a new table, even when the file's columns match
 * an existing table (which is then chosen for you). */
export async function chooseNewTable(page: Page) {
  await page.getByRole("radio", { name: "A new table" }).click();
  await expect(page.getByLabel("Table name")).toBeVisible();
}
