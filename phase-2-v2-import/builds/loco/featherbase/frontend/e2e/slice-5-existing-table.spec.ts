import { expect, test, type Page } from "@playwright/test";
import { file, signIn } from "./helpers";

/** Uploads a file and goes through the header step. */
async function upload(page: Page, name: string) {
  await page.getByRole("link", { name: "Import a file…" }).first().click();
  await page.getByLabel("File").setInputFiles(file(name));
  await expect(page.getByText(/header/i).first()).toBeVisible();
  await page.getByRole("button", { name: "Next" }).click();
}

async function intoNewTable(page: Page, name: string, onColumns?: () => Promise<void>) {
  await page.getByRole("radio", { name: "A new table" }).click();
  await page.locator("#tname").fill(name);
  await page.getByRole("button", { name: "Next" }).click();
  if (onColumns) await onColumns();
  await page.getByRole("button", { name: "Preview import" }).click();
  await page.getByRole("button", { name: /^Import|^Create/ }).click();
  await expect(page.getByTestId("summary")).toBeVisible();
}

// README "Slice 5 — into an existing table".
test("a price list updates only the prices, and a blank Discount keeps its value", async ({ page }) => {
  await signIn(page, "siraj@example.com");
  await upload(page, "products.xlsx");
  await intoNewTable(page, "Products e2e", async () => {
    await page.getByRole("checkbox", { name: "Key" }).first().click();
    await expect(page.getByRole("checkbox", { name: "Key" }).first()).toBeChecked();
  });
  await expect(page.getByTestId("summary")).toHaveText("10 added");

  await upload(page, "prices.xlsx");
  // The table whose columns match is chosen.
  await expect(page.getByRole("radio", { name: /Products e2e/ })).toBeChecked();
  await page.getByRole("button", { name: "Next" }).click();
  await expect(page.getByRole("radio", { name: "Update matching rows", exact: true })).toBeChecked();
  await expect(page.getByLabel("Match rows on")).toHaveValue(/\d+/);
  await expect(page.getByLabel("Match rows on").locator("option:checked")).toHaveText("Code");
  await page.getByRole("button", { name: "Preview import" }).click();
  await expect(page.getByTestId("counts")).toHaveText("10 will be updated");
  await expect(page.getByText("10 rows will be updated. Undo can't restore their old values.")).toBeVisible();
  await page.getByRole("button", { name: "Import 10 rows" }).click();
  await expect(page.getByTestId("summary")).toHaveText("10 updated");
  await page.getByRole("link", { name: "Open table" }).click();
  const p104 = page.getByRole("row").filter({ hasText: "P-104" });
  await expect(p104).toContainText("Part 4");
  await expect(p104).toContainText("450");
  await expect(p104.getByRole("cell").last()).toHaveText("5"); // Discount, blank in the file, kept
  await expect(page.getByRole("tab", { name: "Rows (10)" })).toBeVisible();
});

// Review task 5.7: "Add as an option", checked in the browser.
test("a value that isn't one of the options is added as an option from Rows to fix", async ({ page }) => {
  await signIn(page, "siraj@example.com");
  await upload(page, "vendors.xlsx");
  await intoNewTable(page, "Vendors e2e", async () => {
    await expect(page.getByLabel("Type of City")).toHaveValue("Single choice");
  });
  await expect(page.getByTestId("summary")).toHaveText("20 added");

  await upload(page, "more-vendors.xlsx");
  await expect(page.getByRole("radio", { name: /Vendors e2e/ })).toBeChecked();
  await page.getByRole("button", { name: "Next" }).click();
  await expect(page.getByRole("radio", { name: "Add every row" })).toBeChecked();
  await page.getByRole("button", { name: "Preview import" }).click();
  await expect(page.getByTestId("counts")).toHaveText("2 will be added · 2 will go to Rows to fix");
  await page.getByRole("button", { name: "Import 2 rows" }).click();
  await page.getByRole("link", { name: "2 sent to Rows to fix" }).click();
  await expect(page.getByText("City: “Pune” isn't one of the options").first()).toBeVisible();
  await page.getByRole("button", { name: "Add Pune as an option" }).click();
  await expect(page.getByRole("tab", { name: "Rows to fix (0)" })).toBeVisible();
  await expect(page.getByRole("tab", { name: "Rows (24)" })).toBeVisible();
});
