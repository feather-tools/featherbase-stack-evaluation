import AxeBuilder from "@axe-core/playwright";
import { expect, Page, request as playwrightRequest, test } from "@playwright/test";
import { withE2eDatabase } from "./db";
import { addProject, addTodo, allTodos, clearAll, item, items, newTitle, open, sidebarLink, titles, todoAction } from "./helpers";
import { baseUrl } from "./server";
import { SAM, SIGNED_OUT } from "./users";

test.beforeEach(async ({ request }) => clearAll(request));

// What has keyboard focus: its accessible name, whether it is enabled, and
// which todo it belongs to.
async function focused(page: Page) {
  return page.evaluate(() => {
    const el = document.activeElement as HTMLElement & { disabled?: boolean };
    const name = el.getAttribute("aria-label") ?? el.textContent?.trim() ?? "";
    const todo = el.closest("[data-todo]")?.querySelector("[data-part=title]")?.textContent ?? null;
    return { name, todo, enabled: el !== document.body && !el.disabled };
  });
}

// Presses Tab (or Shift+Tab) until focus is on the named control.
async function tabTo(page: Page, name: string, todo: string | null = null, back = false) {
  for (let i = 0; i < 80; i++) {
    const f = await focused(page);
    if (f.name === name && f.todo === todo) return;
    await page.keyboard.press(back ? "Shift+Tab" : "Tab");
  }
  throw new Error(`never reached ${name}${todo ? ` of "${todo}"` : ""} by keyboard`);
}

const LONG_WORD = "a".repeat(200);
const LONG_SENTENCE = "Plan the quarterly review with finance, legal and the whole operations team ".repeat(3).slice(0, 200).trim();

