import { APIRequestContext, expect, Page } from "@playwright/test";

// Shared page helpers, finding things by their accessible names.
export const items = (page: Page) => page.getByRole("list", { name: "Todos" }).getByRole("listitem");
export const item = (page: Page, title: string) => items(page).filter({ hasText: title });
// Each item's title, without the "Created by" / "Last changed by" lines.
export const titles = (page: Page) => items(page).locator('[data-part="title"]');
export const filterButton = (page: Page, name: "All" | "Open" | "Done") =>
  page.getByRole("group", { name: "Filter" }).getByRole("button", { name: new RegExp(`^${name}\\b`) });
export const projectButton = (page: Page, name: string) =>
  page.getByRole("group", { name: "Project" }).getByRole("button", { name, exact: true });
export const newTitle = (page: Page) => page.getByRole("textbox", { name: "New todo title" });

export async function open(page: Page) {
  await page.goto("/");
  await expect(newTitle(page)).toBeVisible();
  await expect(page.getByText("Loading todos…", { exact: true })).toHaveCount(0);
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
