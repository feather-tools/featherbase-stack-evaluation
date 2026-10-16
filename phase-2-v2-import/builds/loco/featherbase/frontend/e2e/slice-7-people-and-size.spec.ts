import { expect, test } from "@playwright/test";
import { file, importIntoNewTable, signIn } from "./helpers";

// README "Slice 7 — people, rules and size".
// Sam has no rights on the table (granting view-only has no screen yet, so
// the server tests cover "View only"); the destinations leave it out alike.
test("someone who can't add to a table doesn't see it among the destinations", async ({ page, browser }) => {
  await signIn(page, "siraj@example.com");
  await importIntoNewTable(page, "products.xlsx", "Products view-only");
  await page.getByRole("button", { name: "Import 10 rows" }).click();
  await expect(page.getByTestId("summary")).toHaveText("10 added");
  const sam = await (await browser.newContext()).newPage();
  await signIn(sam, "sam@example.com");
  // Nothing to import into: "Import a file…" isn't offered; the page itself
  // still says why.
  await expect(sam.getByRole("link", { name: "Import a file…" })).toHaveCount(0);
  await sam.goto("/import?module=1");
  await sam.getByLabel("File").setInputFiles(file("prices.xlsx"));
  await sam.getByRole("button", { name: "Next" }).click();
  await expect(sam.getByText("Where should the rows go?")).toBeVisible();
  await expect(sam.getByRole("radio", { name: /Products view-only/ })).toHaveCount(0);
  await expect(sam.getByText("You can't create tables in Purchasing; choose a table you can add to or edit.")).toBeVisible();
});

test("50,000 rows show their count while they import", async ({ page }) => {
  test.setTimeout(240_000);
  await signIn(page, "siraj@example.com");
  await importIntoNewTable(page, "big.xlsx", "Big suppliers");
  await page.getByRole("button", { name: "Import 50,000 rows" }).click();
  await expect(page.getByTestId("progress")).toHaveText(/(of 50,000 imported|Reading the file…|Queued)/, { timeout: 60_000 });
  await expect(page.getByTestId("summary")).toHaveText("50,000 added", { timeout: 200_000 });
});
