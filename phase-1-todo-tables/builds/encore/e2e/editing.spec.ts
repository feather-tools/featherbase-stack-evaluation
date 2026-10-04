import { Browser, expect, request as playwrightRequest, test } from "@playwright/test";
import { startE2eDatabase, stopE2eDatabase } from "./db";
import { addTodo, allTodos, clearAll, item, newTitle, open, titles, todoAction } from "./helpers";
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

    await todoAction(page, "Buy milk", "Rename");
    await todoAction(sam, "Buy milk", "Rename");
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
    await expect(item(page, "Buy whole milk").getByRole("button", { name: "Task actions" })).toBeFocused();
    const [saved] = await allTodos(request);
    expect([saved.title, saved.version]).toEqual(["Buy whole milk", 3]);
    await sam.context().close();
  });

  test("Someone deleted it", async ({ page, request, browser }) => {
    await addTodo(request, "Buy milk");
    await open(page);
    await todoAction(page, "Buy milk", "Rename");
    await renameBox(page).fill("Buy oat milk");

    const sam = await samPage(browser);
    await todoAction(sam, "Buy milk", "Delete");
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
    await todoAction(page, "Buy milk", "Rename");
    await renameBox(page).fill("Buy bread");
    await renameBox(page).press("Enter");
    await expect(page.getByRole("alert")).toHaveText(/^Not saved: couldn't reach the server\.\s*Retry$/);
    await expect(renameBox(page)).toHaveValue("Buy bread");
    expect(await allTodos(request)).toEqual([milk]);

    await page.unrouteAll();
    await expect(renameBox(page)).toBeFocused();
    await page.getByRole("button", { name: "Retry" }).click();
    await expect(titles(page)).toHaveText(["Buy bread"]);
    await expect(item(page, "Buy bread").getByRole("button", { name: "Task actions" })).toBeFocused();
    const [saved] = await allTodos(request);
    expect([saved.title, saved.version]).toEqual(["Buy bread", 2]);
  });
});

// A lost add: the add reaches the server and is saved, but its reply never
// arrives. The add then waits, visible, under "Unsaved todo" with its own
// Retry (change 06 follow-up), and the add box is free for other todos.
async function loseNextAdd(page: import("@playwright/test").Page) {
  let reached = 0;
  await page.route("**/todos", async (route) => {
    if (route.request().method() !== "POST" || reached > 0) return route.continue();
    await route.fetch();
    reached++;
    await route.abort("connectionreset");
  });
  return () => reached;
}
const unsaved = (page: import("@playwright/test").Page) => page.getByRole("group", { name: "Unsaved todo" });
const unsavedTitle = (page: import("@playwright/test").Page) => unsaved(page).getByRole("textbox", { name: "Unsaved todo title" });