test.describe("Everything by keyboard", () => {
  test("Work without a mouse", async ({ page, request }) => {
    for (const t of ["Walk dog", "Pay rent", "Call mum"]) await addTodo(request, t);
    await open(page);

    // Add.
    await tabTo(page, "New todo title");
    await page.keyboard.type("Buy milk");
    await page.keyboard.press("Enter");
    await expect(titles(page)).toHaveText(["Buy milk", "Call mum", "Pay rent", "Walk dog"]);
    expect(await focused(page)).toEqual({ name: "New todo title", todo: null, enabled: true });

    // Rename, from the task's actions menu (change 06).
    await tabTo(page, "Task actions", "Pay rent");
    await page.keyboard.press("Enter");
    await expect(page.getByRole("menuitem", { name: "Rename" })).toBeFocused();
    expect(await focused(page)).toEqual({ name: "Rename", todo: null, enabled: true });
    await page.keyboard.press("Enter");
    expect(await focused(page)).toEqual({ name: "Todo title", todo: null, enabled: true });
    await page.keyboard.press("ControlOrMeta+a");
    await page.keyboard.type("Pay the rent");
    await page.keyboard.press("Enter");
    await expect(titles(page)).toHaveText(["Buy milk", "Call mum", "Pay the rent", "Walk dog"]);
    expect(await focused(page)).toEqual({ name: "Task actions", todo: "Pay the rent", enabled: true });

    // Cancel another rename.
    await tabTo(page, "Task actions", "Walk dog");
    await page.keyboard.press("Enter");
    await expect(page.getByRole("menuitem", { name: "Rename" })).toBeFocused();
    await page.keyboard.press("Enter");
    await page.keyboard.type(" twice");
    await page.keyboard.press("Escape");
    await expect(titles(page)).toHaveText(["Buy milk", "Call mum", "Pay the rent", "Walk dog"]);
    expect(await focused(page)).toEqual({ name: "Task actions", todo: "Walk dog", enabled: true });

    // Delete: the last entry in the menu, one ArrowUp away (the menu loops).
    await tabTo(page, "Task actions", "Call mum", true);
    await page.keyboard.press("Enter");
    await expect(page.getByRole("menuitem", { name: "Rename" })).toBeFocused();
    await page.keyboard.press("ArrowUp");
    // The menu moves focus a moment after the key.
    await expect(page.getByRole("menuitem", { name: "Delete" })).toBeFocused();
    expect(await focused(page)).toEqual({ name: "Delete", todo: null, enabled: true });
    await page.keyboard.press("Enter");
    await expect(titles(page)).toHaveText(["Buy milk", "Pay the rent", "Walk dog"]);
    expect(await focused(page)).toEqual({ name: "Task actions", todo: "Pay the rent", enabled: true });

    // Carry on tabbing and typing.
    await page.keyboard.press("Shift+Tab");
    expect(await focused(page)).toEqual({ name: "Priority: Normal", todo: "Pay the rent", enabled: true });
    expect((await allTodos(request)).map((t) => t.title)).toEqual(["Buy milk", "Pay the rent", "Walk dog"]);
  });

  test("Marking a todo done out of the view moves focus to the next one", async ({ page, request }) => {
    for (const t of ["Walk dog", "Pay rent"]) await addTodo(request, t);
    await open(page);
    await page.getByRole("group", { name: "Filter" }).getByRole("button", { name: /^Open\b/ }).click();
    await item(page, "Pay rent").getByRole("checkbox", { name: "Done" }).focus();
    await page.keyboard.press("Space");
    await expect(titles(page)).toHaveText(["Walk dog"]);
    expect(await focused(page)).toEqual({ name: "Done", todo: "Walk dog", enabled: true });
  });

  // Someone deletes the todo while I rename it; saving says it's gone.
  async function renameDeleted(page: Page, request: import("@playwright/test").APIRequestContext, title: string) {
    const doomed = (await allTodos(request)).find((t) => t.title === title)!;
    await todoAction(page, title, "Rename");
    await request.delete(`/todos/${doomed.id}`);
    await page.getByRole("textbox", { name: "Todo title", exact: true }).fill("Buy oat milk");
    await page.keyboard.press("Enter");
    await expect(page.getByRole("alert")).toHaveText(
      "This todo no longer exists. Your text is kept above; it won't be added again.",
    );
  }

  test("Cancelling a rename of a deleted todo moves focus to the next todo's actions", async ({ page, request }) => {
    for (const t of ["Walk dog", "Buy milk"]) await addTodo(request, t);
    await open(page);
    await renameDeleted(page, request, "Buy milk");
    await page.keyboard.press("Escape");
    await expect(titles(page)).toHaveText(["Walk dog"]);
    expect(await focused(page)).toEqual({ name: "Task actions", todo: "Walk dog", enabled: true });
  });

  test("Cancelling a rename of the only, deleted todo moves focus to the new todo title", async ({ page, request }) => {
    await addTodo(request, "Buy milk");
    await open(page);
    await renameDeleted(page, request, "Buy milk");
    await page.getByRole("button", { name: "Cancel" }).click();
    await expect(items(page)).toHaveCount(0);
    expect(await focused(page)).toEqual({ name: "New todo title", todo: null, enabled: true });
  });

  test("Focus is always visible", async ({ page, request }) => {
    await addTodo(request, "Buy milk");
    await open(page);
    for (const [name, todo] of [
      ["New todo title", null],
      ["New todo priority", null],
      ["Done", "Buy milk"],
      ["Priority: Normal", "Buy milk"],
      ["Task actions", "Buy milk"],
    ] as const) {
      await tabTo(page, name, todo);
      const outline = await page.evaluate(() => getComputedStyle(document.activeElement!).outlineStyle);
      expect(outline, `${name} shows focus`).not.toBe("none");
    }
  });
});

test.describe("Everything by keyboard: focus after a refused save", () => {
  // Waits for the refusal, lets every pending render and focus move settle,
  // then checks where focus is, twice, to catch a late move.
  async function settledFocus(page: Page, alert: string) {
    await expect(page.getByRole("alert")).toHaveText(alert);
    await expect(page.getByText("Saving…")).toHaveCount(0);
    await page.waitForTimeout(300);
    const first = await focused(page);
    await page.waitForTimeout(300);
    expect(await focused(page)).toEqual(first);
    return first;
  }

  test("A refused Create project pressed by keyboard leaves focus on the project title", async ({ page }) => {
    await open(page, "projects");
    await page.getByRole("button", { name: "New project" }).click();
    await page.getByRole("textbox", { name: "New project title" }).fill("x".repeat(201));
    await tabTo(page, "Create project");
    await page.keyboard.press("Enter");
    expect(await settledFocus(page, "Titles can be at most 200 characters.")).toEqual({
      name: "New project title",
      todo: null,
      enabled: true,
    });
  });

  test("A refused Save project pressed by keyboard leaves focus on the project title", async ({ page, request }) => {
    await addProject(request, "Home");
    await open(page);
    await sidebarLink(page, "Home").click();
    await page.getByRole("button", { name: "Rename project" }).click();
    await page.getByRole("textbox", { name: "Project title", exact: true }).fill("x".repeat(201));
    await tabTo(page, "Save project");
    await page.keyboard.press("Enter");
    expect(await settledFocus(page, "Titles can be at most 200 characters.")).toEqual({
      name: "Project title",
      todo: null,
      enabled: true,
    });
  });

  test("A refused Create account pressed by keyboard leaves focus on Create account", async ({ browser }) => {
    const context = await browser.newContext({ storageState: SIGNED_OUT });
    const page = await context.newPage();
    await page.goto("/");
    await page.getByRole("textbox", { name: "Email" }).fill(SAM.email);
    await page.getByLabel("Password").fill(SAM.password);
    // Make sure the email is taken.
    const api = await playwrightRequest.newContext({ baseURL: baseUrl(), storageState: SIGNED_OUT });
    await api.post("/auth/signup", { data: SAM });
    await api.dispose();
    await tabTo(page, "Create account");
    await page.keyboard.press("Enter");
    expect(await settledFocus(page, "That email is already taken.")).toEqual({
      name: "Create account",
      todo: null,
      enabled: true,
    });
    await context.close();
  });
});

