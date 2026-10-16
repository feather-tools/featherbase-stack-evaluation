import { expect, test } from "@playwright/test";
import { chooseNewTable, makeFile, signIn } from "./helpers";

test("Try it: a messy workbook — its sheet, its header, a renamed table and a repeated key", async ({ page }) => {
  await signIn(page, "siraj");
  await page.goto(`${process.env.E2E_BASE_URL}/import?module=1`);
  await page.getByLabel("Spreadsheet file").setInputFiles(makeFile("messy-suppliers", "messy suppliers.xlsx"));
  await expect(page.getByRole("heading", { name: "Which sheet?" })).toBeVisible();
  await expect(page.getByRole("radio", { name: /Suppliers/ })).toBeChecked();
  await expect(page.getByText("hidden")).toBeVisible();
  await expect(page.getByRole("alert")).toHaveCount(0); // a block about the destination waits for that step
  await page.getByRole("button", { name: "Next" }).click();

  const rows = page.getByRole("table", { name: "The first 10 rows" }).getByRole("row");
  await expect(rows.nth(2)).toHaveAttribute("aria-selected", "true"); // row 3, under the title
  await rows.nth(3).click(); // pick row 4 instead…
  await expect(page.getByText("Row 4 is the header")).toBeVisible();
  await rows.nth(2).click(); // …then back to row 3
  await expect(page.getByText("Row 3 is the header; the 30 rows below it are the data.")).toBeVisible();
  await page.getByRole("button", { name: "Next" }).click();

  await chooseNewTable(page);
  await page.getByLabel("Table name").fill("Messy suppliers e2e");
  await page.getByLabel("Table name").press("Enter");
  await expect(page.getByText("The new table “Messy suppliers e2e” will be in Purchasing.")).toBeVisible();
  await page.getByRole("button", { name: "Next" }).click();

  const code = page.getByRole("group", { name: "Code" });
  await code.getByLabel("Key column: Code").click();
  await expect(code.getByText("1 repeated key")).toBeVisible();
  await expect(page.getByLabel("Display column")).toHaveText("Supplier name");
  await page.getByRole("button", { name: "Preview import" }).click();
  await expect(page.getByText("29 will be added · 1 will go to Rows to fix")).toBeVisible();
  await expect(page.getByText("Code: is also in row 10 (1)")).toBeVisible();
});

test("Try it: a taken name is caught on the destination step", async ({ page }) => {
  await signIn(page, "siraj");
  await page.goto(`${process.env.E2E_BASE_URL}/import?module=1`);
  await page.getByLabel("Spreadsheet file").setInputFiles(makeFile("suppliers-40", "suppliers.xlsx"));
  await page.getByRole("button", { name: "Next" }).click();
  await chooseNewTable(page);
  await page.getByLabel("Table name").fill("Suppliers e2e"); // made by slice 1's test
  await page.getByLabel("Table name").press("Enter");
  await expect(page.getByRole("alert")).toContainText("Purchasing already has a table called Suppliers e2e.");
  await expect(page.getByRole("button", { name: "Import into Suppliers e2e" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Next" })).toBeDisabled();
});