test.describe("No duplicates from lost replies", () => {
  test("The reply is lost", async ({ page, request }) => {
    await open(page);
    const reached = await loseNextAdd(page);
    await newTitle(page).fill("Buy milk");
    await newTitle(page).press("Enter");
    await expect(unsaved(page).getByRole("alert")).toHaveText("Not saved: couldn't reach the server.");
    await expect(unsavedTitle(page)).toHaveValue("Buy milk");
    expect(reached()).toBe(1);
    expect((await allTodos(request)).map((t) => t.title)).toEqual(["Buy milk"]);

    await unsaved(page).getByRole("button", { name: "Retry" }).click();
    await expect(titles(page)).toHaveText(["Buy milk"]);
    await expect(unsaved(page)).toHaveCount(0);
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
    expect([up.status(), await up.json()]).toEqual([200, { ready: true, schemaVersion: 6 }]);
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

test.describe("No duplicates from lost replies: Enter again", () => {
  test("The reply is lost and I press Enter again: one todo", async ({ page, request }) => {
    await open(page);
    await loseNextAdd(page);
    await newTitle(page).fill("Buy milk");
    await newTitle(page).press("Enter");
    await expect(unsavedTitle(page)).toHaveValue("Buy milk");
    await expect(unsavedTitle(page)).toBeFocused();
    await page.keyboard.press("Enter");
    await expect(titles(page)).toHaveText(["Buy milk"]);
    await expect(page.getByRole("status")).toHaveText("Saved.");
    expect((await allTodos(request)).map((t) => t.title)).toEqual(["Buy milk"]);
  });
});

test.describe("No duplicates from lost replies: correcting a lost add", () => {
  // Correcting the unsaved todo and retrying is the same add: one todo, and
  // the list shows what the server has.
  for (const [change, fix] of [
    ["the priority", async (page: import("@playwright/test").Page) => {
      await unsaved(page).getByRole("combobox", { name: "Unsaved todo priority" }).selectOption("high");
    }],
    ["the title", async (page: import("@playwright/test").Page) => {
      await unsavedTitle(page).fill("Buy milk and eggs");
    }],
  ] as const) {
    test(`A lost add, then changing ${change} and pressing Enter: one todo, as corrected`, async ({ page, request }) => {
      await open(page);
      await loseNextAdd(page);
      await newTitle(page).fill("Buy milk");
      await newTitle(page).press("Enter");
      await expect(unsavedTitle(page)).toHaveValue("Buy milk");
      await fix(page);
      await unsavedTitle(page).press("Enter");
      const want = change === "the title" ? ["Buy milk and eggs", "normal"] : ["Buy milk", "high"];
      await expect(titles(page)).toHaveText([want[0]]);
      await expect(page.getByRole("status")).toHaveText("Saved.");
      expect((await allTodos(request)).map((t) => [t.title, t.priority])).toEqual([want]);
      await page.reload();
      await expect(titles(page)).toHaveText([want[0]]);
    });
  }

  test("A lost add whose correction can't be saved keeps the correction and offers Retry", async ({ page, request }) => {
    await open(page);
    await loseNextAdd(page);
    await newTitle(page).fill("Buy milk");
    await newTitle(page).press("Enter");
    await unsavedTitle(page).fill("Buy oat milk");
    await page.route("**/todos/*", (route) =>
      route.request().method() === "PATCH" ? route.abort("connectionreset") : route.continue(),
    );
    await unsavedTitle(page).press("Enter");
    await expect(unsaved(page).getByRole("alert")).toHaveText("Not saved: couldn't reach the server.");
    await expect(unsavedTitle(page)).toHaveValue("Buy oat milk");
    await expect(unsaved(page).getByRole("button", { name: "Retry" })).toBeVisible();
    // The list shows what the server has: the todo as first added.
    await expect(titles(page)).toHaveText(["Buy milk"]);
    expect((await allTodos(request)).map((t) => t.title)).toEqual(["Buy milk"]);

    await page.unroute("**/todos/*");
    await unsaved(page).getByRole("button", { name: "Retry" }).click();
    await expect(titles(page)).toHaveText(["Buy oat milk"]);
    await expect(unsaved(page)).toHaveCount(0);
    expect((await allTodos(request)).map((t) => t.title)).toEqual(["Buy oat milk"]);
  });

  test("A lost add corrected to a title that breaks the rules says which rule and keeps the text", async ({ page, request }) => {
    await open(page);
    await loseNextAdd(page);
    await newTitle(page).fill("Buy milk");
    await newTitle(page).press("Enter");
    const tooLong = "m".repeat(201);
    await unsavedTitle(page).fill(tooLong);
    await unsavedTitle(page).press("Enter");
    await expect(unsaved(page).getByRole("alert")).toHaveText("Titles can be at most 200 characters.");
    await expect(unsavedTitle(page)).toHaveValue(tooLong);
    await expect(unsaved(page).getByRole("button", { name: "Retry" })).toBeVisible();
    expect((await allTodos(request)).map((t) => t.title)).toEqual(["Buy milk"]);

    await unsavedTitle(page).fill("Buy oat milk");
    await unsaved(page).getByRole("button", { name: "Retry" }).click();
    await expect(titles(page)).toHaveText(["Buy oat milk"]);
    expect((await allTodos(request)).map((t) => t.title)).toEqual(["Buy oat milk"]);
  });

  test("A different todo added while one is unsaved is a new todo; the unsaved one waits", async ({ page, request }) => {
    await open(page);
    await loseNextAdd(page);
    await newTitle(page).fill("Buy milk");
    await newTitle(page).press("Enter");
    await expect(newTitle(page)).toHaveValue("");
    await newTitle(page).fill("Walk dog");
    await newTitle(page).press("Enter");
    await expect(titles(page)).toHaveText(["Walk dog"]);
    await expect(unsavedTitle(page)).toHaveValue("Buy milk");
    expect((await allTodos(request)).map((t) => t.title).sort()).toEqual(["Buy milk", "Walk dog"]);

    await unsaved(page).getByRole("button", { name: "Retry" }).click();
    await expect(unsaved(page)).toHaveCount(0);
    await expect(titles(page)).toHaveText(["Walk dog", "Buy milk"]);
    expect((await allTodos(request)).map((t) => t.title)).toEqual(["Walk dog", "Buy milk"]);
  });
});

test.describe("Competing edits are caught: an unsaved todo", () => {
  // Sam, through the API.
  async function samApi() {
    const api = await playwrightRequest.newContext({ baseURL: baseUrl(), storageState: SIGNED_OUT });
    if (!(await api.post("/auth/signup", { data: SAM })).ok()) {
      expect((await api.post("/auth/signin", { data: SAM })).status()).toBe(200);
    }
    return api;
  }
  async function samRenames(id: number, title: string) {
    const sam = await samApi();
    expect((await sam.patch(`/todos/${id}`, { data: { version: 1, title } })).status()).toBe(200);
    await sam.dispose();
  }

  test("Retrying an unsaved todo I didn't change keeps someone else's later rename", async ({ page, request }) => {
    await open(page);
    await loseNextAdd(page);
    await newTitle(page).fill("Buy milk");
    await newTitle(page).press("Enter");
    await expect(unsavedTitle(page)).toHaveValue("Buy milk");
    const [milk] = await allTodos(request);
    await samRenames(milk.id, "Buy oat milk");

    await unsaved(page).getByRole("button", { name: "Retry" }).click();
    await expect(unsaved(page)).toHaveCount(0);
    await expect(titles(page)).toHaveText(["Buy oat milk"]);
    const [saved] = await allTodos(request);
    expect([saved.title, saved.version]).toEqual(["Buy oat milk", 2]);
  });

  test("Someone renamed the unsaved todo I corrected: I see their title and can save mine anyway", async ({ page, request }) => {
    await open(page);
    await loseNextAdd(page);
    await newTitle(page).fill("Buy milk");
    await newTitle(page).press("Enter");
    await expect(unsavedTitle(page)).toHaveValue("Buy milk");
    const [milk] = await allTodos(request);
    await samRenames(milk.id, "Buy oat milk");

    await unsavedTitle(page).fill("Buy whole milk");
    await unsavedTitle(page).press("Enter");
    await expect(unsaved(page).getByRole("alert")).toHaveText(
      /^Someone else changed this todo after it was added\. Their title: “Buy oat milk”\s*Save mine anyway$/,
    );
    await expect(unsavedTitle(page)).toHaveValue("Buy whole milk");
    await expect(titles(page)).toHaveText(["Buy oat milk"]);
    expect((await allTodos(request)).map((t) => t.title)).toEqual(["Buy oat milk"]);
    await expect(unsaved(page).getByRole("button", { name: "Save mine anyway" })).toBeFocused();

    await unsaved(page).getByRole("button", { name: "Save mine anyway" }).click();
    await expect(unsaved(page)).toHaveCount(0);
    await expect(titles(page)).toHaveText(["Buy whole milk"]);
    const [saved] = await allTodos(request);
    expect([saved.title, saved.version]).toEqual(["Buy whole milk", 3]);
  });

  test("Someone deleted the unsaved todo: Retry doesn't recreate it, and I can add it again", async ({ page, request }) => {
    await open(page);
    await loseNextAdd(page);
    await newTitle(page).fill("Buy milk");
    await newTitle(page).press("Enter");
    await expect(unsavedTitle(page)).toHaveValue("Buy milk");
    const [milk] = await allTodos(request);
    const sam = await samApi();
    expect((await sam.delete(`/todos/${milk.id}`)).status()).toBe(200);
    await sam.dispose();

    await unsaved(page).getByRole("button", { name: "Retry" }).click();
    await expect(unsaved(page).getByRole("alert")).toHaveText(
      /^Someone deleted this todo after it was added\. Your text is kept; it won't be added again unless you choose to\.\s*Add it again$/,
    );
    await expect(unsavedTitle(page)).toHaveValue("Buy milk");
    await expect(page.getByText("Saved.", { exact: true })).toHaveCount(0);
    expect(await allTodos(request)).toEqual([]);
    await expect(unsaved(page).getByRole("button", { name: "Add it again" })).toBeFocused();

    await unsaved(page).getByRole("button", { name: "Add it again" }).click();
    await expect(unsaved(page)).toHaveCount(0);
    await expect(titles(page)).toHaveText(["Buy milk"]);
    expect((await allTodos(request)).map((t) => t.title)).toEqual(["Buy milk"]);
  });

  test("A lost correction, then a different title: Retry saves it on top of mine", async ({ page, request }) => {
    await open(page);
    await loseNextAdd(page);
    await newTitle(page).fill("Buy milk");
    await newTitle(page).press("Enter");
    await unsavedTitle(page).fill("Buy oat milk");
    let lostPatch = false;
    await page.route("**/todos/*", async (route) => {
      if (route.request().method() !== "PATCH" || lostPatch) return route.continue();
      lostPatch = true;
      await route.fetch();
      await route.abort("connectionreset");
    });
    await unsavedTitle(page).press("Enter");
    await expect(unsaved(page).getByRole("alert")).toHaveText("Not saved: couldn't reach the server.");
    expect((await allTodos(request)).map((t) => [t.title, t.version])).toEqual([["Buy oat milk", 2]]);

    await unsavedTitle(page).fill("Buy whole milk");
    await unsaved(page).getByRole("button", { name: "Retry" }).click();
    await expect(unsaved(page)).toHaveCount(0);
    await expect(page.getByRole("status")).toHaveText("Saved.");
    await expect(titles(page)).toHaveText(["Buy whole milk"]);
    expect((await allTodos(request)).map((t) => [t.title, t.version])).toEqual([["Buy whole milk", 3]]);
  });

  test("A correction whose reply was lost is recognised as mine on Retry", async ({ page, request }) => {
    await open(page);
    await loseNextAdd(page);
    await newTitle(page).fill("Buy milk");
    await newTitle(page).press("Enter");
    await unsavedTitle(page).fill("Buy oat milk");
    let lostPatch = false;
    await page.route("**/todos/*", async (route) => {
      if (route.request().method() !== "PATCH" || lostPatch) return route.continue();
      lostPatch = true;
      await route.fetch();
      await route.abort("connectionreset");
    });
    await unsavedTitle(page).press("Enter");
    await expect(unsaved(page).getByRole("alert")).toHaveText("Not saved: couldn't reach the server.");
    expect((await allTodos(request)).map((t) => [t.title, t.version])).toEqual([["Buy oat milk", 2]]);

    await unsaved(page).getByRole("button", { name: "Retry" }).click();
    await expect(unsaved(page)).toHaveCount(0);
    await expect(page.getByRole("status")).toHaveText("Saved.");
    await expect(titles(page)).toHaveText(["Buy oat milk"]);
    expect((await allTodos(request)).map((t) => [t.title, t.version])).toEqual([["Buy oat milk", 2]]);
  });
});

test.describe("No duplicates from lost replies: a lost rename", () => {
  // The first rename reaches the server and is saved as "Buy bread"; its
  // reply never arrives. Returns the Idempotency-Key of every rename sent.
  async function loseFirstRename(page: import("@playwright/test").Page, request: import("@playwright/test").APIRequestContext) {
    const milk = await addTodo(request, "Buy milk");
    await open(page);
    const sent: { key: string; body: unknown }[] = [];
    let lost = false;
    await page.route("**/todos/*", async (route) => {
      if (route.request().method() !== "PATCH") return route.continue();
      sent.push({ key: route.request().headers()["idempotency-key"], body: route.request().postDataJSON() });
      if (lost) return route.continue();
      lost = true;
      await route.fetch();
      await route.abort("connectionreset");
    });
    await todoAction(page, "Buy milk", "Rename");
    await renameBox(page).fill("Buy bread");
    await renameBox(page).press("Enter");
    await expect(page.getByRole("alert")).toHaveText(/^Not saved: couldn't reach the server\.\s*Retry$/);
    const [stored] = await allTodos(request);
    expect([stored.id, stored.title, stored.version]).toEqual([milk.id, "Buy bread", 2]);
    return sent;
  }

  test("After a lost rename reply, a new title saved with Enter is the one stored", async ({ page, request }) => {
    const sent = await loseFirstRename(page, request);
    await renameBox(page).fill("Buy rice");
    await renameBox(page).press("Enter");

    await expect(titles(page)).toHaveText(["Buy rice"]);
    await expect(page.getByRole("status")).toHaveText("Saved.");
    await expect(page.getByRole("alert")).toHaveCount(0);
    const [stored] = await allTodos(request);
    expect([stored.title, stored.version]).toEqual(["Buy rice", 3]);
    // The new title went with a new request identity.
    expect(sent.length).toBeGreaterThanOrEqual(2);
    expect(sent.slice(1).every((s) => s.key !== sent[0].key)).toBe(true);
    expect(sent.at(-1)!.body).toEqual({ version: 2, title: "Buy rice" });
    await page.reload();
    await expect(titles(page)).toHaveText(["Buy rice"]);
  });

  test("After a lost rename reply, a new title saved with Retry is the one stored", async ({ page, request }) => {
    const sent = await loseFirstRename(page, request);
    await renameBox(page).fill("Buy rice");
    await page.getByRole("button", { name: "Retry" }).click();

    await expect(titles(page)).toHaveText(["Buy rice"]);
    await expect(page.getByRole("status")).toHaveText("Saved.");
    const [stored] = await allTodos(request);
    expect([stored.title, stored.version]).toEqual(["Buy rice", 3]);
    expect(sent.slice(1).every((s) => s.key !== sent[0].key)).toBe(true);
  });

  test("After a lost rename reply, saving the same title again changes it once", async ({ page, request }) => {
    const sent = await loseFirstRename(page, request);
    await renameBox(page).press("Enter");

    await expect(titles(page)).toHaveText(["Buy bread"]);
    await expect(page.getByRole("status")).toHaveText("Saved.");
    const [stored] = await allTodos(request);
    expect([stored.title, stored.version]).toEqual(["Buy bread", 2]);
    expect(sent.map((s) => s.key)).toEqual([sent[0].key, sent[0].key]);
  });
});
