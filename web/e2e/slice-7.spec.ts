import { execFileSync } from "node:child_process";
import path from "node:path";
import { expect, type Page, test } from "@playwright/test";
import { chooseNewTable, makeFile, signIn } from "./helpers";

const SERVER = path.resolve(import.meta.dirname, "../../server");

/** Rights have no screen yet: give them the way the README's Try it does. */
function grant(username: string, table: string, rights: string) {
  execFileSync("uv", ["run", "python", "manage.py", "grant", username, table, rights], {
    cwd: SERVER,
    env: { ...process.env, DB_DATABASE: process.env.E2E_DB! },
  });
}

async function importNew(page: Page, kind: string, file: string, table: string) {
  await page.goto(`${process.env.E2E_BASE_URL}/import?module=1`);
  await page.getByLabel("Spreadsheet file").setInputFiles(makeFile(kind, file));
  await page.getByRole("button", { name: "Next" }).click();
  await chooseNewTable(page);
  await page.getByLabel("Table name").fill(table);
  await page.getByLabel("Table name").press("Enter");
  await expect(page.getByText(`The new table “${table}” will be in Purchasing.`)).toBeVisible();
  await page.getByRole("button", { name: "Next" }).click();
  await page.getByRole("button", { name: "Preview import" }).click();
  await page.getByRole("button", { name: /^Import [\d,]+ rows?$/ }).click();
}

test("Try it: Sam, who can only view Products, doesn't see it as a destination", async ({ browser }) => {
  const siraj = await browser.newPage();
  await signIn(siraj, "siraj");
  await importNew(siraj, "products", "products 7.xlsx", "Products 7");
  await expect(siraj.getByText(/^\d+ added/)).toBeVisible({ timeout: 30_000 });
  grant("sam", "Products 7", "Viewer");

  const sam = await browser.newPage();
  await signIn(sam, "sam");
  await sam.goto(`${process.env.E2E_BASE_URL}/`);
  await expect(sam.getByRole("link", { name: "Products 7" })).toBeVisible(); // he can view it
  await sam.goto(`${process.env.E2E_BASE_URL}/import?module=1`);
  await sam.getByLabel("Spreadsheet file").setInputFiles(makeFile("price-list", "prices.xlsx"));
  await sam.getByRole("button", { name: "Next" }).click();
  await expect(sam.getByRole("radiogroup", { name: "Destination" })).toBeVisible();
  await sam.getByLabel("Search tables").fill("Products");
  await expect(sam.getByRole("radio", { name: "Products 7 in Purchasing" })).toHaveCount(0);
  await expect(sam.getByRole("radio", { name: "A new table" })).toHaveCount(0); // he can't create tables
});

test("Try it: import 50,000 rows and watch the count", async ({ page }) => {
  test.setTimeout(240_000);
  await signIn(page, "siraj");
  await importNew(page, "suppliers-50000", "fifty thousand.xlsx", "Fifty thousand suppliers");
  await expect(page.getByText(/^[\d,]+ of 50,000 imported$/)).toBeVisible({ timeout: 60_000 });
  await expect(page.getByText("50,000 added")).toBeVisible({ timeout: 180_000 });
});

test("Try it: a failure mid-import shows Interrupted, then Run again imports every row", async ({ page }) => {
  test.setTimeout(180_000);
  await signIn(page, "siraj");
  // The e2e server fails this file's first attempt after row 5,000 (scripts/e2e_stack.py).
  await importNew(page, "suppliers-10000", "fail-mid-import.xlsx", "Failing suppliers");
  await expect(page.getByText("Interrupted").first()).toBeVisible({ timeout: 60_000 });
  await expect(page.getByText("The server stopped during the import. Nothing was saved.")).toBeVisible();
  await page.getByRole("button", { name: "Run again" }).click();
  await expect(page.getByText("10,000 added")).toBeVisible({ timeout: 90_000 });
  await expect(page.getByRole("button", { name: "Run again" })).toHaveCount(0);
});

test("Try it: assign rows to Asha, who sees them under Assigned to me, and Sam comments", async ({ browser }) => {
  const siraj = await browser.newPage();
  await signIn(siraj, "siraj");
  await importNew(siraj, "suppliers-to-fix", "assign.xlsx", "Assign e2e");
  await siraj.getByRole("link", { name: /^See the \d+ rows? in Rows to fix$/ }).click();
  grant("asha", "Assign e2e", "Editor");
  grant("sam", "Assign e2e", "Viewer");
  const tableUrl = siraj.url();
  await siraj.reload();
  await siraj.getByLabel("Filter by import").click();
  await siraj.getByRole("option", { name: "assign.xlsx" }).click();
  await siraj.getByLabel("Assign the rows from assign.xlsx to").click();
  await expect(siraj.getByRole("option", { name: "Sam" })).toHaveCount(0); // he can only view
  await siraj.getByRole("option", { name: "Asha" }).click();
  await expect(siraj.getByText(/^\d+ rows? assigned to Asha$/)).toBeVisible();

  const asha = await browser.newPage();
  await signIn(asha, "asha");
  await asha.goto(tableUrl);
  await asha.getByLabel("Filter by person").click();
  await asha.getByRole("option", { name: "Assigned to me" }).click();
  await expect(asha.getByText("Assigned to Asha").first()).toBeVisible();

  const sam = await browser.newPage();
  await signIn(sam, "sam");
  await sam.goto(tableUrl);
  await sam.getByRole("button", { name: /^Comments \(0\)$/ }).first().click();
  await sam.getByLabel(/^Comment on row \d+$/).first().fill("The right code is SUP-019");
  await sam.getByRole("button", { name: "Comment", exact: true }).click();
  await expect(sam.getByText("The right code is SUP-019")).toBeVisible();
  await expect(sam.getByText(/^Sam$/).first()).toBeVisible();
});
