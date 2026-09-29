import { expect, Page, test } from "@playwright/test";
import { withE2eDatabase } from "./db";
import {
  addProject,
  addTodo,
  allTodos,
  clearAll,
  filterButton,
  item,
  newTitle,
  createProject,
  moveTodo,
  open,
  sidebarLink,
  titles,
  todoAction,
  viewTitle,
} from "./helpers";

test.beforeEach(async ({ request }) => clearAll(request));

const priorityOf = (page: Page, title: string) => item(page, title).getByRole("button", { name: /^Priority: / });

test.describe("Manage projects", () => {
  test("Create a project", async ({ page, request }) => {
    await open(page);
    await createProject(page, "Home");
    await expect(sidebarLink(page, "Home")).toBeVisible();
    await expect(page.getByRole("textbox", { name: "New project title" })).toHaveValue("");
    await page.reload();
    await expect(sidebarLink(page, "Home")).toBeVisible();
    expect((await (await request.get("/projects")).json()).projects.map((p: { title: string }) => p.title)).toEqual([
      "Home",
    ]);
  });

  test("Rename and delete a project", async ({ page, request }) => {
    await addProject(request, "Home");
    await open(page);
    await sidebarLink(page, "Home").click();
    await page.getByRole("button", { name: "Rename project" }).click();
    await page.getByRole("textbox", { name: "Project title", exact: true }).fill("House");
    await page.getByRole("button", { name: "Save project" }).click();
    await expect(sidebarLink(page, "House")).toBeVisible();
    await expect(viewTitle(page)).toHaveText("House");
    await page.getByRole("button", { name: "Delete project" }).click();
    await expect(sidebarLink(page, "House")).toHaveCount(0);
    await expect(viewTitle(page)).toHaveText("Projects");
  });
});

test.describe("Put todos in projects", () => {
  test("Move a todo", async ({ page, request }) => {
    const home = await addProject(request, "Home");
    const errands = await addProject(request, "Errands");
    await addTodo(request, "Buy milk", { projectId: home, done: true, priority: "high" });
    await open(page, "all-tasks");
    const milk = item(page, "Buy milk");
    await expect(milk.locator('[data-part="where"]')).toHaveText("Home");
    await moveTodo(page, "Buy milk", "Errands");
    await expect(milk.locator('[data-part="where"]')).toHaveText("Errands");

    await sidebarLink(page, "Errands").click();
    await expect(titles(page)).toHaveText(["Buy milk"]);
    await expect(priorityOf(page, "Buy milk")).toHaveAccessibleName("Priority: High");
    await expect(milk.getByRole("checkbox", { name: "Done" })).toBeChecked();
    await sidebarLink(page, "Home").click();
    await expect(page.getByText("No todos yet.", { exact: true })).toBeVisible();

    const [saved] = await allTodos(request);
    expect([saved.title, saved.projectId, saved.priority, saved.done]).toEqual(["Buy milk", errands, "high", true]);
  });

  test("Take a todo out of its project", async ({ page, request }) => {
    const home = await addProject(request, "Home");
    await addTodo(request, "Buy milk", { projectId: home });
    await open(page, `projects/${home}`);
    await moveTodo(page, "Buy milk", "My tasks");
    await expect(page.getByText("No todos yet.", { exact: true })).toBeVisible();
    await sidebarLink(page, "My tasks").click();
    await expect(titles(page)).toHaveText(["Buy milk"]);
    expect((await allTodos(request))[0].projectId).toBe(null);
  });

  test("A todo added while a project is chosen goes into it", async ({ page, request }) => {
    const home = await addProject(request, "Home");
    await open(page);
    await sidebarLink(page, "Home").click();
    await newTitle(page).fill("Fix sink");
    await newTitle(page).press("Enter");
    await expect(titles(page)).toHaveText(["Fix sink"]);
    expect((await allTodos(request))[0].projectId).toBe(home);
  });
});

test.describe("View by project", () => {
  test("One project's open work", async ({ page, request }) => {
    const home = await addProject(request, "Home");
    const errands = await addProject(request, "Errands");
    await addTodo(request, "Call mum");
    await addTodo(request, "Fix sink", { projectId: home });
    await addTodo(request, "Buy milk", { projectId: errands });
    await addTodo(request, "Post letter", { projectId: errands, done: true });
    await addTodo(request, "Get stamps", { projectId: errands });
    await open(page);

    await sidebarLink(page, "Errands").click();
    await filterButton(page, "Open").click();
    await expect(titles(page)).toHaveText(["Get stamps", "Buy milk"]);
    await expect(filterButton(page, "All")).toHaveText("All 3");
    await expect(filterButton(page, "Open")).toHaveText("Open 2");
    await expect(filterButton(page, "Done")).toHaveText("Done 1");

    await sidebarLink(page, "My tasks").click();
    await expect(titles(page)).toHaveText(["Call mum"]);
    await expect(filterButton(page, "All")).toHaveText("All 1");

    await sidebarLink(page, "All tasks").click();
    await expect(filterButton(page, "All")).toHaveText("All 5");
    await expect(filterButton(page, "Open")).toHaveText("Open 4");
  });
});

