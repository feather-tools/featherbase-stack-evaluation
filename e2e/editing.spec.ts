import { Browser, expect, request as playwrightRequest, test } from "@playwright/test";
import { startE2eDatabase, stopE2eDatabase } from "./db";
import { addTodo, allTodos, clearAll, item, newTitle, open, titles } from "./helpers";
import { baseUrl } from "./server";
import { SAM, SIGNED_OUT } from "./users";

test.beforeEach(async ({ request }) => clearAll(request));

// A second person, signed in in their own browser.
async function samPage(browser: Browser) {
  const api = await playwrightRequest.newContext({ baseURL: baseUrl() });
  const up = await api.post("/auth/signup", { data: SAM });
  if (!up.ok()) expect((await api.post("/auth/signin", { data: SAM })).status()).toBe(200);
  const context = await browser.newContext({ storageState: await api.storageState() });
  await api.dispose();
  const page = await context.newPage();
  await open(page);
  return page;
}

const renameBox = (page: import("@playwright/test").Page) =>
  page.getByRole("textbox", { name: "Todo title", exact: true });

// Asks /ready the way a load balancer would: no session cookie.
const probe = () => playwrightRequest.newContext({ baseURL: baseUrl(), storageState: SIGNED_OUT });

async function waitForReady(want: number) {
  const api = await probe();
  await expect
    .poll(async () => (await api.get("/ready", { timeout: 30_000 })).status(), { timeout: 90_000, intervals: [500] })
    .toBe(want);
  await api.dispose();
}

test.describe("Competing edits are caught", () => {
  test("Someone saved first", async ({ page, request, browser }) => {
    await addTodo(request, "Buy milk");
    await open(page);
    const sam = await samPage(browser);

    await item(page, "Buy milk").getByRole("button", { name: "Rename" }).click();
    await item(sam, "Buy milk").getByRole("button", { name: "Rename" }).click();
    await renameBox(sam).fill("Buy oat milk");
    await renameBox(sam).press("Enter");
    await expect(titles(sam)).toHaveText(["Buy oat milk"]);

    await renameBox(page).fill("Buy whole milk");
    await renameBox(page).press("Enter");
    await expect(page.getByRole("alert")).toHaveText(
      /^Someone else changed this todo while you were editing\. Their title: “Buy oat milk”\s*Save mine anyway$/,
    );
    await expect(renameBox(page)).toHaveValue("Buy whole milk");
    expect((await allTodos(request)).map((t) => t.title)).toEqual(["Buy oat milk"]);

    await expect(page.getByRole("button", { name: "Save mine anyway" })).toBeFocused();
    await page.getByRole("button", { name: "Save mine anyway" }).click();
    await expect(titles(page)).toHaveText(["Buy whole milk"]);
    await expect(item(page, "Buy whole milk").getByRole("button", { name: "Rename" })).toBeFocused();
    const [saved] = await allTodos(request);
    expect([saved.title, saved.version]).toEqual(["Buy whole milk", 3]);
    await sam.context().close();
  });

  test("Someone deleted it", async ({ page, request, browser }) => {
    await addTodo(request, "Buy milk");
    await open(page);
    await item(page, "Buy milk").getByRole("button", { name: "Rename" }).click();
    await renameBox(page).fill("Buy oat milk");

    const sam = await samPage(browser);
    await item(sam, "Buy milk").getByRole("button", { name: "Delete" }).click();
    await expect(item(sam, "Buy milk")).toHaveCount(0);

    await page.getByRole("button", { name: "Save" }).click();
    await expect(page.getByRole("alert")).toHaveText(
      "This todo no longer exists. Your text is kept above; it won't be added again.",
    );
    await expect(renameBox(page)).toHaveValue("Buy oat milk");
    expect(await allTodos(request)).toEqual([]);
    await sam.context().close();
  });
});

