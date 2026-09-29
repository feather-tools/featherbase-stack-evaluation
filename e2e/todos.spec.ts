import { APIRequestContext, expect, Page, test } from "@playwright/test";
import { withE2eDatabase } from "./db";
import { baseUrl, startServer, stopServer } from "./server";
import { OWNER, OWNER_STATE } from "./users";

// Each test starts from an empty shared list.
test.beforeEach(async ({ request }) => {
  const { todos } = await (await request.get("/todos")).json();
  for (const t of todos) await request.delete(`/todos/${t.id}`);
});

// Adds todos oldest first, so the list shows them in reverse.
async function seed(request: APIRequestContext, titles: string[], done: string[] = []) {
  for (const title of titles) {
    const t = await (await request.post("/todos", { data: { title } })).json();
    if (done.includes(title)) await request.patch(`/todos/${t.id}`, { data: { version: 1, done: true } });
  }
}

const items = (page: Page) => page.getByRole("list", { name: "Todos" }).getByRole("listitem");
const item = (page: Page, title: string) => items(page).filter({ hasText: title });
// Each item's title, without the "Created by" / "Last changed by" lines.
const titles = (page: Page) => items(page).locator('[data-part="title"]');
const filterButton = (page: Page, name: "All" | "Open" | "Done") =>
  page.getByRole("group", { name: "Filter" }).getByRole("button", { name: new RegExp(`^${name}\\b`) });

const message = (page: Page, text: string) => page.getByText(text, { exact: true });

// Holds back matching requests until release() is called, and counts them.
async function holdRequests(page: Page, method: string, url: string) {
  let release!: () => void;
  const held = new Promise<void>((r) => (release = r));
  const seen: string[] = [];
  await page.route(url, async (route) => {
    if (route.request().method() === method) {
      seen.push(route.request().postData() ?? "");
      await held;
    }
    await route.continue();
  });
  return { release, seen };
}

async function open(page: Page) {
  await page.goto("/");
  await expect(page.getByRole("textbox", { name: "New todo title" })).toBeVisible();
  await expect(message(page, "Loading todos…")).toHaveCount(0);
}

