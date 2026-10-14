import { expect, test } from "@playwright/test";
import { chooseNewTable, makeFile, signIn } from "./helpers";

test("A workbook with one sheet", async ({ page }) => {
  await signIn(page, "siraj");
  await page.getByRole("region", { name: "Purchasing" }).getByRole("link", { name: "Import from Excel or CSV" }).click();
  await page.getByLabel("Spreadsheet file").setInputFiles(makeFile("suppliers-40", "suppliers.xlsx"));
  await expect(page.getByRole("heading", { name: "Which row holds the column names?" })).toBeVisible();
  await expect(page.getByRole("listitem").filter({ hasText: "Sheet" })).toHaveCount(0);
});

test("Header on row 1", async ({ page }) => {
  await signIn(page, "siraj");
  await page.goto(`${process.env.E2E_BASE_URL}/import`);
  await page.getByLabel("Spreadsheet file").setInputFiles(makeFile("suppliers-40", "suppliers.xlsx"));
  const rows = page.getByRole("table", { name: "The first 10 rows" }).getByRole("row");
  await expect(rows).toHaveCount(10);
  await expect(rows.first()).toHaveAttribute("aria-selected", "true");
  await expect(page.getByText("Row 1 is the header; the 40 rows below it are the data.")).toBeVisible();
});

test("Into a new table", async ({ page }) => {
  await signIn(page, "siraj");
  await page.getByRole("region", { name: "Purchasing" }).getByRole("link", { name: "Import from Excel or CSV" }).click();
  await page.getByLabel("Spreadsheet file").setInputFiles(makeFile("suppliers-40", "suppliers-2026.xlsx"));
  await page.getByRole("button", { name: "Next" }).click();
  await expect(page.getByRole("heading", { name: "Where should the rows go?" })).toBeVisible();
  await expect(page.getByLabel("Table name")).toHaveValue("Suppliers");
  await expect(page.getByLabel("Module")).toHaveText("Purchasing");
  await expect(page.getByText("The new table “Suppliers” will be in Purchasing.")).toBeVisible();
});

test("Samples and counts", async ({ page }) => {
  await signIn(page, "siraj");
  await page.getByRole("region", { name: "Purchasing" }).getByRole("link", { name: "Import from Excel or CSV" }).click();
  await page.getByLabel("Spreadsheet file").setInputFiles(makeFile("suppliers-40-na", "suppliers.xlsx"));
  await page.getByRole("button", { name: "Next" }).click();
  await page.getByRole("button", { name: "Next" }).click();
  await expect(page.getByRole("heading", { name: "Columns of the new table “Suppliers”" })).toBeVisible();
  const rating = page.getByRole("group", { name: "Rating" });
  await expect(rating.getByLabel("Type of Rating")).toHaveText("Whole number");
  await expect(rating.getByText("Whole numbers")).toBeVisible();
  await expect(rating.getByText("2 · 3 · 4")).toBeVisible();
  await expect(rating.getByText("1 of 40 don't fit")).toBeVisible();
  await expect(page.getByRole("group", { name: "Name" }).getByText("all 40 fit")).toBeVisible();
  await expect(page.getByRole("group", { name: "Since" }).getByText("18/01/2020 · 04/02/2020 · 21/02/2020")).toBeVisible();
});

test("Everything fits", async ({ page }) => {
  await signIn(page, "siraj");
  await page.getByRole("region", { name: "Purchasing" }).getByRole("link", { name: "Import from Excel or CSV" }).click();
  await page.getByLabel("Spreadsheet file").setInputFiles(makeFile("suppliers-40", "suppliers.xlsx"));
  await page.getByRole("button", { name: "Next" }).click();
  await page.getByRole("button", { name: "Next" }).click();
  await page.getByRole("button", { name: "Preview import" }).click();
  await expect(page.getByRole("heading", { name: "Preview" })).toBeVisible();
  await expect(page.getByText("Nothing has been saved yet.")).toBeVisible();
  await expect(page.getByText("40 will be added")).toBeVisible();
  await expect(page.getByRole("button", { name: "Import 40 rows" })).toBeVisible();
});

test("The new table opens with every row", async ({ page }) => {
  await signIn(page, "siraj");
  await page.getByRole("region", { name: "Purchasing" }).getByRole("link", { name: "Import from Excel or CSV" }).click();
  await page.getByLabel("Spreadsheet file").setInputFiles(makeFile("suppliers-40", "suppliers.xlsx"));
  await page.getByRole("button", { name: "Next" }).click();
  await page.getByLabel("Table name").fill("Suppliers e2e");
  await page.getByLabel("Table name").press("Enter");
  await expect(page.getByText("The new table “Suppliers e2e” will be in Purchasing.")).toBeVisible();
  await page.getByRole("button", { name: "Next" }).click();
  await page.getByRole("button", { name: "Preview import" }).click();
  await page.getByRole("button", { name: "Import 40 rows" }).click();
  await expect(page.getByText("40 added")).toBeVisible({ timeout: 30_000 });
  await page.getByRole("link", { name: "Open table" }).click();
  await expect(page.getByRole("heading", { name: "Suppliers e2e" })).toBeVisible();
  await expect(page.getByText("40 records")).toBeVisible();
  const rows = page.getByRole("table", { name: "Records" }).getByRole("row");
  await expect(rows).toHaveCount(41); // the header and 40 records
  await expect(rows.nth(1)).toContainText("Supplier 1");
  await expect(rows.nth(1)).toContainText("18/01/2020");
});

