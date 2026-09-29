import { Browser, expect, Page, request as playwrightRequest, test } from "@playwright/test";
import {
  addProject,
  addTodo,
  allTodos,
  clearAll,
  filterButton,
  item,
  newTitle,
  open,
  sidebarLink,
  signOut,
  titles,
  todoAction,
  viewTitle,
} from "./helpers";
import { baseUrl } from "./server";
import { OWNER, SAM, SIGNED_OUT } from "./users";

// Change 06: the app shell, views, stars, priority badges and moving tasks.

test.beforeEach(async ({ request }) => clearAll(request));

const views = (page: Page) => page.getByRole("navigation", { name: "Views" });
const tabs = (page: Page) => page.getByRole("navigation", { name: "Starred projects" });
const tabLinks = (page: Page) => tabs(page).getByRole("link");
const badge = (page: Page, title: string) => item(page, title).getByRole("button", { name: /^Priority: / });
// A sidebar entry's open count.
const sidebarCount = (page: Page, name: string) =>
  views(page)
    .getByRole("listitem")
    .filter({ has: page.getByRole("link", { name, exact: true }) })
    .last()
    .locator('[data-part="count"]');

async function box(page: Page, selector: string) {
  const b = await page.locator(selector).first().boundingBox();
  if (!b) throw new Error(`${selector} has no box`);
  return b;
}

// Sam, signed in through the API.
async function samApi() {
  const api = await playwrightRequest.newContext({ baseURL: baseUrl(), storageState: SIGNED_OUT });
  if (!(await api.post("/auth/signup", { data: SAM })).ok()) {
    expect((await api.post("/auth/signin", { data: SAM })).status()).toBe(200);
  }
  return api;
}

test.describe("The app shell", () => {
  test("See the shell", async ({ page, request }) => {
    const home = await addProject(request, "Home");
    const errands = await addProject(request, "Errands");
    await addTodo(request, "Book dentist");
    await addTodo(request, "Reply to Sam", { done: true });
    await addTodo(request, "Call the plumber", { projectId: home });
    await addTodo(request, "Pay electricity bill", { projectId: home, done: true });
    await addTodo(request, "Buy milk", { projectId: errands });
    await addTodo(request, "Renew passport", { projectId: errands });
    await request.put(`/stars/${home}`);
    await page.setViewportSize({ width: 1440, height: 900 });
    await open(page);

    // Sidebar: My tasks, All tasks, Projects, then each project, with open counts.
    await expect(views(page).getByRole("link")).toHaveText(["My tasks", "All tasks", "Projects", "Home", "Errands"]);
    await expect(sidebarCount(page, "My tasks")).toHaveText("1");
    await expect(sidebarCount(page, "All tasks")).toHaveText("4");
    await expect(sidebarCount(page, "Projects")).toHaveText("2");
    await expect(sidebarCount(page, "Home")).toHaveText("1");
    await expect(sidebarCount(page, "Errands")).toHaveText("2");

    // The sidebar runs the full height from the top-left; the top bar sits
    // beside it, not over it; the tabs are at the top of the body.
    const sidebar = await box(page, '[data-slot="sidebar-container"]');
    expect([sidebar.x, sidebar.y, sidebar.height]).toEqual([0, 0, 900]);
    const account = await page.getByRole("button", { name: "Account" }).boundingBox();
    const topBar = await box(page, "header");
    expect(topBar.x).toBeGreaterThanOrEqual(sidebar.x + sidebar.width);
    expect(topBar.y).toBe(0);
    expect(account!.x + account!.width).toBeLessThanOrEqual(1440);
    const tabBar = await tabs(page).boundingBox();
    expect(tabBar!.y).toBeGreaterThanOrEqual(topBar.y + topBar.height);
    expect(tabBar!.x).toBeGreaterThanOrEqual(sidebar.x + sidebar.width);
    const heading = await viewTitle(page).boundingBox();
    expect(heading!.y).toBeGreaterThan(tabBar!.y);
    await expect(tabLinks(page)).toHaveText(["Home"]);
    await expect(viewTitle(page)).toHaveText("My tasks");
    // The account button: a round avatar with my initials.
    await expect(page.getByRole("button", { name: "Account" })).toHaveText("OW");
    expect(await page.getByRole("button", { name: "Account" }).evaluate((el) => getComputedStyle(el).borderRadius)).toBe(
      "3.35544e+07px",
    );
  });
});

