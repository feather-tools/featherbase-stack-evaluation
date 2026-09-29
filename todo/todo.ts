import { api, APIError } from "encore.dev/api";
import { SQLDatabase } from "encore.dev/storage/sqldb";
import { MatchesRegexp } from "encore.dev/validate";

const db = new SQLDatabase("todo", { migrations: "./migrations" });

export interface Todo {
  id: number;
  title: string;
  done: boolean;
}

interface ListResponse {
  todos: Todo[];
}

// Titles must be storable by Postgres, so NUL characters are rejected with
// invalid_argument before the handler runs. (Encore only applies the rule
// when it is written inline on the field, not through a type alias.)
interface CreateRequest {
  title: string & MatchesRegexp<"^[^\x00]*$">;
}

interface UpdateRequest {
  id: number;
  title?: string & MatchesRegexp<"^[^\x00]*$">;
  done?: boolean;
}

interface DeleteRequest {
  id: number;
}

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

// Lists all todos, newest first.
export const list = api(
  { expose: true, method: "GET", path: "/todos" },
  async (): Promise<ListResponse> => {
    const todos = await db.queryAll<Todo>`
      SELECT id, title, done FROM todos ORDER BY id DESC`;
    return { todos };
  },
);

// Adds a todo.
export const create = api(
  { expose: true, method: "POST", path: "/todos" },
  async ({ title }: CreateRequest): Promise<Todo> => {
    const row = await db.queryRow<Todo>`
      INSERT INTO todos (title) VALUES (${cleanTitle(title)})
      RETURNING id, title, done`;
    return row!;
  },
);

// Renames a todo and/or marks it done or not done.
export const update = api(
  { expose: true, method: "PATCH", path: "/todos/:id" },
  async ({ id, title, done }: UpdateRequest): Promise<Todo> => {
    const newTitle = title === undefined ? null : cleanTitle(title);
    const row = await db.queryRow<Todo>`
      UPDATE todos
      SET title = COALESCE(${newTitle}, title),
          done = COALESCE(${done ?? null}, done)
      WHERE id = ${checkId(id)}
      RETURNING id, title, done`;
    if (!row) throw APIError.notFound("todo not found");
    return row;
  },
);

// Deletes a todo.
export const remove = api(
  { expose: true, method: "DELETE", path: "/todos/:id" },
  async ({ id }: DeleteRequest): Promise<void> => {
    const row = await db.queryRow`DELETE FROM todos WHERE id = ${checkId(id)} RETURNING id`;
    if (!row) throw APIError.notFound("todo not found");
  },
);