test.describe("Failed saves can be retried", () => {
  test("The server can't be reached", async ({ page, request }) => {
    const milk = await addTodo(request, "Buy milk");
    await open(page);
    await page.route("**/todos/*", (route) =>
      route.request().method() === "PATCH" ? route.abort("internetdisconnected") : route.continue(),
    );
    await item(page, "Buy milk").getByRole("button", { name: "Rename" }).click();
    await renameBox(page).fill("Buy bread");
    await renameBox(page).press("Enter");
    await expect(page.getByRole("alert")).toHaveText(/^Not saved: couldn't reach the server\.\s*Retry$/);
    await expect(renameBox(page)).toHaveValue("Buy bread");
    expect(await allTodos(request)).toEqual([milk]);

    await page.unrouteAll();
    await expect(renameBox(page)).toBeFocused();
    await page.getByRole("button", { name: "Retry" }).click();
    await expect(titles(page)).toHaveText(["Buy bread"]);
    await expect(item(page, "Buy bread").getByRole("button", { name: "Rename" })).toBeFocused();
    const [saved] = await allTodos(request);
    expect([saved.title, saved.version]).toEqual(["Buy bread", 2]);
  });
});

test.describe("No duplicates from lost replies", () => {
  test("The reply is lost", async ({ page, request }) => {
    await open(page);
    let reached = 0;
    await page.route("**/todos", async (route) => {
      if (route.request().method() !== "POST") return route.continue();
      // The add reaches the server and is saved; its reply never arrives.
      await route.fetch();
      reached++;
      await route.abort("connectionreset");
    });
    await newTitle(page).fill("Buy milk");
    await newTitle(page).press("Enter");
    await expect(page.getByRole("alert")).toHaveText(/^Not saved: couldn't reach the server\.\s*Retry$/);
    expect(reached).toBe(1);
    expect((await allTodos(request)).map((t) => t.title)).toEqual(["Buy milk"]);

    await page.unrouteAll();
    await page.getByRole("button", { name: "Retry" }).click();
    await expect(titles(page)).toHaveText(["Buy milk"]);
    await expect(page.getByRole("alert")).toHaveCount(0);
    await expect(newTitle(page)).toBeFocused();
    expect((await allTodos(request)).map((t) => t.title)).toEqual(["Buy milk"]);
    await page.reload();
    await expect(titles(page)).toHaveText(["Buy milk"]);
  });
});

test.describe("An unavailable database is never hidden", () => {
  test.setTimeout(240_000);

  test("The database goes away and returns", async ({ page, request }) => {
    await addTodo(request, "Buy milk");
    await open(page);
    stopE2eDatabase();
    try {
      await waitForReady(503);
      await newTitle(page).fill("Walk dog");
      await newTitle(page).press("Enter");
      await expect(page.getByRole("alert")).toHaveText(
        /^The database is unavailable, so nothing was saved\. Try again shortly\.\s*Retry$/,
      );
      await expect(newTitle(page)).toHaveValue("Walk dog");
    } finally {
      startE2eDatabase();
    }
    await waitForReady(200);
    await page.getByRole("button", { name: "Retry" }).click();
    await expect(titles(page)).toHaveText(["Walk dog", "Buy milk"]);
    await expect(newTitle(page)).toBeFocused();
    await page.reload();
    await expect(titles(page)).toHaveText(["Walk dog", "Buy milk"]);
  });
});

test.describe("Readiness reflects the database", () => {
  test.setTimeout(240_000);

  test("Database down", async () => {
    const api = await probe();
    const up = await api.get("/ready");
    expect([up.status(), await up.json()]).toEqual([200, { ready: true, schemaVersion: 4 }]);
    stopE2eDatabase();
    try {
      await waitForReady(503);
      const down = await api.get("/ready");
      expect(await down.json()).toEqual({
        code: "unavailable",
        message: "not ready: the database is unavailable",
        details: null,
        internal_message: null,
      });
    } finally {
      startE2eDatabase();
    }
    await waitForReady(200);
    await api.dispose();
  });
});