test.describe("Add a todo", () => {
  test("Add", async ({ page, request }) => {
    await seed(request, ["Walk dog"]);
    await open(page);
    await page.getByRole("textbox", { name: "New todo title" }).fill("Buy milk");
    await page.getByRole("button", { name: "Add" }).click();
    await expect(titles(page)).toHaveText(["Buy milk", "Walk dog"]);

    await page.getByRole("textbox", { name: "New todo title" }).fill("  Buy eggs  ");
    await page.getByRole("textbox", { name: "New todo title" }).press("Enter");
    await expect(titles(page).first()).toHaveText("Buy eggs");
    await expect(page.getByRole("textbox", { name: "New todo title" })).toHaveValue("");
  });

  test("One add, one todo", async ({ page, request }) => {
    const newTitle = page.getByRole("textbox", { name: "New todo title" });
    const savedTitles = async () =>
      ((await (await request.get("/todos")).json()).todos as { title: string }[]).map((t) => t.title);

    // Enter twice quickly, while the first add is still on its way.
    await open(page);
    let posts = await holdRequests(page, "POST", "**/todos");
    await newTitle.fill("Buy milk");
    await newTitle.press("Enter");
    await newTitle.press("Enter");
    posts.release();
    await expect(titles(page)).toHaveText(["Buy milk"]);
    expect(posts.seen.map((b) => JSON.parse(b))).toEqual([{ title: "Buy milk", priority: "normal", projectId: null }]);
    expect(await savedTitles()).toEqual(["Buy milk"]);

    // Add chosen twice quickly.
    for (const t of (await (await request.get("/todos")).json()).todos) await request.delete(`/todos/${t.id}`);
    await page.unrouteAll();
    await open(page);
    posts = await holdRequests(page, "POST", "**/todos");
    await newTitle.fill("Buy milk");
    await page.getByRole("button", { name: "Add" }).dblclick();
    posts.release();
    await expect(titles(page)).toHaveText(["Buy milk"]);
    expect(posts.seen.map((b) => JSON.parse(b))).toEqual([{ title: "Buy milk", priority: "normal", projectId: null }]);
    expect(await savedTitles()).toEqual(["Buy milk"]);
  });

  test("The list is shared: changes made elsewhere appear when I reload", async ({ page, browser }) => {
    await open(page);
    const elsewhere = await (await browser.newContext({ storageState: OWNER_STATE })).newPage();
    await open(elsewhere);
    const newTitle = elsewhere.getByRole("textbox", { name: "New todo title" });
    await newTitle.fill("Buy milk");
    await newTitle.press("Enter");
    await expect(item(elsewhere, "Buy milk")).toHaveCount(1);
    await newTitle.fill("Walk dog");
    await newTitle.press("Enter");
    await item(elsewhere, "Walk dog").getByRole("checkbox", { name: "Done" }).click();
    await item(elsewhere, "Buy milk").getByRole("button", { name: "Delete" }).click();
    await expect(item(elsewhere, "Buy milk")).toHaveCount(0);

    await expect(message(page, "No todos yet.")).toBeVisible();
    await page.reload();
    await expect(titles(page)).toHaveText(["Walk dog"]);
    await expect(item(page, "Walk dog").getByRole("checkbox", { name: "Done" })).toBeChecked();
    await elsewhere.context().close();
  });

  test("Blank title", async ({ page, request }) => {
    await seed(request, ["Buy milk"]);
    await open(page);
    const newTitle = page.getByRole("textbox", { name: "New todo title" });
    await newTitle.fill("   ");
    await newTitle.press("Enter");

    await item(page, "Buy milk").getByRole("button", { name: "Rename" }).click();
    const title = page.getByRole("textbox", { name: "Todo title", exact: true });
    await title.fill("   ");
    await title.press("Enter");
    await expect(page.getByRole("button", { name: "Save" })).toBeDisabled();

    await page.reload();
    await expect(items(page)).toHaveCount(1);
    await expect(titles(page)).toHaveText(["Buy milk"]);
  });

  test("Add is unavailable while blank", async ({ page }) => {
    await open(page);
    const add = page.getByRole("button", { name: "Add" });
    const newTitle = page.getByRole("textbox", { name: "New todo title" });
    await expect(add).toBeDisabled();
    await newTitle.fill("   ");
    await expect(add).toBeDisabled();
    await newTitle.fill("Buy milk");
    await expect(add).toBeEnabled();
  });

  test("Order stays put", async ({ page, request }) => {
    await seed(request, ["Walk dog", "Buy milk", "Pay rent"]);
    await open(page);
    await item(page, "Walk dog").getByRole("button", { name: "Rename" }).click();
    await page.getByRole("textbox", { name: "Todo title", exact: true }).fill("Walk cat");
    await page.getByRole("button", { name: "Save" }).click();
    await item(page, "Walk cat").getByRole("checkbox", { name: "Done" }).click();

    const expected = ["Pay rent", "Buy milk", "Walk cat"];
    await expect(titles(page)).toHaveText(expected);
    await page.reload();
    await expect(titles(page)).toHaveText(expected);
  });
});

test.describe("Rename a todo", () => {
  test("Rename with the button", async ({ page, request }) => {
    await seed(request, ["Buy milk"]);
    await open(page);
    await item(page, "Buy milk").getByRole("button", { name: "Rename" }).click();
    await page.getByRole("textbox", { name: "Todo title", exact: true }).fill("Buy bread");
    await page.getByRole("button", { name: "Save" }).click();
    await expect(titles(page)).toHaveText(["Buy bread"]);
    await page.reload();
    await expect(titles(page)).toHaveText(["Buy bread"]);
  });

  test("Cancel a rename", async ({ page, request }) => {
    await seed(request, ["Buy milk"]);
    await open(page);

    await item(page, "Buy milk").getByRole("button", { name: "Rename" }).click();
    await page.getByRole("textbox", { name: "Todo title", exact: true }).fill("Buy bread");
    await page.getByRole("button", { name: "Cancel" }).click();
    await expect(titles(page)).toHaveText(["Buy milk"]);

    await item(page, "Buy milk").getByRole("button", { name: "Rename" }).click();
    await page.getByRole("textbox", { name: "Todo title", exact: true }).fill("Buy bread");
    await page.getByRole("textbox", { name: "Todo title", exact: true }).press("Escape");
    await expect(titles(page)).toHaveText(["Buy milk"]);

    await page.reload();
    await expect(titles(page)).toHaveText(["Buy milk"]);
  });

  test("Rename by double-clicking", async ({ page, request }) => {
    await seed(request, ["Buy milk"]);
    await open(page);
    await page.getByText("Buy milk").dblclick();
    const title = page.getByRole("textbox", { name: "Todo title", exact: true });
    await title.fill("Buy bread");
    await title.press("Enter");
    await expect(titles(page)).toHaveText(["Buy bread"]);
    await page.reload();
    await expect(titles(page)).toHaveText(["Buy bread"]);
  });
});