test.describe("Keep projects that still have todos", () => {
  test("Delete a busy project", async ({ page, request }) => {
    const errands = await addProject(request, "Errands");
    await addTodo(request, "Buy milk", { projectId: errands });
    await open(page);
    await sidebarLink(page, "Errands").click();
    await page.getByRole("button", { name: "Delete project" }).click();
    await expect(page.getByRole("alert")).toHaveText("This project still has todos. Move or delete them first.");
    await page.reload();
    await sidebarLink(page, "Errands").click();
    await expect(titles(page)).toHaveText(["Buy milk"]);
    expect((await (await request.get("/projects")).json()).projects).toEqual([{ id: errands, title: "Errands" }]);
  });
});

test.describe("Titles follow clear rules", () => {
  test("A title that's too long", async ({ page, request }) => {
    const tooLong = "a".repeat(201);
    await addTodo(request, "Buy milk");
    await open(page);
    await newTitle(page).fill(tooLong);
    await newTitle(page).press("Enter");
    await expect(page.getByRole("alert")).toHaveText("Titles can be at most 200 characters.");
    await expect(newTitle(page)).toHaveValue(tooLong);

    await todoAction(page, "Buy milk", "Rename");
    const title = page.getByRole("textbox", { name: "Todo title", exact: true });
    await title.fill(tooLong);
    await title.press("Enter");
    await expect(page.getByRole("list", { name: "Todos" }).getByRole("alert")).toHaveText(
      "Titles can be at most 200 characters.",
    );
    await expect(title).toHaveValue(tooLong);
    expect((await allTodos(request)).map((t) => t.title)).toEqual(["Buy milk"]);
  });

  test("Emoji count as characters", async ({ page, request }) => {
    const title = "🍎🥛🍞".repeat(10) + "x".repeat(170);
    expect([...title].length).toBe(200);
    await open(page);
    await newTitle(page).fill(title);
    await newTitle(page).press("Enter");
    await expect(titles(page)).toHaveText([title]);
    expect((await allTodos(request)).map((t) => t.title)).toEqual([title]);
  });

  test("Existing titles that break the rules are listed, not changed", async ({ page, request }) => {
    const long = "Plan the whole year ".repeat(12).trim();
    await withE2eDatabase((db) =>
      db.query("INSERT INTO todos (title) VALUES ($1), ($2), ('Walk dog')", [long, "Buy\nmilk"]),
    );
    const before = await allTodos(request);
    await open(page);
    const toFix = page.getByRole("list", { name: "Titles to fix" }).getByRole("listitem");
    await expect(toFix).toHaveText([
      new RegExp(`^“${long}” is longer than 200 characters\\s*Fix title$`),
      /^“Buy milk” has a line break\s*Fix title$/,
    ]);
    expect(await allTodos(request)).toEqual(before);

    await toFix.nth(1).getByRole("button", { name: "Fix title" }).click();
    const title = page.getByRole("textbox", { name: "Todo title", exact: true });
    await title.fill("Buy milk");
    await title.press("Enter");
    await expect(toFix).toHaveCount(1);
    await page.reload();
    await expect(toFix).toHaveCount(1);
  });
});

// Not asked for by change 04; listed in design.md under "Built beyond the spec".
test.describe("Built beyond the spec", () => {
  test("Choosing Create project twice quickly makes one project (polish)", async ({ page, request }) => {
    await open(page, "projects");
    await page.getByRole("button", { name: "New project" }).click();
    const posts: string[] = [];
    let release!: () => void;
    const held = new Promise<void>((r) => (release = r));
    await page.route("**/projects", async (route) => {
      if (route.request().method() === "POST") {
        posts.push(route.request().postData() ?? "");
        await held;
      }
      await route.continue();
    });
    await page.getByRole("textbox", { name: "New project title" }).fill("Home");
    await page.getByRole("button", { name: "Create project" }).dblclick();
    release();
    await expect(sidebarLink(page, "Home")).toHaveCount(1);
    expect(posts).toHaveLength(1);
    expect((await (await request.get("/projects")).json()).projects.map((p: { title: string }) => p.title)).toEqual([
      "Home",
    ]);
  });
});
