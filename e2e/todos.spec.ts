import { APIRequestContext, expect, Page, test } from "@playwright/test";
import { startServer, stopServer } from "./server";

// Each test starts from an empty shared list.
test.beforeEach(async ({ request }) => {
  const { todos } = await (await request.get("/todos")).json();
  for (const t of todos) await request.delete(`/todos/${t.id}`);
});

// Adds todos oldest first, so the list shows them in reverse.
async function seed(request: APIRequestContext, titles: string[], done: string[] = []) {
  for (const title of titles) {
    const t = await (await request.post("/todos", { data: { title } })).json();
    if (done.includes(title)) await request.patch(`/todos/${t.id}`, { data: { done: true } });
  }
}

const items = (page: Page) => page.getByRole("list", { name: "Todos" }).getByRole("listitem");
const item = (page: Page, title: string) => items(page).filter({ hasText: title });
const filterButton = (page: Page, name: "All" | "Open" | "Done") =>
  page.getByRole("button", { name: new RegExp(`^${name}\\b`) });

async function open(page: Page) {
  await page.goto("/");
  await expect(page.getByText("Loading todos…")).toHaveCount(0);
}

test.describe("Add a todo", () => {
  test("Add", async ({ page, request }) => {
    await seed(request, ["Walk dog"]);
    await open(page);
    await page.getByRole("textbox", { name: "New todo title" }).fill("Buy milk");
    await page.getByRole("button", { name: "Add" }).click();
    await expect(items(page)).toHaveText(["Buy milk", "Walk dog"].map((t) => new RegExp(t)));

    await page.getByRole("textbox", { name: "New todo title" }).fill("  Buy eggs  ");
    await page.getByRole("textbox", { name: "New todo title" }).press("Enter");
    await expect(items(page).first().locator("span")).toHaveText("Buy eggs");
    await expect(page.getByRole("textbox", { name: "New todo title" })).toHaveValue("");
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
    await expect(items(page).locator("span")).toHaveText(["Buy milk"]);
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
    await expect(items(page).locator("span")).toHaveText(expected);
    await page.reload();
    await expect(items(page).locator("span")).toHaveText(expected);
  });
});

test.describe("Rename a todo", () => {
  test("Rename with the button", async ({ page, request }) => {
    await seed(request, ["Buy milk"]);
    await open(page);
    await item(page, "Buy milk").getByRole("button", { name: "Rename" }).click();
    await page.getByRole("textbox", { name: "Todo title", exact: true }).fill("Buy bread");
    await page.getByRole("button", { name: "Save" }).click();
    await expect(items(page).locator("span")).toHaveText(["Buy bread"]);
    await page.reload();
    await expect(items(page).locator("span")).toHaveText(["Buy bread"]);
  });

  test("Cancel a rename", async ({ page, request }) => {
    await seed(request, ["Buy milk"]);
    await open(page);

    await item(page, "Buy milk").getByRole("button", { name: "Rename" }).click();
    await page.getByRole("textbox", { name: "Todo title", exact: true }).fill("Buy bread");
    await page.getByRole("button", { name: "Cancel" }).click();
    await expect(items(page).locator("span")).toHaveText(["Buy milk"]);

    await item(page, "Buy milk").getByRole("button", { name: "Rename" }).click();
    await page.getByRole("textbox", { name: "Todo title", exact: true }).fill("Buy bread");
    await page.getByRole("textbox", { name: "Todo title", exact: true }).press("Escape");
    await expect(items(page).locator("span")).toHaveText(["Buy milk"]);

    await page.reload();
    await expect(items(page).locator("span")).toHaveText(["Buy milk"]);
  });

  test("Rename by double-clicking", async ({ page, request }) => {
    await seed(request, ["Buy milk"]);
    await open(page);
    await page.getByText("Buy milk").dblclick();
    const title = page.getByRole("textbox", { name: "Todo title", exact: true });
    await title.fill("Buy bread");
    await title.press("Enter");
    await expect(items(page).locator("span")).toHaveText(["Buy bread"]);
    await page.reload();
    await expect(items(page).locator("span")).toHaveText(["Buy bread"]);
  });
});

test.describe("Delete a todo", () => {
  test("Delete", async ({ page, request }) => {
    await seed(request, ["Buy milk", "Buy bread"]);
    await open(page);
    await item(page, "Buy bread").getByRole("button", { name: "Delete" }).click();
    await expect(items(page).locator("span")).toHaveText(["Buy milk"]);
    await page.reload();
    await expect(items(page).locator("span")).toHaveText(["Buy milk"]);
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
    await expect(items(page).locator("span")).toHaveText(["Buy milk"]);
    await filterButton(page, "Open").click();
    await expect(items(page).locator("span")).toHaveText(["Pay rent", "Walk dog"]);
    await filterButton(page, "All").click();
    await expect(items(page)).toHaveCount(3);
  });

  test("Counts follow my changes", async ({ page, request }) => {
    await seed(request, ["One", "Two", "Three", "Four", "Five"], ["Two", "Four"]);
    await open(page);
    await expect(filterButton(page, "All")).toHaveText("All 5");
    await expect(filterButton(page, "Open")).toHaveText("Open 3");
    await expect(filterButton(page, "Done")).toHaveText("Done 2");

    await filterButton(page, "Done").click();
    await item(page, "Four").getByRole("checkbox", { name: "Done" }).click();
    await expect(items(page).locator("span")).toHaveText(["Two"]);
    await expect(filterButton(page, "Done")).toHaveText("Done 1");
    await expect(filterButton(page, "Open")).toHaveText("Open 4");
  });
});

test.describe("Show an empty list clearly", () => {
  test("No todos yet", async ({ page }) => {
    await open(page);
    await expect(page.getByText("No todos yet.")).toBeVisible();
  });

  test("Loading or failed, not empty", async ({ page }) => {
    let release!: () => void;
    const held = new Promise<void>((r) => (release = r));
    await page.route("**/todos", async (route) => {
      await held;
      await route.continue();
    });
    await page.goto("/");
    await expect(page.getByText("Loading todos…")).toBeVisible();
    await expect(page.getByText("No todos yet.")).toHaveCount(0);
    release();
    await expect(page.getByText("No todos yet.")).toBeVisible();

    await page.unroute("**/todos");
    await page.route("**/todos", (route) => route.abort());
    await page.reload();
    await expect(page.getByText("Couldn't load todos.")).toBeVisible();
    await expect(page.getByText("No todos yet.")).toHaveCount(0);
  });

  test("Nothing done yet", async ({ page, request }) => {
    await seed(request, ["Buy milk"]);
    await open(page);
    await filterButton(page, "Done").click();
    await expect(page.getByText("No done todos.")).toBeVisible();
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
      await expect(items(page).locator("span")).toHaveText(["Call mum", "Buy bread", "Walk dog"]);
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
    await open(page);
    await page.getByRole("textbox", { name: "New todo title" }).fill("Buy\u0000milk");
    await page.getByRole("button", { name: "Add" }).click();
    await expect(page.getByRole("alert")).toHaveText("This title can't be saved.");
    await expect(page.locator("body")).not.toContainText(internals);
    await expect(page.getByText("No todos yet.")).toBeVisible();

    const raw = await request.post("/todos", { data: { title: "Buy\u0000milk" } });
    expect(raw.ok()).toBe(false);
    expect(await raw.text()).not.toMatch(internals);
  });
});