test.describe("Account menu and theme", () => {
  test("Switch to dark", async ({ page, browser }) => {
    await open(page);
    const background = () => page.evaluate(() => getComputedStyle(document.body).backgroundColor);
    const light = await background();
    await expect(page.locator("html")).not.toHaveClass(/\bdark\b/);

    await page.getByRole("button", { name: "Account" }).click();
    await expect(page.getByRole("menu")).toContainText(OWNER.email);
    await expect(page.getByRole("menuitemradio", { name: "Light" })).toBeChecked();
    await page.getByRole("menuitemradio", { name: "Dark" }).click();
    await expect(page.locator("html")).toHaveClass(/\bdark\b/);
    const dark = await background();
    expect(dark).not.toBe(light);
    await expect(page.getByRole("menuitemradio", { name: "Dark" })).toBeChecked();
    await page.keyboard.press("Escape");

    // Dark from the first paint on reload: checked while the app's own code
    // is still held back, so nothing but index.html has run.
    let release!: () => void;
    const held = new Promise<void>((r) => (release = r));
    await page.route("**/assets/*.js", async (route) => {
      await held;
      await route.continue();
    });
    // Module scripts hold back DOMContentLoaded, so wait only for the page.
    await page.reload({ waitUntil: "commit" });
    await expect(page.locator("html")).toHaveClass(/\bdark\b/);
    expect(await page.evaluate(() => document.getElementById("root")!.childElementCount)).toBe(0);
    release();
    await expect(page.getByRole("button", { name: "Account" })).toBeVisible();
    expect(await background()).toBe(dark);
    await page.unrouteAll();

    // Coming back later on this browser (same cookies, new page).
    const later = await page.context().newPage();
    await later.goto("/");
    await expect(later.locator("html")).toHaveClass(/\bdark\b/);
    await later.close();

    // Another browser starts light.
    const other = await openAs(browser);
    await expect(other.locator("html")).not.toHaveClass(/\bdark\b/);
    await other.context().close();
  });
});

async function openAs(browser: Browser) {
  const context = await browser.newContext({ storageState: SIGNED_OUT });
  const page = await context.newPage();
  await page.goto("/");
  await expect(page.getByRole("button", { name: "Sign in" })).toBeVisible();
  return page;
}

test.describe("My tasks and All tasks", () => {
  test("Add a personal task", async ({ page, request }) => {
    const errands = await addProject(request, "Errands");
    await addTodo(request, "Buy milk", { projectId: errands });
    await open(page);
    await newTitle(page).fill("Book dentist");
    await newTitle(page).press("Enter");
    await expect(titles(page)).toHaveText(["Book dentist"]);
    expect((await allTodos(request)).map((t) => [t.title, t.projectId])).toEqual([
      ["Book dentist", null],
      ["Buy milk", errands],
    ]);

    await sidebarLink(page, "All tasks").click();
    await expect(viewTitle(page)).toHaveText("All tasks");
    await expect(titles(page)).toHaveText(["Book dentist", "Buy milk"]);
    await expect(item(page, "Book dentist").locator('[data-part="where"]')).toHaveText("My tasks");
    await expect(item(page, "Buy milk").locator('[data-part="where"]')).toHaveText("Errands");

    // Adding in All tasks also has no project.
    await newTitle(page).fill("Read that article");
    await newTitle(page).press("Enter");
    await expect(item(page, "Read that article").locator('[data-part="where"]')).toHaveText("My tasks");
    expect((await allTodos(request))[0].projectId).toBe(null);
  });

  test("Add inside a project", async ({ page, request }) => {
    const errands = await addProject(request, "Errands");
    await open(page);
    await sidebarLink(page, "Errands").click();
    await expect(viewTitle(page)).toHaveText("Errands");
    await newTitle(page).fill("Buy milk");
    await newTitle(page).press("Enter");
    await expect(titles(page)).toHaveText(["Buy milk"]);
    expect((await allTodos(request)).map((t) => [t.title, t.projectId])).toEqual([["Buy milk", errands]]);
    await sidebarLink(page, "My tasks").click();
    await expect(page.getByText("No todos yet.", { exact: true })).toBeVisible();
  });
});