test.describe("Delete a todo", () => {
  test("Delete", async ({ page, request }) => {
    await seed(request, ["Buy milk", "Buy bread"]);
    await open(page);
    await item(page, "Buy bread").getByRole("button", { name: "Delete" }).click();
    await expect(titles(page)).toHaveText(["Buy milk"]);
    await page.reload();
    await expect(titles(page)).toHaveText(["Buy milk"]);
  });
});

test.describe("Mark a todo done", () => {
  test("Toggle done", async ({ page, request }) => {
    await seed(request, ["Buy milk"]);
    await open(page);
    const done = item(page, "Buy milk").getByRole("checkbox", { name: "Done" });
    await done.click();
    await expect(done).toBeChecked();
    await page.reload();
    await expect(done).toBeChecked();
    await done.click();
    await expect(done).not.toBeChecked();
    await page.reload();
    await expect(done).not.toBeChecked();
  });
});

test.describe("Filter the list", () => {
  test("Filter", async ({ page, request }) => {
    await seed(request, ["Walk dog", "Buy milk", "Pay rent"], ["Buy milk"]);
    await open(page);
    await filterButton(page, "Done").click();
    await expect(titles(page)).toHaveText(["Buy milk"]);
    await filterButton(page, "Open").click();
    await expect(titles(page)).toHaveText(["Pay rent", "Walk dog"]);
    await filterButton(page, "All").click();
    await expect(titles(page)).toHaveText(["Pay rent", "Buy milk", "Walk dog"]);
  });

  test("Counts follow my changes", async ({ page, request }) => {
    await seed(request, ["One", "Two", "Three", "Four", "Five"], ["Two", "Four"]);
    await open(page);
    await expect(filterButton(page, "All")).toHaveText("All 5");
    await expect(filterButton(page, "Open")).toHaveText("Open 3");
    await expect(filterButton(page, "Done")).toHaveText("Done 2");

    await filterButton(page, "Done").click();
    await item(page, "Four").getByRole("checkbox", { name: "Done" }).click();
    await expect(titles(page)).toHaveText(["Two"]);
    await expect(filterButton(page, "Done")).toHaveText("Done 1");
    await expect(filterButton(page, "Open")).toHaveText("Open 4");
  });
});

// Pins the filter view updating at once, both ways (change 01 follow-up).
test.describe("Filter the list: a changed todo leaves the view straight away", () => {
  test("In the Open view, marking a todo done removes it straight away", async ({ page, request }) => {
    await seed(request, ["Walk dog", "Buy milk"]);
    await open(page);
    await filterButton(page, "Open").click();
    await item(page, "Buy milk").getByRole("checkbox", { name: "Done" }).click();
    await expect(titles(page)).toHaveText(["Walk dog"]);
    await expect(filterButton(page, "Open")).toHaveText("Open 1");
    await expect(filterButton(page, "Done")).toHaveText("Done 1");
  });

  test("In the Done view, marking a todo not done removes it straight away", async ({ page, request }) => {
    await seed(request, ["Walk dog", "Buy milk"], ["Walk dog", "Buy milk"]);
    await open(page);
    await filterButton(page, "Done").click();
    await item(page, "Buy milk").getByRole("checkbox", { name: "Done" }).click();
    await expect(titles(page)).toHaveText(["Walk dog"]);
    await expect(filterButton(page, "Done")).toHaveText("Done 1");
    await expect(filterButton(page, "Open")).toHaveText("Open 1");
  });
});

