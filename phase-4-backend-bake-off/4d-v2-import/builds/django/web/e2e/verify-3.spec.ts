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

test("Try it: a refetch under my open editor never lets my save overwrite another's (item 23, X17)", async ({ browser }) => {
  const mine = await (await browser.newContext()).newPage();
  const theirs = await (await browser.newContext()).newPage();
  await signIn(mine, "siraj");
  await upload(mine, "suppliers-to-fix", "refetch x17.xlsx");
  await chooseNewTable(mine);
  await mine.getByLabel("Table name").fill("Refetch x17");
  await mine.getByLabel("Table name").press("Enter");
  await expect(mine.getByText("The new table “Refetch x17” will be in Purchasing.")).toBeVisible();
  await mine.getByRole("button", { name: "Next" }).click();
  await mine.getByLabel("Required: Supplier name").click();
  await mine.getByRole("button", { name: "Preview import" }).click();
  await mine.getByRole("button", { name: /^Import \d+ rows?$/ }).click();
  await mine.getByRole("link", { name: /^See the \d+ rows? in Rows to fix$/ }).click();
  const url = mine.url();
  await signIn(theirs, "siraj");
  await theirs.goto(url);

  await mine.getByLabel("City of row 9").fill("mine"); // my editor is open, focus stays in it
  await theirs.getByLabel("City of row 9").fill("theirs");
  await theirs.getByLabel("City of row 9").press("Enter");
  await expect(theirs.getByLabel("City of row 9")).toHaveValue("theirs");

  // A reconnect refetches my list while my editor stays open.
  const refetched = mine.waitForResponse((r) => r.url().includes("/rows-to-fix?") && r.request().method() === "GET");
  await mine.context().setOffline(true);
  await mine.context().setOffline(false);
  await refetched;
  await expect(mine.getByLabel("City of row 9")).toBeFocused();
  await expect(mine.getByLabel("City of row 9")).toHaveValue("mine");

  await mine.getByLabel("City of row 9").press("Enter");
  const row9 = mine.getByRole("row").filter({ has: mine.getByLabel("City of row 9") });
  await expect(row9.getByRole("alert")).toHaveText("Siraj changed this row while you were editing it. Your change wasn't saved.");
  await theirs.reload();
  await expect(theirs.getByLabel("City of row 9")).toHaveValue("theirs");
});