test.describe("Projects page", () => {
  test("Create a project", async ({ page, request }) => {
    const home = await addProject(request, "Home");
    await addTodo(request, "Call the plumber", { projectId: home });
    await addTodo(request, "Pay electricity bill", { projectId: home, done: true });
    await open(page);
    await sidebarLink(page, "Projects").click();
    await expect(viewTitle(page)).toHaveText("Projects");
    const rows = page.getByRole("list", { name: "Projects" }).getByRole("listitem");
    await expect(rows).toHaveText([/^Home\s*1 open · 1 done$/]);

    await page.getByRole("button", { name: "New project" }).click();
    const field = page.getByRole("textbox", { name: "New project title" });
    await expect(field).toBeFocused();
    await field.fill("Garden");
    await field.press("Enter");
    await expect(rows).toHaveText([/^Home\s*1 open · 1 done$/, /^Garden\s*0 open · 0 done$/]);
    await expect(sidebarLink(page, "Garden")).toBeVisible();
    await expect(sidebarCount(page, "Garden")).toHaveText("0");

    // Choosing a project, on the page or in the sidebar, shows its tasks.
    await rows.getByRole("link", { name: /^Home/ }).click();
    await expect(viewTitle(page)).toHaveText("Home");
    await expect(titles(page)).toHaveText(["Pay electricity bill", "Call the plumber"]);
    await sidebarLink(page, "Garden").click();
    await expect(viewTitle(page)).toHaveText("Garden");
    await expect(page.getByText("No todos yet.", { exact: true })).toBeVisible();
  });
});

test.describe("Star projects as tabs", () => {
  test("Pin a project", async ({ browser, request }) => {
    const home = await addProject(request, "Home");
    await addProject(request, "Errands");
    // Its own sign-in, so signing out doesn't end the session other tests share.
    const page = await openAs(browser);
    const signIn = async () => {
      await page.getByRole("textbox", { name: "Email" }).fill(OWNER.email);
      await page.getByLabel("Password").fill(OWNER.password);
      await page.getByRole("button", { name: "Sign in" }).click();
      await expect(page.getByRole("button", { name: "Account" })).toBeVisible();
    };
    await signIn();
    await expect(tabs(page)).toHaveCount(0);
    await views(page).getByRole("button", { name: "Star Home" }).click();
    await expect(tabLinks(page)).toHaveText(["Home"]);
    await expect(views(page).getByRole("button", { name: "Unstar Home" })).toHaveAttribute("aria-pressed", "true");

    // Starred from the Projects page too; tabs keep the order I starred them in.
    await sidebarLink(page, "Projects").click();
    await page.getByRole("list", { name: "Projects" }).getByRole("button", { name: "Star Errands" }).click();
    await expect(tabLinks(page)).toHaveText(["Home", "Errands"]);
    await tabLinks(page).first().click();
    await expect(viewTitle(page)).toHaveText("Home");
    await expect(tabLinks(page).first()).toHaveAttribute("aria-current", "page");

    await signOut(page);
    await expect(page.getByRole("button", { name: "Sign in" })).toBeVisible();
    await signIn();
    await expect(tabLinks(page)).toHaveText(["Home", "Errands"]);

    // Closing a tab unstars it; the project is unchanged.
    await tabs(page).getByRole("button", { name: "Unstar Errands" }).click();
    await expect(tabLinks(page)).toHaveText(["Home"]);
    await page.reload();
    await expect(tabLinks(page)).toHaveText(["Home"]);
    expect((await (await request.get("/projects")).json()).projects.map((p: { title: string }) => p.title)).toEqual([
      "Home",
      "Errands",
    ]);
    expect((await (await request.get("/stars")).json()).projectIds).toEqual([home]);
    await page.context().close();
  });

  test("Someone else's stars", async ({ page, request }) => {
    const errands = await addProject(request, "Errands");
    const sam = await samApi();
    expect((await sam.put(`/stars/${errands}`)).status()).toBe(200);
    await sam.dispose();
    await open(page);
    await expect(sidebarLink(page, "Errands")).toBeVisible();
    await expect(tabs(page)).toHaveCount(0);
    await expect(views(page).getByRole("button", { name: "Star Errands" })).toHaveAttribute("aria-pressed", "false");
  });
});

