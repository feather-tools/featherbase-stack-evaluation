import { APIRequestContext, Browser, expect, Page, request as playwrightRequest, test } from "@playwright/test";
import { withE2eDatabase } from "./db";
import { baseUrl } from "./server";
import { signOut, todoAction } from "./helpers";
import { OWNER, OWNER_STATE, SAM, SIGNED_OUT } from "./users";

// These tests start signed out unless they say otherwise.
test.use({ storageState: SIGNED_OUT });

const email = (page: Page) => page.getByRole("textbox", { name: "Email" });
const password = (page: Page) => page.getByLabel("Password");
const newTitle = (page: Page) => page.getByRole("textbox", { name: "New todo title" });
const items = (page: Page) => page.getByRole("list", { name: "Todos" }).getByRole("listitem");
const item = (page: Page, title: string) => items(page).filter({ hasText: title });

let unique = 0;
const newEmail = () => `new${Date.now()}-${++unique}@example.com`;

async function fillCredentials(page: Page, who: { email: string; password: string }) {
  await email(page).fill(who.email);
  await password(page).fill(who.password);
}

async function expectSignInForm(page: Page) {
  await expect(page.getByRole("button", { name: "Sign in" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Create account" })).toBeVisible();
  await expect(email(page)).toBeVisible();
  await expect(page.getByRole("list", { name: "Todos" })).toHaveCount(0);
  await expect(newTitle(page)).toHaveCount(0);
}

// The list is showing, and the account menu says who is signed in.
async function expectList(page: Page, who: string) {
  await expect(newTitle(page)).toBeVisible();
  const account = page.getByRole("button", { name: "Account" });
  await account.click();
  await expect(page.getByRole("menu").getByText(who, { exact: true })).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("menu")).toHaveCount(0);
}

async function clearTodos(request: APIRequestContext) {
  const { todos } = await (await request.get("/todos")).json();
  for (const t of todos) await request.delete(`/todos/${t.id}`);
}

// Signs up Sam once; later calls just sign in.
async function samContext(browser: Browser) {
  const api = await playwrightRequest.newContext({ baseURL: baseUrl() });
  const up = await api.post("/auth/signup", { data: SAM });
  if (!up.ok()) expect((await api.post("/auth/signin", { data: SAM })).status()).toBe(200);
  const context = await browser.newContext({ storageState: await api.storageState() });
  await api.dispose();
  return context;
}

test.describe("Sign up", () => {
  test("Create an account", async ({ page }) => {
    const who = { email: newEmail(), password: "new-password" };
    await page.goto("/");
    await fillCredentials(page, who);
    await page.getByRole("button", { name: "Create account" }).click();
    await expectList(page, who.email);
    await page.reload();
    await expectList(page, who.email);
  });

  test("After creating an account, focus is on the new todo title", async ({ page }) => {
    const who = { email: newEmail(), password: "new-password" };
    await page.goto("/");
    await fillCredentials(page, who);
    await page.getByRole("button", { name: "Create account" }).focus();
    await page.keyboard.press("Enter");
    await expect(newTitle(page)).toBeFocused();
    await page.waitForTimeout(300);
    await expect(newTitle(page)).toBeFocused();
    await expectList(page, who.email);
  });

  test("Email already used", async ({ page }) => {
    await page.goto("/");
    await fillCredentials(page, { email: OWNER.email, password: "someone-else" });
    await page.getByRole("button", { name: "Create account" }).click();
    await expect(page.getByRole("alert")).toHaveText("That email is already taken.");
    await expectSignInForm(page);
    const count = await withE2eDatabase(async (db) =>
      (await db.query("SELECT count(*)::int AS n FROM users WHERE email = $1", [OWNER.email])).rows[0].n,
    );
    expect(count).toBe(1);
  });
});

test.describe("Sign in and out", () => {
  test("Sign in", async ({ page }) => {
    await page.goto("/");
    await fillCredentials(page, OWNER);
    await password(page).press("Enter");
    await expectList(page, OWNER.email);
  });

  test("Wrong password", async ({ page }) => {
    await page.goto("/");
    await fillCredentials(page, { email: OWNER.email, password: "wrong-password" });
    await page.getByRole("button", { name: "Sign in" }).click();
    await expect(page.getByRole("alert")).toHaveText("Wrong email or password.");
    await expectSignInForm(page);
    await page.reload();
    await expectSignInForm(page);
  });

  test("Sign out", async ({ page }) => {
    await page.goto("/");
    await fillCredentials(page, OWNER);
    await page.getByRole("button", { name: "Sign in" }).click();
    await expectList(page, OWNER.email);
    await signOut(page);
    await expectSignInForm(page);
    await page.reload();
    await expectSignInForm(page);
  });
});

test.describe("Signed-in use only", () => {
  test("Not signed in", async ({ page }) => {
    const todoAnswers: number[] = [];
    page.on("response", (res) => {
      if (new URL(res.url()).pathname === "/todos") todoAnswers.push(res.status());
    });
    await page.goto("/");
    await expectSignInForm(page);
    expect(todoAnswers.filter((s) => s === 200)).toEqual([]);
  });
});

test.describe("The API needs sign-in too", () => {
  test("API without signing in", async ({ request }) => {
    const res = await request.get("/todos");
    expect(res.status()).toBe(401);
    expect(await res.json()).toEqual({
      code: "unauthenticated",
      message: "the request does not have valid authentication credentials for the operation",
      details: null,
      internal_message: null,
    });
    for (const change of [
      await request.post("/todos", { data: { title: "Buy milk" } }),
      await request.patch("/todos/1", { data: { version: 1, done: true } }),
      await request.delete("/todos/1"),
    ]) {
      expect(change.status()).toBe(401);
    }
  });
});

test.describe("Passwords are never exposed", () => {
  test("Look for my password", async ({ page }) => {
    const who = { email: newEmail(), password: "my-secret-password" };
    const bodies: string[] = [];
    page.on("response", async (res) => {
      bodies.push(JSON.stringify(res.headers()));
      bodies.push(await res.text().catch(() => ""));
    });
    await page.goto("/");
    await fillCredentials(page, who);
    await page.getByRole("button", { name: "Create account" }).click();
    await expectList(page, who.email);
    await newTitle(page).fill("Buy milk");
    await newTitle(page).press("Enter");
    await expect(item(page, "Buy milk")).toHaveCount(1);
    await signOut(page);
    await fillCredentials(page, who);
    await page.getByRole("button", { name: "Sign in" }).click();
    await expectList(page, who.email);
    await page.reload();
    await expectList(page, who.email);

    expect(bodies.length).toBeGreaterThan(10);
    expect(bodies.filter((b) => b.includes(who.password))).toEqual([]);
    const stored = await withE2eDatabase(async (db) =>
      (await db.query("SELECT password_hash FROM users WHERE email = $1", [who.email])).rows[0].password_hash,
    );
    expect(stored).not.toContain(who.password);
  });
});

test.describe("Show who did what", () => {
  test.use({ storageState: OWNER_STATE });

  test("Someone else changes my todo", async ({ page, request, browser }) => {
    await clearTodos(request);
    await page.goto("/");
    await newTitle(page).fill("Buy milk");
    await newTitle(page).press("Enter");
    await expect(item(page, "Buy milk").getByText(`Created by ${OWNER.email}`, { exact: true })).toBeVisible();

    const sam = await (await samContext(browser)).newPage();
    await sam.goto("/");
    await todoAction(sam, "Buy milk", "Rename");
    await sam.getByRole("textbox", { name: "Todo title", exact: true }).fill("Buy oat milk");
    await sam.getByRole("button", { name: "Save" }).click();
    await expect(item(sam, "Buy oat milk").getByText(`Last changed by ${SAM.email}`, { exact: true })).toBeVisible();
    await sam.context().close();

    await page.reload();
    const milk = item(page, "Buy oat milk");
    await expect(milk.getByText(/by /)).toHaveText([`Created by ${OWNER.email}`, `Last changed by ${SAM.email}`]);
  });

  test("Todos from before accounts", async ({ page, request }) => {
    await clearTodos(request);
    await withE2eDatabase((db) =>
      db.query("INSERT INTO todos (title, done) VALUES ('Walk dog', true), ('Buy milk', false)"),
    );
    await page.goto("/");
    await expect(items(page).locator('[data-part="title"]')).toHaveText(["Buy milk", "Walk dog"]);
    await expect(item(page, "Walk dog").getByRole("checkbox", { name: "Done" })).toBeChecked();
    await expect(item(page, "Buy milk").getByRole("checkbox", { name: "Done" })).not.toBeChecked();
    await expect(items(page).getByText(/by /)).toHaveCount(0);
  });
});

// Not asked for by change 02; listed in design.md under "Built beyond the spec".
test.describe("Built beyond the spec", () => {
  test("Choosing Create account twice quickly makes one account (polish)", async ({ page }) => {
    const who = { email: newEmail(), password: "new-password" };
    const signups: string[] = [];
    let release!: () => void;
    const held = new Promise<void>((r) => (release = r));
    await page.route("**/auth/signup", async (route) => {
      signups.push(route.request().postData() ?? "");
      await held;
      await route.continue();
    });
    await page.goto("/");
    await fillCredentials(page, who);
    await page.getByRole("button", { name: "Create account" }).dblclick();
    release();
    await expectList(page, who.email);
    expect(signups).toHaveLength(1);
    await expect(page.getByRole("alert")).toHaveCount(0);
  });
});
