import { expect, test } from "@playwright/test";
import { makeFile, signIn } from "./helpers";

test("Try it: every value type is read, explained on the review and stored", async ({ page }) => {
  await signIn(page, "siraj");
  await page.goto(`${process.env.E2E_BASE_URL}/import?module=1`);
  await page.getByLabel("Spreadsheet file").setInputFiles(makeFile("value-types", "values.xlsx"));
  await page.getByRole("button", { name: "Next" }).click();
  await page.getByLabel("Table name").fill("Value types e2e");
  await page.getByLabel("Table name").press("Enter");
  await expect(page.getByText("The new table “Value types e2e” will be in Purchasing.")).toBeVisible();
  await page.getByRole("button", { name: "Next" }).click();

  await expect(page.getByRole("group", { name: "Discount" }).getByText("Percent cells")).toBeVisible();
  await expect(page.getByRole("group", { name: "Amount" }).getByText("₹, as most cells show")).toBeVisible();
  const since = page.getByRole("group", { name: "Since" });
  await expect(since.getByText("Text dates read as day/month")).toBeVisible();
  const city = page.getByRole("group", { name: "City" });
  await expect(city.getByText("chennai and Chennai merged as Chennai")).toBeVisible();
  await expect(city.getByText("Options: Mumbai, Pune, Chennai")).toBeVisible();
  const website = page.getByRole("group", { name: "Website" });
  await expect(website.getByText("https:// added to 10 links")).toBeVisible();
  const phone = page.getByRole("group", { name: "Phone" });
  await expect(phone.getByText("Phones without a code read as India (+91)")).toBeVisible();

  // Overrides change what will be stored.
  await website.getByRole("button", { name: "Keep as written" }).click();
  await expect(website.getByText("Links kept as written")).toBeVisible();
  await expect(website.getByText("supplier1.in · https://supplier2.in · supplier3.in")).toBeVisible();
  await since.getByRole("button", { name: "Change" }).click();
  await since.getByLabel("Date order of Since").click();
  await page.getByRole("option", { name: "month/day" }).click();
  await expect(since.getByText("Text dates read as month/day")).toBeVisible();
  await expect(since.getByText("10 of 20 don't fit")).toBeVisible();
  await since.getByLabel("Date order of Since").click();
  await page.getByRole("option", { name: "day/month" }).click();
  await expect(since.getByText("all 20 fit")).toBeVisible();

  await page.getByRole("button", { name: "Preview import" }).click();
  await page.getByRole("button", { name: "Import 20 rows" }).click();
  await expect(page.getByText("20 added")).toBeVisible({ timeout: 30_000 });
  await page.getByRole("link", { name: "Open table" }).click();
  const first = page.getByRole("table", { name: "Records" }).getByRole("row").nth(1);
  await expect(first).toContainText("8.0%");
  await expect(first).toContainText("₹1,250.50");
  await expect(first).toContainText("25/12/2020");
  await expect(first).toContainText("Mumbai");
  await expect(first).toContainText("supplier1.in");
  await expect(first).toContainText("+91 98000 40001");
});