test.describe("Filters above every list", () => {
  test("Filter a project", async ({ page, request }) => {
    const home = await addProject(request, "Home");
    await addTodo(request, "Book dentist");
    await addTodo(request, "Call the plumber", { projectId: home });
    await addTodo(request, "Pay electricity bill", { projectId: home, done: true });
    await addTodo(request, "Sort old photos", { projectId: home });
    await open(page);
    await sidebarLink(page, "Home").click();
    await filterButton(page, "Open").click();
    await expect(titles(page)).toHaveText(["Sort old photos", "Call the plumber"]);
    await expect(filterButton(page, "All")).toHaveText("All 3");
    await expect(filterButton(page, "Open")).toHaveText("Open 2");
    await expect(filterButton(page, "Done")).toHaveText("Done 1");

    // Every list has them.
    for (const [view, all] of [
      ["My tasks", "All 1"],
      ["All tasks", "All 4"],
    ]) {
      await sidebarLink(page, view).click();
      await expect(filterButton(page, "All")).toHaveText(all);
      await expect(filterButton(page, "All")).toHaveAttribute("aria-pressed", "true");
    }
  });
});

test.describe("Priority at a glance", () => {
  test("Change priority in one click", async ({ page, request }) => {
    await addTodo(request, "Buy milk");
    await open(page);
    const row = item(page, "Buy milk").locator("[draggable]");
    await expect(badge(page, "Buy milk")).toHaveAccessibleName("Priority: Normal");
    await expect(badge(page, "Buy milk")).toHaveText("Normal");
    await expect(row).not.toHaveAttribute("data-urgent");

    await badge(page, "Buy milk").click();
    await expect(badge(page, "Buy milk")).toHaveAccessibleName("Priority: High");
    await expect(badge(page, "Buy milk")).toHaveText("High");
    await expect(badge(page, "Buy milk").locator("svg")).toHaveClass(/lucide-flag/);
    await expect(row).toHaveAttribute("data-urgent", "true");
    expect(await row.evaluate((el) => getComputedStyle(el).boxShadow)).toMatch(/inset$/);
    await expect(page.getByRole("status")).toHaveText("Saved.");
    expect((await allTodos(request))[0].priority).toBe("high");

    // It cycles High → Low → Normal.
    await badge(page, "Buy milk").click();
    await expect(badge(page, "Buy milk")).toHaveAccessibleName("Priority: Low");
    await expect(badge(page, "Buy milk").locator("svg")).toHaveClass(/lucide-arrow-down/);
    await expect(row).not.toHaveAttribute("data-urgent");
    await badge(page, "Buy milk").click();
    await expect(badge(page, "Buy milk")).toHaveAccessibleName("Priority: Normal");
    await expect(page.getByRole("status")).toHaveText("Saved.");
    expect((await allTodos(request))[0].priority).toBe("normal");
  });

  test("Done tasks look done, and a done high-priority task doesn't stand out", async ({ page, request }) => {
    await addTodo(request, "Renew passport", { priority: "high", done: true });
    await open(page);
    const title = item(page, "Renew passport").locator('[data-part="title"]');
    expect(await title.evaluate((el) => getComputedStyle(el).textDecorationLine)).toBe("line-through");
    await expect(item(page, "Renew passport").locator("[draggable]")).not.toHaveAttribute("data-urgent");
    await expect(badge(page, "Renew passport")).toHaveAccessibleName("Priority: High");
  });
});

