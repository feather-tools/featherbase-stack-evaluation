import { expect, type Page, test } from "@playwright/test";
import { chooseNewTable, makeFile, signIn } from "./helpers";

async function upload(page: Page, kind: string, name: string) {
  await page.goto(`${process.env.E2E_BASE_URL}/import?module=1`);
  await page.getByLabel("Spreadsheet file").setInputFiles(makeFile(kind, name));
  await page.getByRole("button", { name: "Next" }).click();
}

async function newTable(page: Page, kind: string, table: string, key?: string) {
  await upload(page, kind, `${table}.xlsx`);
  await chooseNewTable(page);
  await page.getByLabel("Table name").fill(table);
  await page.getByLabel("Table name").press("Enter");
  await expect(page.getByText(`The new table “${table}” will be in Purchasing.`)).toBeVisible();
  await page.getByRole("button", { name: "Next" }).click();
  if (key) await page.getByLabel(`Key column: ${key}`).click();
  await page.getByRole("button", { name: "Preview import" }).click();
  await page.getByRole("button", { name: /^Import \d+ rows?$/ }).click();
  await expect(page.getByText(/^\d+ added/)).toBeVisible({ timeout: 30_000 });
}

test("Try it: a price list updates Products, only its prices, keeping a blank Discount's value", async ({ page }) => {
  await signIn(page, "siraj");
  await newTable(page, "products", "Products e2e", "Code");
  await upload(page, "price-list", "price-list.xlsx");
  await page.getByRole("radio", { name: "Products e2e in Purchasing" }).click();
  await expect(page.getByRole("radio", { name: "Products e2e in Purchasing" })).toBeChecked();
  await page.getByRole("button", { name: "Next" }).click();
  await expect(page.getByRole("heading", { name: "Map the columns to “Products e2e”" })).toBeVisible();
  await expect(page.getByRole("radio", { name: "Update matching rows", exact: true })).toBeChecked();
  await expect(page.getByLabel("Match rows on")).toHaveText("Code");
  await expect(page.getByLabel("Price goes into")).toHaveText("Price");
  await page.getByRole("button", { name: "Preview import" }).click();
  await expect(page.getByText("10 will be updated")).toBeVisible();
  await expect(page.getByText("10 rows will be updated. Undo can't restore their old values.")).toBeVisible();
  await page.getByRole("button", { name: "Import 10 rows" }).click();
  await expect(page.getByText("10 updated")).toBeVisible({ timeout: 30_000 });
  await page.getByRole("link", { name: "Open table" }).click();
  const p104 = page.getByRole("table", { name: "Records" }).getByRole("row").filter({ hasText: "P-104" });
  await expect(p104).toContainText("41");
  await expect(p104).toContainText("5"); // the blank Discount kept its value
});

test("Try it: Pune isn't one of City's options; Add Pune as an option", async ({ page }) => {
  await signIn(page, "siraj");
  await newTable(page, "suppliers-cities", "City suppliers e2e", "Code");
  await upload(page, "suppliers-pune", "more suppliers.xlsx");
  await page.getByRole("radio", { name: "City suppliers e2e in Purchasing" }).click();
  await page.getByRole("button", { name: "Next" }).click();
  await page.getByRole("radio", { name: "Update matching rows and add the rest" }).click();
  await page.getByRole("button", { name: "Preview import" }).click();
  await expect(page.getByText("4 will be added · 2 will go to Rows to fix")).toBeVisible();
  await expect(page.getByText("City: isn't one of the options (2)")).toBeVisible();
  await page.getByRole("button", { name: "Import 4 rows" }).click();
  await page.getByRole("link", { name: "See the 2 rows in Rows to fix" }).click();
  await expect(page.getByText("City: “Pune” isn't one of the options")).toHaveCount(2);
  await page.getByRole("button", { name: "Add Pune as an option" }).click();
  await expect(page.getByText("2 saved")).toBeVisible();
  await expect(page.getByRole("tab", { name: "Rows to fix (0)" })).toBeVisible();
  await page.getByRole("tab", { name: "Rows", exact: true }).click();
  await expect(page.getByText("26 records")).toBeVisible();
});