test.describe("Feedback says what's happening now", () => {
  test("A success, then a problem", async ({ page, request }) => {
    await addTodo(request, "Walk dog");
    await addTodo(request, "Buy milk");
    await open(page);
    const status = page.getByRole("status");

    await todoAction(page, "Buy milk", "Rename");
    await page.getByRole("textbox", { name: "Todo title", exact: true }).fill("Buy bread");
    await page.getByRole("button", { name: "Save" }).click();
    await expect(status).toHaveText("Saved.");

    await todoAction(page, "Walk dog", "Rename");
    const field = page.getByRole("textbox", { name: "Todo title", exact: true });
    await field.fill("w".repeat(201));
    await field.press("Enter");

    const walkDog = page.locator('[data-todo]').filter({ has: field });
    await expect(walkDog.getByRole("alert")).toHaveText("Titles can be at most 200 characters.");
    await expect(page.getByRole("alert")).toHaveCount(1);
    await expect(status).toHaveText("");
    await expect(page.getByText("Saved.")).toHaveCount(0);
  });

  test("Saving shows while a save is on its way", async ({ page, request }) => {
    await addTodo(request, "Buy milk");
    await open(page);
    let release!: () => void;
    const held = new Promise<void>((r) => (release = r));
    await page.route("**/todos/*", async (route) => {
      if (route.request().method() === "PATCH") await held;
      await route.continue();
    });
    await item(page, "Buy milk").getByRole("checkbox", { name: "Done" }).click();
    await expect(page.getByRole("status")).toHaveText("Saving…");
    release();
    await expect(page.getByRole("status")).toHaveText("Saved.");
  });
});

test.describe("Works on any screen", () => {
  // Every control of every todo, and the page's other controls, sit inside
  // the viewport's width; nothing scrolls sideways.
  async function expectFits(page: Page, width: number) {
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    expect(overflow, `sideways scroll at ${width}px`).toBeLessThanOrEqual(0);
    const outside = await page.evaluate(
      (w) =>
        [...document.querySelectorAll<HTMLElement>("button, input, select")]
          .map((el) => ({ el, box: el.getBoundingClientRect() }))
          .filter(({ box }) => box.left < 0 || box.right > w + 0.5)
          .map(({ el }) => el.getAttribute("aria-label") ?? el.textContent),
      width,
    );
    expect(outside, `controls cut off at ${width}px`).toEqual([]);
  }

  async function seedLong(request: import("@playwright/test").APIRequestContext) {
    const project = await addProject(request, "Errands and everything else for the week ahead");
    await addTodo(request, "Buy milk");
    await addTodo(request, LONG_SENTENCE, { projectId: project, priority: "high" });
    await addTodo(request, LONG_WORD, { done: true });
  }

  test("A phone with long titles", async ({ page, request }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await seedLong(request);
    await open(page, "all-tasks");
    await expect(titles(page)).toHaveText([LONG_WORD, LONG_SENTENCE, "Buy milk"]);
    await expectFits(page, 390);
    for (const row of await items(page).all()) {
      for (const control of [
        row.getByRole("checkbox", { name: "Done" }),
        row.getByRole("button", { name: /^Priority: / }),
        row.getByRole("button", { name: "Task actions" }),
      ]) {
        await control.scrollIntoViewIfNeeded();
        await expect(control).toBeInViewport({ ratio: 1 });
      }
    }
    await page.screenshot({ path: "test-results/screenshots/phone-390.png", fullPage: true });

    // And they work.
    await item(page, LONG_WORD).getByRole("checkbox", { name: "Done" }).click();
    await expect(item(page, LONG_WORD).getByRole("checkbox", { name: "Done" })).not.toBeChecked();
    await todoAction(page, LONG_SENTENCE, "Rename");
    await page.getByRole("textbox", { name: "Todo title", exact: true }).fill("Quarterly review");
    await page.getByRole("button", { name: "Save" }).click();
    await todoAction(page, "Buy milk", "Delete");
    await expect(titles(page)).toHaveText([LONG_WORD, "Quarterly review"]);
    await expectFits(page, 390);
  });

  // 640 px is a 1280-px window at 200% zoom.
  for (const width of [320, 640, 768, 1440]) {
    test(`No sideways scrolling or hidden actions at ${width}px`, async ({ page, request }) => {
      await page.setViewportSize({ width, height: 900 });
      await seedLong(request);
      await withE2eDatabase((db) => db.query("INSERT INTO todos (title) VALUES ($1)", ["x".repeat(260)]));
      await open(page, "all-tasks");
      await expectFits(page, width);
      await todoAction(page, "Buy milk", "Rename");
      await expectFits(page, width);
      if (width === 1440) await page.screenshot({ path: "test-results/screenshots/desktop-1440.png", fullPage: true });
    });
  }
});