test.describe("Move tasks easily", () => {
  test("Move by dragging", async ({ page, request }) => {
    const home = await addProject(request, "Home");
    const errands = await addProject(request, "Errands");
    const milk = await addTodo(request, "Buy milk", { projectId: errands, priority: "high", done: true });
    await open(page, "all-tasks");
    await item(page, "Buy milk").locator("[draggable]").dragTo(sidebarLink(page, "Home"));
    await expect(item(page, "Buy milk").locator('[data-part="where"]')).toHaveText("Home");
    const [saved] = await allTodos(request);
    expect(saved).toEqual({ ...milk, projectId: home, version: milk.version + 1 });

    // And onto My tasks.
    await item(page, "Buy milk").locator("[draggable]").dragTo(sidebarLink(page, "My tasks"));
    await expect(item(page, "Buy milk").locator('[data-part="where"]')).toHaveText("My tasks");
    expect((await allTodos(request))[0].projectId).toBe(null);
  });

  test("Move from the actions menu", async ({ page, request }) => {
    const home = await addProject(request, "Home");
    await addTodo(request, "Buy milk");
    await open(page);
    await todoAction(page, "Buy milk", "Home");
    await expect(page.getByText("No todos yet.", { exact: true })).toBeVisible();
    expect((await allTodos(request))[0].projectId).toBe(home);
  });

  test("Move several", async ({ page, request }) => {
    const errands = await addProject(request, "Errands");
    await addTodo(request, "Buy milk", { projectId: errands });
    await addTodo(request, "Renew passport", { projectId: errands, priority: "high" });
    await addTodo(request, "Get stamps", { projectId: errands });
    await open(page, `projects/${errands}`);
    // The select box shows on hover; once one is ticked, every row shows it.
    await item(page, "Buy milk").hover();
    await item(page, "Buy milk").getByRole("checkbox", { name: "Select" }).check();
    await item(page, "Renew passport").getByRole("checkbox", { name: "Select" }).check();
    await expect(page.getByText("2 selected", { exact: true })).toBeVisible();
    await page.getByRole("button", { name: "Move selected to" }).click();
    await page.getByRole("menuitem", { name: "My tasks" }).click();
    await expect(titles(page)).toHaveText(["Get stamps"]);
    await expect(page.getByText(/selected$/)).toHaveCount(0);
    const byTitle = Object.fromEntries((await allTodos(request)).map((t) => [t.title, t.projectId]));
    expect(byTitle).toEqual({ "Buy milk": null, "Renew passport": null, "Get stamps": errands });
  });
});

test.describe("A calm task row", () => {
  test("Select several", async ({ page, request }) => {
    for (const t of ["Walk dog", "Buy milk", "Pay rent"]) await addTodo(request, t);
    await open(page);
    const select = (t: string) => item(page, t).getByRole("checkbox", { name: "Select" });
    // One visible checkbox per row: the round done check.
    await page.mouse.move(0, 0);
    for (const t of ["Walk dog", "Buy milk", "Pay rent"]) {
      await expect(select(t)).toBeHidden();
      await expect(item(page, t).getByRole("checkbox", { name: "Done" })).toBeVisible();
    }
    expect(
      await item(page, "Buy milk").getByRole("checkbox", { name: "Done" }).evaluate((el) => getComputedStyle(el).borderRadius),
    ).toBe("3.35544e+07px");

    await item(page, "Buy milk").hover();
    await expect(select("Buy milk")).toBeVisible();
    await expect(select("Walk dog")).toBeHidden();
    await select("Buy milk").check();
    await page.mouse.move(0, 0);
    for (const t of ["Walk dog", "Buy milk", "Pay rent"]) await expect(select(t)).toBeVisible();
    await expect(select("Buy milk")).toBeChecked();

    await page.getByRole("button", { name: "Clear selection" }).click();
    await page.mouse.move(0, 0);
    for (const t of ["Walk dog", "Buy milk", "Pay rent"]) await expect(select(t)).toBeHidden();

    // Keyboard: focusing a row's done check shows its select box.
    await item(page, "Pay rent").getByRole("checkbox", { name: "Done" }).focus();
    await expect(select("Pay rent")).toBeVisible();
    await page.keyboard.press("Shift+Tab");
    await expect(select("Pay rent")).toBeFocused();
  });
});

test.describe("Task actions in one place", () => {
  test("Use the actions menu", async ({ page, request }) => {
    await addTodo(request, "Walk dog");
    await addTodo(request, "Buy milk");
    await open(page);
    await item(page, "Buy milk").getByRole("button", { name: "Task actions" }).click();
    await expect(page.getByRole("menuitem")).toHaveText(["Rename", "Priority", "Delete"]);
    await page.getByRole("menuitem", { name: "Delete" }).click();
    await expect(titles(page)).toHaveText(["Walk dog"]);
    expect((await allTodos(request)).map((t) => t.title)).toEqual(["Walk dog"]);
  });

  test("Priority from the actions menu, and rename by double-clicking", async ({ page, request }) => {
    await addTodo(request, "Buy milk");
    await open(page);
    await item(page, "Buy milk").getByRole("button", { name: "Task actions" }).click();
    await page.getByRole("menuitem", { name: "Priority" }).click();
    await page.getByRole("menuitemradio", { name: "Low" }).click();
    await expect(badge(page, "Buy milk")).toHaveAccessibleName("Priority: Low");
    await page.getByText("Buy milk", { exact: true }).dblclick();
    await expect(page.getByRole("textbox", { name: "Todo title", exact: true })).toHaveValue("Buy milk");
  });
});