test.describe("Show an empty list clearly", () => {
  test("No todos yet", async ({ page }) => {
    await open(page);
    await expect(message(page, "No todos yet.")).toBeVisible();
  });

  test("Loading or failed, not empty", async ({ page }) => {
    let release!: () => void;
    const held = new Promise<void>((r) => (release = r));
    await page.route("**/todos", async (route) => {
      await held;
      await route.continue();
    });
    await page.goto("/");
    await expect(message(page, "Loading todos…")).toBeVisible();
    await expect(message(page, "No todos yet.")).toHaveCount(0);
    release();
    await expect(message(page, "No todos yet.")).toBeVisible();

    await page.unroute("**/todos");
    await page.route("**/todos", (route) => route.abort());
    await page.reload();
    await expect(message(page, "Couldn't load todos.")).toBeVisible();
    await expect(message(page, "No todos yet.")).toHaveCount(0);
  });

  // The requirement's "in the current filter", for Open.
  test("Nothing open: every todo is done, choose Open", async ({ page, request }) => {
    await seed(request, ["Buy milk"], ["Buy milk"]);
    await open(page);
    await filterButton(page, "Open").click();
    await expect(message(page, "No open todos.")).toBeVisible();
  });

  test("Nothing done yet", async ({ page, request }) => {
    await seed(request, ["Buy milk"]);
    await open(page);
    await filterButton(page, "Done").click();
    await expect(message(page, "No done todos.")).toBeVisible();
  });
});

test.describe("Keep my todos", () => {
  test("Come back later", async ({ page, request }) => {
    await seed(request, ["Walk dog", "Buy milk", "Pay rent"]);
    await open(page);
    const newTitle = page.getByRole("textbox", { name: "New todo title" });
    await newTitle.fill("Call mum");
    await newTitle.press("Enter");
    await item(page, "Buy milk").getByRole("button", { name: "Rename" }).click();
    await page.getByRole("textbox", { name: "Todo title", exact: true }).fill("Buy bread");
    await page.getByRole("button", { name: "Save" }).click();
    await item(page, "Pay rent").getByRole("button", { name: "Delete" }).click();
    await item(page, "Walk dog").getByRole("checkbox", { name: "Done" }).click();

    const expectAsLeft = async () => {
      await expect(titles(page)).toHaveText(["Call mum", "Buy bread", "Walk dog"]);
      await expect(item(page, "Walk dog").getByRole("checkbox", { name: "Done" })).toBeChecked();
      await expect(item(page, "Buy bread").getByRole("checkbox", { name: "Done" })).not.toBeChecked();
    };
    await expect(item(page, "Pay rent")).toHaveCount(0);

    await page.reload();
    await expectAsLeft();

    test.setTimeout(240_000);
    await stopServer();
    await startServer();
    await page.reload();
    await expectAsLeft();
  });
});

