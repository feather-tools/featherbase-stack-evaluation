import { execFileSync } from "node:child_process";
import path from "node:path";
import { expect, test } from "@playwright/test";
import { chooseNewTable, makeFile, signIn } from "./helpers";

const SERVER = path.resolve(import.meta.dirname, "../../server");

test("Try it: rows that don't fit wait; fix one by hand, round all, fill all, export the rest", async ({ page }) => {
  await signIn(page, "siraj");
  await page.goto(`${process.env.E2E_BASE_URL}/import?module=1`);
  await page.getByLabel("Spreadsheet file").setInputFiles(makeFile("suppliers-to-fix", "suppliers to fix.xlsx"));
  await page.getByRole("button", { name: "Next" }).click();
  await chooseNewTable(page);
  await page.getByLabel("Table name").fill("To fix e2e");
  await page.getByLabel("Table name").press("Enter");
  await expect(page.getByText("The new table “To fix e2e” will be in Purchasing.")).toBeVisible();
  await page.getByRole("button", { name: "Next" }).click();
  await page.getByLabel("Required: Supplier name").click();
  await expect(page.getByRole("group", { name: "Supplier name" }).getByText("1 blank in a required column")).toBeVisible();
  await page.getByRole("button", { name: "Preview import" }).click();
  await expect(page.getByText("15 will be added · 5 will go to Rows to fix")).toBeVisible();
  await page.getByRole("button", { name: "Import 15 rows" }).click();
  await expect(page.getByText("15 added · 5 sent to Rows to fix")).toBeVisible({ timeout: 30_000 });
  await page.getByRole("link", { name: "See the 5 rows in Rows to fix" }).click();

  await expect(page.getByRole("tab", { name: "Rows to fix (5)" })).toHaveAttribute("aria-selected", "true");
  const waiting = page.getByRole("table", { name: "Rows to fix" });
  await expect(waiting.getByText("Rating: “n/a” isn't a whole number")).toHaveCount(2);
  await expect(page.getByLabel("Rating of row 5")).toHaveAttribute("aria-invalid", "true");

  // One row by hand.
  await page.getByLabel("Rating of row 5").fill("3");
  await page.getByLabel("Rating of row 5").press("Enter");
  await expect(page.getByRole("tab", { name: "Rows to fix (4)" })).toBeVisible();

  // A group at once.
  await page.getByRole("button", { name: "Round all 2" }).click();
  await expect(page.getByText("2 saved")).toBeVisible();
  await page.getByLabel("Fill all with… value").fill("Unknown");
  await page.getByRole("button", { name: "Fill all with…" }).click();
  await expect(page.getByText("1 saved")).toBeVisible();
  await expect(page.getByRole("tab", { name: "Rows to fix (1)" })).toBeVisible();

  // What's left, exported.
  const download = page.waitForEvent("download");
  await page.getByRole("link", { name: "Export" }).click();
  const file = path.join(path.dirname(makeFile("suppliers-40", "x.xlsx")), "left.xlsx");
  await (await download).saveAs(file);
  const rows = execFileSync(
    "uv",
    ["run", "python", "-c", "import openpyxl,sys,json; ws=openpyxl.load_workbook(sys.argv[1]).active; print(json.dumps([[c.value for c in r] for r in ws.iter_rows()]))", file],
    { cwd: SERVER },
  ).toString();
  expect(JSON.parse(rows)).toEqual([
    ["Row", "Reason", "Supplier name", "Code", "City", "Rating", "Quantity"],
    [9, "Rating: “n/a” isn't a whole number", "Supplier 8", "SUP-008", "Chennai", "n/a", 80],
  ]);

  await page.getByRole("tab", { name: "Rows", exact: true }).click();
  await expect(page.getByText("19 records")).toBeVisible();
});