test.describe("Works on a phone", () => {
  test("Phone width", async ({ page, request }) => {
    const home = await addProject(request, "Home");
    await addTodo(request, "Book dentist");
    await addTodo(request, "Call the plumber", { projectId: home });
    await request.put(`/stars/${home}`);
    await page.setViewportSize({ width: 390, height: 844 });
    await open(page);
    // The sidebar is folded away; tabs are still there.
    await expect(views(page)).toBeHidden();
    await expect(tabLinks(page)).toHaveText(["Home"]);
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    expect(overflow).toBeLessThanOrEqual(0);

    const menu = page.getByRole("button", { name: "Open menu" });
    for (const [view, heading] of [
      ["All tasks", "All tasks"],
      ["Projects", "Projects"],
      ["Home", "Home"],
      ["My tasks", "My tasks"],
    ]) {
      await menu.click();
      await sidebarLink(page, view).click();
      await expect(viewTitle(page)).toHaveText(heading);
      await expect(views(page)).toBeHidden();
    }
    await tabLinks(page).first().click();
    await expect(viewTitle(page)).toHaveText("Home");

    // Actions work here too.
    await badge(page, "Call the plumber").click();
    await expect(badge(page, "Call the plumber")).toHaveAccessibleName("Priority: High");
    await todoAction(page, "Call the plumber", "My tasks");
    await expect(page.getByText("No todos yet.", { exact: true })).toBeVisible();
    await menu.click();
    await views(page).getByRole("button", { name: "Unstar Home" }).click();
    await page.keyboard.press("Escape");
    await expect(tabs(page)).toHaveCount(0);
  });
});