test("Try it: a table of more than 100 records pages", async ({ page }) => {
  await signIn(page, "siraj");
  await page.goto(`${process.env.E2E_BASE_URL}/import?module=1`);
  await page.getByLabel("Spreadsheet file").setInputFiles(makeFile("suppliers-150", "big suppliers.xlsx"));
  await page.getByRole("button", { name: "Next" }).click();
  await chooseNewTable(page);
  await page.getByRole("button", { name: "Next" }).click();
  await page.getByRole("button", { name: "Preview import" }).click();
  await page.getByRole("button", { name: "Import 150 rows" }).click();
  await page.getByRole("link", { name: "Open table" }).click();
  await expect(page.getByText("Rows 1–100 of 150")).toBeVisible();
  await page.getByRole("button", { name: "Next" }).click();
  await expect(page.getByText("Rows 101–150 of 150")).toBeVisible();
  await expect(page.getByRole("table", { name: "Records" }).getByRole("row").nth(1)).toContainText("Supplier 101");
});

test("Try it: a refused change is shown, and Import waits for a good preview", async ({ page }) => {
  await signIn(page, "siraj");
  await page.goto(`${process.env.E2E_BASE_URL}/import?module=1`);
  await page.getByLabel("Spreadsheet file").setInputFiles(makeFile("arrivals", "arrivals.xlsx"));
  await page.getByRole("button", { name: "Next" }).click();
  await page.getByRole("button", { name: "Next" }).click();
  const arrived = page.getByRole("group", { name: "Arrived" });
  await arrived.getByRole("button", { name: "Change" }).nth(1).click();
  await arrived.getByLabel("Time zone of Arrived").fill("not-a-zone");
  await arrived.getByLabel("Time zone of Arrived").press("Enter");
  await expect(page.getByRole("alert")).toContainText("not-a-zone isn't a time zone");
  await page.getByRole("button", { name: "Preview import" }).click();
  await expect(page.getByRole("button", { name: "Import 5 rows" })).toBeDisabled();
});

test("Try it: signing in works before the CSRF cookie has arrived", async ({ page, context }) => {
  await page.goto(`${process.env.E2E_BASE_URL}/sign-in`);
  await context.clearCookies(); // as if the first cookie request were still on its way
  await page.getByLabel("Username").fill("siraj");
  await page.getByLabel("Password").fill("featherbase");
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page.getByRole("heading", { name: "Modules" })).toBeVisible();
});

test("Try it: a workbook with several sheets asks which sheet first", async ({ page }) => {
  await signIn(page, "siraj");
  await page.goto(`${process.env.E2E_BASE_URL}/import?module=1`);
  await page.getByLabel("Spreadsheet file").setInputFiles(makeFile("several-sheets", "suppliers.xlsx"));
  await expect(page.getByRole("heading", { name: "Which sheet?" })).toBeVisible();
  await expect(page.getByRole("radio", { name: /Suppliers/ })).toBeChecked();
  await expect(page.getByText("hidden")).toBeVisible();
  await page.getByRole("radio", { name: /Archive/ }).click();
  await page.getByRole("button", { name: "Next" }).click();
  await expect(page.getByText("Row 1 is the header; the 3 rows below it are the data.")).toBeVisible();
});

test("Try it: someone who can't create tables isn't offered an import", async ({ page }) => {
  await signIn(page, "sam");
  await expect(page.getByRole("region", { name: "Purchasing" })).toBeVisible();
  await expect(page.getByRole("link", { name: "Import from Excel or CSV" })).toHaveCount(0);
});

test("Try it: rows that don't fit block Import until Rows to fix exists", async ({ page }) => {
  await signIn(page, "siraj");
  await page.goto(`${process.env.E2E_BASE_URL}/import?module=1`);
  await page.getByLabel("Spreadsheet file").setInputFiles(makeFile("suppliers-40-na", "misfit.xlsx"));
  await page.getByRole("button", { name: "Next" }).click();
  await chooseNewTable(page);
  await page.getByRole("button", { name: "Next" }).click();
  await page.getByRole("button", { name: "Preview import" }).click();
  await expect(page.getByText("39 will be added · 1 will go to Rows to fix")).toBeVisible();
  await expect(page.getByRole("alert")).toContainText("1 row doesn't fit yet; fix it in the file first.");
  await expect(page.getByRole("button", { name: "Import 39 rows" })).toBeDisabled();
});
