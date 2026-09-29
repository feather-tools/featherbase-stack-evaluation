import { api, APIError } from "encore.dev/api";
import { MatchesRegexp } from "encore.dev/validate";
import { getAuthData } from "~encore/auth";
import { db } from "./db";

export type Priority = "low" | "normal" | "high";

export interface Todo {
  id: number;
  title: string;
  done: boolean;
  priority: Priority;
  // Emails; null for todos from before accounts.
  createdBy: string | null;
  updatedBy: string | null;
}

interface ListResponse {
  todos: Todo[];
}

// Titles must be storable by Postgres, so NUL characters are rejected with
// invalid_argument before the handler runs. (Encore only applies the rule
// when it is written inline on the field, not through a type alias.)
interface CreateRequest {
  title: string & MatchesRegexp<"^[^\x00]*$">;
  // Normal when left out.
  priority?: Priority;
}

interface UpdateRequest {
  id: number;
  title?: string & MatchesRegexp<"^[^\x00]*$">;
  done?: boolean;
  priority?: Priority;
}

interface DeleteRequest {
  id: number;
}

interface TodoRow {
  id: number;
  title: string;
  done: boolean;
  priority: Priority;
  created_by: string | null;
  updated_by: string | null;
}

const toTodo = (r: TodoRow): Todo => ({
  id: r.id,
  title: r.title,
  done: r.done,
  priority: r.priority,
  createdBy: r.created_by,
  updatedBy: r.updated_by,
});

// Whitespace at either end is removed; a title with nothing left isn't saved.
function cleanTitle(title: string): string {
  const trimmed = title.trim();
  if (trimmed === "") throw APIError.invalidArgument("title can't be blank");
  return trimmed;
}

// Ids are positive integers that fit in a BIGINT column; any other number
// can't name a todo.
function checkId(id: number): number {
  if (!Number.isSafeInteger(id) || id < 1) throw APIError.notFound("todo not found");
  return id;
}

const currentUserId = () => Number(getAuthData()!.userID);

// Lists all todos, newest first.
export const list = api(
  { expose: true, method: "GET", path: "/todos", auth: true },
  async (): Promise<ListResponse> => {
    const rows = await db.queryAll<TodoRow>`
      SELECT t.id, t.title, t.done, t.priority, c.email AS created_by, u.email AS updated_by
      FROM todos t
      LEFT JOIN users c ON c.id = t.created_by
      LEFT JOIN users u ON u.id = t.updated_by
      ORDER BY t.id DESC`;
    return { todos: rows.map(toTodo) };
  },
);

// Adds a todo; the person adding it is its creator and last changer.
export const create = api(
  { expose: true, method: "POST", path: "/todos", auth: true },
  async ({ title, priority }: CreateRequest): Promise<Todo> => {
    const me = currentUserId();
    const row = await db.queryRow<TodoRow>`
      WITH t AS (
        INSERT INTO todos (title, priority, created_by, updated_by)
        VALUES (${cleanTitle(title)}, ${priority ?? "normal"}, ${me}, ${me})
        RETURNING id, title, done, priority
      )
      SELECT t.id, t.title, t.done, t.priority, u.email AS created_by, u.email AS updated_by
      FROM t, users u WHERE u.id = ${me}`;
    return toTodo(row!);
  },
);

// Renames a todo, marks it done or not done, and/or changes its priority.
export const update = api(
  { expose: true, method: "PATCH", path: "/todos/:id", auth: true },
  async ({ id, title, done, priority }: UpdateRequest): Promise<Todo> => {
    const newTitle = title === undefined ? null : cleanTitle(title);
    const row = await db.queryRow<TodoRow>`
      WITH t AS (
        UPDATE todos
        SET title = COALESCE(${newTitle}, title),
            done = COALESCE(${done ?? null}, done),
            priority = COALESCE(${priority ?? null}, priority),
            updated_by = ${currentUserId()}
        WHERE id = ${checkId(id)}
        RETURNING id, title, done, priority, created_by, updated_by
      )
      SELECT t.id, t.title, t.done, t.priority, c.email AS created_by, u.email AS updated_by
      FROM t
      LEFT JOIN users c ON c.id = t.created_by
      LEFT JOIN users u ON u.id = t.updated_by`;
    if (!row) throw APIError.notFound("todo not found");
    return toTodo(row);
  },
);

// Deletes a todo.
export const remove = api(
  { expose: true, method: "DELETE", path: "/todos/:id", auth: true },
  async ({ id }: DeleteRequest): Promise<void> => {
    const row = await db.queryRow`DELETE FROM todos WHERE id = ${checkId(id)} RETURNING id`;
    if (!row) throw APIError.notFound("todo not found");
  },
);