test.describe("Errors don't reveal internals", () => {
  const internals = /db error|UTF8|0x00|invalid byte|INSERT|SELECT|todos \(|\.ts:\d+|at \w+ \(/i;

  test("A title the database can't store", async ({ page, request }) => {
    await seed(request, ["Buy milk"]);
    await open(page);
    await page.getByRole("textbox", { name: "New todo title" }).fill("Buy\u0000eggs");
    await page.getByRole("button", { name: "Add" }).click();
    await expect(page.getByRole("alert")).toHaveText("This title can't be saved.");
    await expect(page.locator("body")).not.toContainText(internals);

    await item(page, "Buy milk").getByRole("button", { name: "Rename" }).click();
    await page.getByRole("textbox", { name: "Todo title", exact: true }).fill("Buy\u0000bread");
    await page.getByRole("button", { name: "Save" }).click();
    await expect(page.getByRole("alert")).toHaveText("This title can't be saved.");
    await expect(page.locator("body")).not.toContainText(internals);

    await page.reload();
    await expect(titles(page)).toHaveText(["Buy milk"]);

    const { todos } = await (await request.get("/todos")).json();
    for (const raw of [
      await request.post("/todos", { data: { title: "Buy\u0000eggs" } }),
      await request.patch(`/todos/${todos[0].id}`, { data: { version: 1, title: "Buy\u0000bread" } }),
    ]) {
      expect(raw.status()).toBe(400);
      expect(await raw.text()).not.toMatch(internals);
    }
  });

  // Fails if the service middleware that hides internal errors is removed:
  // Encore would then send the database's own error text in
  // `internal_message`. Only an HTTP response shows that field, so the
  // database is broken for real (the todos table renamed) and put back after.
  test("A database failure shows nothing about the database", async ({ request }) => {
    let res;
    await withE2eDatabase(async (db) => {
      await db.query("ALTER TABLE todos RENAME TO todos_hidden");
      try {
        res = await request.get("/todos");
      } finally {
        await db.query("ALTER TABLE todos_hidden RENAME TO todos");
      }
    });
    expect(res!.status()).toBe(500);
    expect(await res!.json()).toEqual({
      code: "internal",
      message: "an internal error occurred",
      details: null,
      internal_message: "the request could not be completed",
    });
  });
});

test.describe("Everything is available as a JSON API", () => {
  // The README's API usage, with a plain HTTP client (no JSON content type,
  // like the README's curl lines): sign in, then send the session cookie back.
  test("Use the list without the browser", async () => {
    const signIn = await fetch(`${baseUrl()}/auth/signin`, {
      method: "POST",
      body: JSON.stringify(OWNER),
    });
    expect(signIn.status).toBe(200);
    const cookie = signIn.headers.getSetCookie()[0].split(";")[0];
    expect(cookie).toMatch(/^session=[\w-]{43}$/);

    const call = async (method: string, path: string, body?: object) => {
      const res = await fetch(`${baseUrl()}${path}`, {
        method,
        headers: { cookie },
        body: body && JSON.stringify(body),
      });
      expect(res.status).toBe(200);
      const text = await res.text();
      return text ? JSON.parse(text) : undefined;
    };

    const by = { priority: "normal", projectId: null, createdBy: OWNER.email, updatedBy: OWNER.email };
    const milk = await call("POST", "/todos", { title: "Buy milk" });
    expect(milk).toEqual({ id: milk.id, title: "Buy milk", done: false, version: 1, ...by });
    const dog = await call("POST", "/todos", { title: "Walk dog" });
    expect(await call("GET", "/todos")).toEqual({ todos: [dog, milk] });

    expect(await call("PATCH", `/todos/${milk.id}`, { version: 1, title: "Buy bread" })).toEqual({
      id: milk.id,
      title: "Buy bread",
      done: false,
      version: 2,
      ...by,
    });
    expect(await call("PATCH", `/todos/${milk.id}`, { version: 2, done: true })).toEqual({
      id: milk.id,
      title: "Buy bread",
      done: true,
      version: 3,
      ...by,
    });
    expect(await call("DELETE", `/todos/${dog.id}`)).toBeUndefined();
    expect(await call("GET", "/todos")).toEqual({
      todos: [{ id: milk.id, title: "Buy bread", done: true, version: 3, ...by }],
    });
  });
});

// Not asked for by change 01; listed in design.md under "Built beyond the spec".
test.describe("Built beyond the spec", () => {
  test("A request that can't name a todo is refused (change 03)", async ({ request }) => {
    for (const id of ["1.5", "99999999999999999999", "0", "-1"]) {
      const res = await request.delete(`/todos/${id}`);
      expect(res.status()).toBe(404);
      expect(await res.json()).toEqual({
        code: "not_found",
        message: "todo not found",
        details: null,
        internal_message: null,
      });
    }
    expect((await request.delete("/todos/abc")).status()).toBe(400);
    const malformed = await request.post("/todos", {
      headers: { "content-type": "application/json" },
      data: '{"title":',
    });
    expect(malformed.status()).toBe(400);
    expect((await request.post("/nowhere", { data: {} })).status()).toBe(404);
  });

  test("A todo someone else deleted is not found (change 04)", async ({ request }) => {
    const t = await (await request.post("/todos", { data: { title: "Buy milk" } })).json();
    await request.delete(`/todos/${t.id}`);
    for (const res of [
      await request.patch(`/todos/${t.id}`, { data: { version: 1, done: true } }),
      await request.delete(`/todos/${t.id}`),
    ]) {
      expect(res.status()).toBe(404);
    }
  });

  test("A version that isn't a whole number from 1 to 2147483647 is refused (change 04)", async ({ request }) => {
    const t = await (await request.post("/todos", { data: { title: "Buy milk" } })).json();
    // Raw JSON, so numbers like 1e30 reach the server as written.
    for (const version of ["1.5", "1e30", "2147483648", "9007199254740993", "0", "-1"]) {
      const res = await request.patch(`/todos/${t.id}`, {
        headers: { "content-type": "application/json" },
        data: `{"version":${version},"title":"Buy bread"}`,
      });
      expect([version, res.status(), (await res.json()).code]).toEqual([version, 400, "invalid_argument"]);
    }
    // The largest version is accepted as a version (it is just not this todo's).
    const largest = await request.patch(`/todos/${t.id}`, { data: { version: 2147483647, title: "Buy bread" } });
    expect([largest.status(), (await largest.json()).code]).toEqual([409, "aborted"]);
    const { todos } = await (await request.get("/todos")).json();
    expect(todos.map((x: { title: string; version: number }) => [x.title, x.version])).toEqual([["Buy milk", 1]]);
  });

  test("Every numeric input outside its range is a 4xx, never a 500 (change 04)", async ({ request }) => {
    const t = await (await request.post("/todos", { data: { title: "Buy milk" } })).json();
    const json = { "content-type": "application/json" };
    for (const n of ["1.5", "1e30", "2147483648", "9223372036854775808", "0", "-1"]) {
      const answers = [
        await request.post("/todos", { headers: json, data: `{"title":"Walk dog","projectId":${n}}` }),
        await request.patch(`/todos/${t.id}`, { headers: json, data: `{"version":1,"projectId":${n}}` }),
      ];
      for (const res of answers) {
        expect([n, res.status(), (await res.json()).code]).toEqual([n, 400, "failed_precondition"]);
      }
      for (const res of [
        await request.patch(`/todos/${n}`, { data: { version: 1, done: true } }),
        await request.delete(`/todos/${n}`),
        await request.patch(`/projects/${n}`, { data: { title: "Home" } }),
        await request.delete(`/projects/${n}`),
      ]) {
        expect([n, res.status(), (await res.json()).code]).toEqual([n, 404, "not_found"]);
      }
    }
    const { todos } = await (await request.get("/todos")).json();
    expect(todos.map((x: { title: string; version: number }) => [x.title, x.version])).toEqual([["Buy milk", 1]]);
  });

  test("Typing the next title while an add is saving keeps it (polish)", async ({ page }) => {
    await open(page);
    const posts = await holdRequests(page, "POST", "**/todos");
    const newTitle = page.getByRole("textbox", { name: "New todo title" });
    await newTitle.fill("Buy milk");
    await newTitle.press("Enter");
    await newTitle.fill("Walk dog");
    posts.release();
    await expect(titles(page)).toHaveText(["Buy milk"]);
    await expect(newTitle).toHaveValue("Walk dog");
  });

  test("Saving a rename twice quickly saves once (polish)", async ({ page, request }) => {
    await seed(request, ["Buy milk"]);
    await open(page);
    const patches = await holdRequests(page, "PATCH", "**/todos/*");
    await item(page, "Buy milk").getByRole("button", { name: "Rename" }).click();
    const title = page.getByRole("textbox", { name: "Todo title", exact: true });
    await title.fill("Buy bread");
    await title.press("Enter");
    await title.press("Enter");
    patches.release();
    await expect(titles(page)).toHaveText(["Buy bread"]);
    expect(patches.seen.map((b) => JSON.parse(b))).toEqual([{ version: 1, title: "Buy bread" }]);
  });
});