async function importToFix(page: import("@playwright/test").Page, kind: string, table: string, required = true) {
  await signIn(page, "siraj");
  await page.goto(`${process.env.E2E_BASE_URL}/import?module=1`);
  await page.getByLabel("Spreadsheet file").setInputFiles(makeFile(kind, `${table}.xlsx`));
  await page.getByRole("button", { name: "Next" }).click();
  await chooseNewTable(page);
  await page.getByLabel("Table name").fill(table);
  await page.getByLabel("Table name").press("Enter");
  await expect(page.getByText(`The new table “${table}” will be in Purchasing.`)).toBeVisible();
  await page.getByRole("button", { name: "Next" }).click();
  if (required) await page.getByLabel("Required: Supplier name").click();
  await page.getByRole("button", { name: "Preview import" }).click();
  await page.getByRole("button", { name: /^Import \d+ rows?$/ }).click();
  await page.getByRole("link", { name: /^See the \d+ rows? in Rows to fix$/ }).click();
  return page.url();
}

test("Try it: a save made while I edit refuses mine, and shows the row as it is now (item 23)", async ({ browser }) => {
  const mine = await (await browser.newContext()).newPage();
  const theirs = await (await browser.newContext()).newPage();
  const url = await importToFix(mine, "suppliers-to-fix", "Race e2e");
  await signIn(theirs, "siraj");
  await theirs.goto(url);

  await mine.getByLabel("City of row 9").fill("mine"); // open, not committed
  await theirs.getByLabel("City of row 9").fill("theirs");
  await theirs.getByLabel("City of row 9").press("Enter");
  await expect(theirs.getByLabel("City of row 9")).toHaveValue("theirs");

  // I fix another row: my list refetches while my edit is open.
  await mine.getByLabel("Rating of row 5").fill("3");
  await mine.getByLabel("Rating of row 5").press("Enter");
  const row9 = mine.getByRole("row").filter({ has: mine.getByLabel("City of row 9") });
  await expect(row9.getByRole("alert")).toHaveText("Siraj changed this row while you were editing it. Your change wasn't saved.");
  await expect(mine.getByLabel("City of row 9")).toHaveValue("theirs");
  await mine.getByLabel("City of row 9").press("Enter"); // nothing of mine is left to save
  await theirs.reload();
  await expect(theirs.getByLabel("City of row 9")).toHaveValue("theirs");
});

test("Try it: Enter then Tab saves once, with no conflict", async ({ page }) => {
  await importToFix(page, "suppliers-to-fix", "Tab e2e");
  // The reply comes after I have already tabbed away, as on a slow line.
  await page.route("**/api/rows-to-fix/*/edit", async (route) => {
    await new Promise((done) => setTimeout(done, 700));
    await route.continue();
  });
  await page.getByLabel("City of row 12").fill("Kochi");
  await page.getByLabel("City of row 12").press("Enter");
  await page.keyboard.press("Tab");
  await page.getByLabel("City of row 9").fill("Madurai");
  await page.getByLabel("City of row 9").press("Enter");
  await expect(page.getByLabel("City of row 9")).toHaveValue("Madurai");
  await page.waitForTimeout(1500); // every reply, delayed, is in
  await page.waitForLoadState("networkidle");
  await expect(page.getByRole("alert").filter({ hasText: "changed this row" })).toHaveCount(0);
  await expect(page.getByLabel("City of row 12")).toHaveValue("Kochi");
});

test("Try it: Rows to fix pages its rows", async ({ page }) => {
  await importToFix(page, "many-to-fix", "Many e2e");
  await expect(page.getByRole("tab", { name: "Rows to fix (150)" })).toBeVisible();
  await expect(page.getByText("Rows 1–100 of 150")).toBeVisible();
  await page.getByRole("navigation", { name: "Pages of rows to fix" }).getByRole("button", { name: "Next" }).click();
  await expect(page.getByText("Rows 101–150 of 150")).toBeVisible();
  await expect(page.getByLabel("Code of row 152")).toHaveValue("SUP-150");
});
