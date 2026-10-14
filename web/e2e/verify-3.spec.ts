import { expect, type Page, test } from "@playwright/test";
import { chooseNewTable, makeFile, signIn } from "./helpers";

async function upload(page: Page, kind: string, name: string) {
  await page.goto(`${process.env.E2E_BASE_URL}/import?module=1`);
  await page.getByLabel("Spreadsheet file").setInputFiles(makeFile(kind, name));
  await page.getByRole("button", { name: "Next" }).click();
}

test("Try it: a waiting row says it will update its record, and once fixed shows Updated (D29)", async ({ page }) => {
  await signIn(page, "siraj");
  await upload(page, "products", "Parts d29.xlsx");
  await chooseNewTable(page);
  await page.getByLabel("Table name").fill("Parts d29");
  await page.getByLabel("Table name").press("Enter");
  await expect(page.getByText("The new table “Parts d29” will be in Purchasing.")).toBeVisible();
  await page.getByRole("button", { name: "Next" }).click();
  await page.getByLabel("Key column: Code").click();
  await page.getByRole("button", { name: "Preview import" }).click();
  await page.getByRole("button", { name: "Import 10 rows" }).click();
  await expect(page.getByText("10 added")).toBeVisible({ timeout: 30_000 });

  await upload(page, "price-list-bad", "prices d29.xlsx");
  await page.getByRole("radio", { name: "Parts d29 in Purchasing" }).click();
  await page.getByRole("button", { name: "Next" }).click();
  await page.getByRole("button", { name: "Preview import" }).click();
  await page.getByRole("button", { name: "Import 1 row" }).click();
  await page.getByRole("link", { name: "See the 1 row in Rows to fix" }).click();

  const waiting = page.getByRole("table", { name: "Rows to fix" });
  await expect(waiting.getByText("to update its record")).toBeVisible();
  await page.getByLabel("Price of row 3").fill("22");
  await page.getByLabel("Price of row 3").press("Enter");
  await expect(waiting.getByText("Updated", { exact: true })).toBeVisible();
  await expect(waiting.getByText("Added", { exact: true })).toHaveCount(0);

  await page.getByLabel("Status").click();
  await page.getByRole("option", { name: "Updated" }).click();
  await expect(page.getByRole("table", { name: "Rows to fix" }).getByRole("cell", { name: "3" }).first()).toBeVisible();
  await expect(page.getByRole("table", { name: "Rows to fix" }).getByText("Updated", { exact: true })).toBeVisible();
});

test("Try it: a new comment shows its time in my time zone at once (D32)", async ({ page }) => {
  await signIn(page, "siraj");
  await upload(page, "suppliers-to-fix", "comments d32.xlsx");
  await chooseNewTable(page);
  await page.getByLabel("Table name").fill("Comments d32");
  await page.getByLabel("Table name").press("Enter");
  await expect(page.getByText("The new table “Comments d32” will be in Purchasing.")).toBeVisible();
  await page.getByRole("button", { name: "Next" }).click();
  await page.getByRole("button", { name: "Preview import" }).click();
  await page.getByRole("button", { name: /^Import \d+ rows$/ }).click();
  await page.getByRole("link", { name: /^See the \d+ rows? in Rows to fix$/ }).click();
  await page.getByRole("button", { name: /^Comments \(0\)$/ }).first().click();
  await page.getByLabel(/^Comment on row \d+$/).first().fill("checking the time");
  await page.getByRole("button", { name: "Comment", exact: true }).click();
  const hour = new Intl.DateTimeFormat("en-GB", { timeZone: "Asia/Kolkata", hour: "2-digit", hour12: false })
    .format(new Date())
    .padStart(2, "0");
  const item = page.getByRole("listitem").filter({ hasText: "checking the time" });
  await expect(item).toBeVisible();
  await expect(item).toContainText(new RegExp(` ${hour}:\\d\\d`)); // IST, not the server's UTC
});