test.describe("Screen readers can follow", () => {
  // Counts role="alert" elements that appear with this text.
  async function countAlerts(page: Page, text: string) {
    await page.evaluate((text) => {
      const w = window as unknown as { alerts: number };
      w.alerts = 0;
      new MutationObserver((records) => {
        for (const r of records) {
          for (const n of r.addedNodes) {
            if (n instanceof HTMLElement) {
              const found = [n, ...n.querySelectorAll("[role=alert]")].filter(
                (el) => el.getAttribute("role") === "alert" && el.textContent?.includes(text),
              );
              w.alerts += found.length;
            }
          }
        }
      }).observe(document.body, { childList: true, subtree: true });
    }, text);
    return () => page.evaluate(() => (window as unknown as { alerts: number }).alerts);
  }

  test("Hear an error", async ({ page, request }) => {
    await addTodo(request, "Buy milk");
    await open(page);
    await todoAction(page, "Buy milk", "Rename");
    const alerts = await countAlerts(page, "Titles can be at most 200 characters.");
    const field = page.getByRole("textbox", { name: "Todo title", exact: true });
    await field.fill("m".repeat(201));
    await field.press("Enter");

    const alert = page.getByRole("alert");
    await expect(alert).toHaveText("Titles can be at most 200 characters.");
    await page.waitForTimeout(500);
    expect(await alerts()).toBe(1);
    await expect(field).toHaveAttribute("aria-invalid", "true");
    await expect(field).toHaveAttribute("aria-describedby", (await alert.getAttribute("id"))!);
    await expect(field).toHaveAccessibleDescription("Titles can be at most 200 characters.");

    // Fixing it clears the error from the field.
    await field.fill("Buy oat milk");
    await field.press("Enter");
    await expect(titles(page)).toHaveText(["Buy oat milk"]);
    await expect(page.getByRole("alert")).toHaveCount(0);
  });

  test("Controls say which todo they are about, and their state", async ({ page, request }) => {
    await addTodo(request, "Buy milk", { done: true });
    await open(page);
    const done = item(page, "Buy milk").getByRole("checkbox", { name: "Done" });
    await expect(done).toHaveAccessibleDescription("Buy milk");
    await expect(done).toBeChecked();
    await expect(item(page, "Buy milk").getByRole("button", { name: "Task actions" })).toHaveAccessibleDescription("Buy milk");
    await expect(item(page, "Buy milk").getByRole("button", { name: "Priority: Normal" })).toHaveAccessibleDescription("Buy milk");
    await expect(page.getByRole("group", { name: "Filter" }).getByRole("button", { name: /^All\b/ })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
  });

  test("No automated accessibility violations on any screen", async ({ page, request, browser }) => {
    // An open menu is rendered at the end of <body>, outside every landmark,
    // as Radix does for all pop-ups; axe's best-practice "region" rule is
    // skipped for that one screen only.
    const check = async (what: string, { menuOpen = false } = {}) => {
      // Rows and menus fade in; check what people see once they have.
      await page.waitForFunction(() => document.getAnimations().every((a) => a.playState !== "running"));
      // WCAG 2.2 AA rules (target size included), as the verifier runs them.
      const axe = new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"]);
      const { violations } = await (menuOpen ? axe.disableRules(["region"]) : axe).analyze();
      expect(
        violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(" ")).join(", ")}`),
        what,
      ).toEqual([]);
    };

    // Signed out.
    const signedOut = await browser.newContext({ storageState: SIGNED_OUT });
    const signIn = await signedOut.newPage();
    await signIn.goto("/");
    await expect(signIn.getByRole("button", { name: "Sign in" })).toBeVisible();
    const { violations } = await new AxeBuilder({ page: signIn })
      .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"])
      .analyze();
    expect(violations.map((v) => v.id), "sign-in form").toEqual([]);
    await signedOut.close();

    // The list, with projects, done todos and titles to fix.
    const home = await addProject(request, "Home");
    await addTodo(request, "Buy milk", { done: true, projectId: home });
    const walk = await addTodo(request, "Walk dog", { priority: "high" });
    await withE2eDatabase((db) => db.query("INSERT INTO todos (title) VALUES ($1)", ["y".repeat(210)]));
    await request.put(`/stars/${home}`);
    await open(page, "all-tasks");
    await check("the list");

    // Selecting, the account menu, the Projects page, a project, dark.
    await item(page, "Walk dog").hover();
    await item(page, "Walk dog").getByRole("checkbox", { name: "Select" }).check();
    await check("a selection");
    await page.getByRole("button", { name: "Account" }).click();
    await check("the account menu", { menuOpen: true });
    await page.getByRole("menuitemradio", { name: "Dark" }).click();
    await page.keyboard.press("Escape");
    await check("dark");
    await page.getByRole("button", { name: "Account" }).click();
    await page.getByRole("menuitemradio", { name: "Light" }).click();
    await page.keyboard.press("Escape");
    await sidebarLink(page, "Projects").click();
    await check("the Projects page");
    await sidebarLink(page, "Home").click();
    await check("a project");
    await sidebarLink(page, "All tasks").click();

    // An add with no reply, waiting in its card, in light and in dark.
    let lost = false;
    await page.route("**/todos", async (route) => {
      if (route.request().method() !== "POST" || lost) return route.continue();
      lost = true;
      await route.abort("connectionreset");
    });
    await newTitle(page).fill("Call mum");
    await newTitle(page).press("Enter");
    await expect(page.getByRole("group", { name: "Unsaved todo" }).getByRole("alert")).toBeVisible();
    await check("an unsaved todo");
    await page.getByRole("button", { name: "Account" }).click();
    await page.getByRole("menuitemradio", { name: "Dark" }).click();
    await page.keyboard.press("Escape");
    await check("an unsaved todo, dark");
    await page.getByRole("button", { name: "Account" }).click();
    await page.getByRole("menuitemradio", { name: "Light" }).click();
    await page.keyboard.press("Escape");
    await page.unrouteAll();
    await page.getByRole("group", { name: "Unsaved todo" }).getByRole("button", { name: "Retry" }).click();
    await expect(page.getByRole("group", { name: "Unsaved todo" })).toHaveCount(0);

    // An error next to its field.
    await newTitle(page).fill("z".repeat(201));
    await newTitle(page).press("Enter");
    await expect(page.getByRole("alert")).toBeVisible();
    await check("an error");

    // A rename in progress, then a conflict.
    await todoAction(page, "Walk dog", "Rename");
    await check("a rename");
    const sam = await playwrightRequest.newContext({ baseURL: baseUrl(), storageState: SIGNED_OUT });
    if (!(await sam.post("/auth/signup", { data: SAM })).ok()) await sam.post("/auth/signin", { data: SAM });
    await sam.patch(`/todos/${walk.id}`, { data: { version: walk.version, title: "Walk the dog" } });
    await sam.dispose();
    await page.getByRole("textbox", { name: "Todo title", exact: true }).fill("Walk cat");
    await page.getByRole("button", { name: "Save" }).click();
    await expect(page.getByRole("button", { name: "Save mine anyway" })).toBeVisible();
    await check("a conflict");

    // A phone.
    await page.setViewportSize({ width: 390, height: 844 });
    await page.reload();
    await expect(newTitle(page)).toBeVisible();
    await check("a phone");
    await page.getByRole("button", { name: "Open menu" }).click();
    await expect(sidebarLink(page, "Projects")).toBeVisible();
    await check("the phone's menu");
  });
});