// Verifier findings on change 06.
test.describe("Everything by keyboard: focus in the shell", () => {
  const focusedControl = (page: Page) =>
    page.evaluate(() => {
      const el = document.activeElement as HTMLElement;
      return el === document.body ? "BODY" : (el.getAttribute("aria-label") ?? el.textContent?.trim() ?? "");
    });

  test("Closing starred tabs by keyboard moves focus to the next tab, then to the add box", async ({ page, request }) => {
    const home = await addProject(request, "Home");
    const errands = await addProject(request, "Errands");
    await request.put(`/stars/${home}`);
    await request.put(`/stars/${errands}`);
    await open(page);
    await tabs(page).getByRole("button", { name: "Unstar Home" }).focus();
    await page.keyboard.press("Enter");
    await expect(tabLinks(page)).toHaveText(["Errands"]);
    await expect(tabs(page).getByRole("button", { name: "Unstar Errands" })).toBeFocused();
    await page.keyboard.press("Enter");
    await expect(tabs(page)).toHaveCount(0);
    await expect(newTitle(page)).toBeFocused();
    await page.waitForTimeout(300);
    expect(await focusedControl(page)).toBe("New todo title");
  });

  test("Closing the last tab on the Projects page moves focus to New project", async ({ page, request }) => {
    const home = await addProject(request, "Home");
    await request.put(`/stars/${home}`);
    await open(page, "projects");
    await tabs(page).getByRole("button", { name: "Unstar Home" }).focus();
    await page.keyboard.press("Enter");
    await expect(tabs(page)).toHaveCount(0);
    await expect(page.getByRole("button", { name: "New project" })).toBeFocused();
  });

  test("A failed Move to keeps focus on the task's actions", async ({ page, request }) => {
    await addProject(request, "Home");
    await addTodo(request, "Buy milk");
    await open(page);
    await page.route("**/todos/*", (route) =>
      route.request().method() === "PATCH" ? route.abort("connectionreset") : route.continue(),
    );
    await item(page, "Buy milk").getByRole("button", { name: "Task actions" }).focus();
    await page.keyboard.press("Enter");
    await page.getByRole("menuitem", { name: "Home" }).focus();
    await page.keyboard.press("Enter");
    await expect(item(page, "Buy milk").getByRole("alert")).toHaveText(/^Not saved: couldn't reach the server\.\s*Retry$/);
    await expect(item(page, "Buy milk").getByRole("button", { name: "Task actions" })).toBeFocused();
    await page.waitForTimeout(300);
    expect(await focusedControl(page)).toBe("Task actions");
  });

  test("A failed Move selected to keeps focus on Move selected to", async ({ page, request }) => {
    await addProject(request, "Home");
    await addTodo(request, "Buy milk");
    await open(page);
    await page.route("**/todos/*", (route) =>
      route.request().method() === "PATCH" ? route.abort("connectionreset") : route.continue(),
    );
    await item(page, "Buy milk").hover();
    await item(page, "Buy milk").getByRole("checkbox", { name: "Select" }).check();
    await page.getByRole("button", { name: "Move selected to" }).focus();
    await page.keyboard.press("Enter");
    await page.getByRole("menuitem", { name: "Home" }).focus();
    await page.keyboard.press("Enter");
    await expect(item(page, "Buy milk").getByRole("alert")).toHaveText(/^Not saved: couldn't reach the server\.\s*Retry$/);
    await expect(page.getByRole("button", { name: "Move selected to" })).toBeFocused();
    await page.waitForTimeout(300);
    expect(await focusedControl(page)).toBe("Move selected to");
    await expect(page.getByText("1 selected", { exact: true })).toBeVisible();
  });

  test("Signing in onto the Projects page focuses New project", async ({ browser }) => {
    const context = await browser.newContext({ storageState: SIGNED_OUT });
    const page = await context.newPage();
    await page.goto("/#/projects");
    await page.getByRole("textbox", { name: "Email" }).fill(OWNER.email);
    await page.getByLabel("Password").fill(OWNER.password);
    await page.getByRole("button", { name: "Sign in" }).focus();
    await page.keyboard.press("Enter");
    await expect(viewTitle(page)).toHaveText("Projects");
    await expect(page.getByRole("button", { name: "New project" })).toBeFocused();
    await page.waitForTimeout(300);
    expect(await focusedControl(page)).toBe("New project");
    await context.close();
  });
});

test.describe("Views in the address (built beyond the spec)", () => {
  test("Back after deleting a project goes back past it", async ({ page, request }) => {
    await open(page);
    await sidebarLink(page, "All tasks").click();
    await expect(viewTitle(page)).toHaveText("All tasks");
    const gone = await addProject(request, "Gone soon");
    await page.reload();
    await sidebarLink(page, "Projects").click();
    await sidebarLink(page, "Gone soon").click();
    await expect(viewTitle(page)).toHaveText("Gone soon");
    await page.getByRole("button", { name: "Delete project" }).click();
    await expect(viewTitle(page)).toHaveText("Projects");
    expect(new URL(page.url()).hash).toBe("#/projects");
    // The deleted project's entry was replaced: Back goes to the Projects
    // page I came from, then on to All tasks and My tasks.
    await page.goBack();
    await expect(viewTitle(page)).toHaveText("Projects");
    expect(new URL(page.url()).hash).toBe("#/projects");
    await page.goBack();
    await expect(viewTitle(page)).toHaveText("All tasks");
    await page.goBack();
    await expect(viewTitle(page)).toHaveText("My tasks");
    expect(new URL(page.url()).hash).not.toBe(`#/projects/${gone}`);
  });

  test("A link to a missing project doesn't trap Back", async ({ page }) => {
    await open(page, "all-tasks");
    await page.goto("/#/projects/999999");
    await expect(viewTitle(page)).toHaveText("Projects");
    expect(new URL(page.url()).hash).toBe("#/projects");
    await page.goBack();
    await expect(viewTitle(page)).toHaveText("All tasks");
  });
});

test.describe("My tasks and All tasks: what My tasks holds", () => {
  test("My tasks says it is the shared list's tasks without a project", async ({ page }) => {
    await open(page);
    await expect(viewTitle(page)).toHaveText("My tasks");
    await expect(page.getByText("Tasks in no project, from everyone who shares this list", { exact: true })).toBeVisible();
  });
});
