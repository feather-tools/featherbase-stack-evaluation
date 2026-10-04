import { APIRequestContext, expect, Page } from "@playwright/test";

// Shared page helpers, finding things by their accessible names.
export const items = (page: Page) => page.getByRole("list", { name: "Todos" }).getByRole("listitem");
export const item = (page: Page, title: string) => items(page).filter({ hasText: title });
// Each item's title, without the "Created by" / "Last changed by" lines.
export const titles = (page: Page) => items(page).locator('[data-part="title"]');
export const filterButton = (page: Page, name: "All" | "Open" | "Done") =>
  page.getByRole("group", { name: "Filter" }).getByRole("button", { name: new RegExp(`^${name}\\b`) });
// A view in the sidebar: "My tasks", "All tasks", "Projects" or a project by name.
export const sidebarLink = (page: Page, name: string) =>
  page.getByRole("navigation", { name: "Views" }).getByRole("link", { name, exact: true });
export const newTitle = (page: Page) => page.getByRole("textbox", { name: "New todo title" });
// The heading of the view the body shows.
export const viewTitle = (page: Page) => page.getByRole("heading", { level: 1 });

// Opens the app at a view (My tasks unless told otherwise) once it has loaded.
export async function open(page: Page, view: "my-tasks" | "all-tasks" | "projects" | `projects/${number}` = "my-tasks") {
  await page.goto(`/#/${view}`);
  await expect(page.getByRole("button", { name: "Account" })).toBeVisible();
  await expect(page.getByText("Loading todos…", { exact: true })).toHaveCount(0);
}

// Chooses an entry in a todo's actions menu ("Rename", "Delete", …).
export async function todoAction(page: Page, title: string, action: string) {
  await item(page, title).getByRole("button", { name: "Task actions" }).click();
  await page.getByRole("menuitem", { name: action, exact: true }).click();
}

// Moves a todo with its actions menu ("My tasks" or a project's name).
export const moveTodo = (page: Page, title: string, to: string) => todoAction(page, title, to);

export async function signOut(page: Page) {
  await page.getByRole("button", { name: "Account" }).click();
  await page.getByRole("menuitem", { name: "Sign out" }).click();
}

// Creates a project on the Projects page.
export async function createProject(page: Page, title: string) {
  await sidebarLink(page, "Projects").click();
  await page.getByRole("button", { name: "New project" }).click();
  const field = page.getByRole("textbox", { name: "New project title" });
  await field.fill(title);
  await field.press("Enter");
}

export interface ApiTodo {
  id: number;
  title: string;
  done: boolean;
  priority: string;
  projectId: number | null;
  version: number;
}

// Empties the shared list and its projects through the API.
export async function clearAll(request: APIRequestContext) {
  const { todos } = await (await request.get("/todos")).json();
  for (const t of todos) await request.delete(`/todos/${t.id}`);
  const { projects } = await (await request.get("/projects")).json();
  for (const p of projects) await request.delete(`/projects/${p.id}`);
}

export async function addProject(request: APIRequestContext, title: string): Promise<number> {
  return (await (await request.post("/projects", { data: { title } })).json()).id;
}

export async function addTodo(
  request: APIRequestContext,
  title: string,
  { projectId = null, done = false, priority = "normal" }: { projectId?: number | null; done?: boolean; priority?: string } = {},
): Promise<ApiTodo> {
  let t: ApiTodo = await (await request.post("/todos", { data: { title, projectId, priority } })).json();
  if (done) t = await (await request.patch(`/todos/${t.id}`, { data: { version: t.version, done: true } })).json();
  return t;
}

export const allTodos = async (request: APIRequestContext): Promise<ApiTodo[]> =>
  (await (await request.get("/todos")).json()).todos;
