import { expect, type APIRequestContext } from '@playwright/test';

// Thin helpers over the fixed HTTP contract. Ids are opaque: compared, never
// constructed.

export type Todo = { id: unknown; title: string };

export const unique = () => Math.random().toString(36).slice(2, 8);

export async function createTodo(api: APIRequestContext, title: string): Promise<Todo> {
  const res = await api.post('/api/todos', { data: { title } });
  expect(res.status(), `POST /api/todos → 201`).toBe(201);
  const body = await res.json();
  expect(body, 'created Todo has an id').toHaveProperty('id');
  expect(body.title).toBe(title);
  return body;
}

export async function listTodos(api: APIRequestContext): Promise<Todo[]> {
  const res = await api.get('/api/todos');
  expect(res.status(), 'GET /api/todos → 200').toBe(200);
  const body = await res.json();
  expect(Array.isArray(body), 'GET /api/todos returns a JSON array').toBe(true);
  return body;
}

export const idPath = (id: unknown) => `/api/todos/${encodeURIComponent(String(id))}`;

export async function readTodo(api: APIRequestContext, id: unknown) {
  return api.get(idPath(id));
}

export function byId(todos: Todo[], id: unknown): Todo | undefined {
  return todos.find((t) => String(t.id) === String(id));
}

// List order is not specified in change 01, so comparisons sort by id.
export const sorted = (todos: Todo[]) => [...todos].sort((a, b) => String(a.id).localeCompare(String(b.id)));
