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
    [9, "Rating: “n/a” isn't a whole number", "Supplier 8", "SUP-008", "Chennai", "n/a", "80"],
  ]);

  await page.getByRole("tab", { name: "Rows", exact: true }).click();
  await expect(page.getByText("19 records")).toBeVisible();
});
