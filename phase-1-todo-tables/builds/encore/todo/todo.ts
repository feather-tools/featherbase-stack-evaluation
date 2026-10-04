import { api, APIError, Header } from "encore.dev/api";
import { Max, MatchesRegexp, Min } from "encore.dev/validate";
import { getAuthData } from "~encore/auth";
import { db } from "./db";
import { requireProject } from "./projects";
import { cleanTitle, titleProblem, type TitleRule } from "./titles";

export type Priority = "low" | "normal" | "high";

export interface Todo {
  id: number;
  title: string;
  done: boolean;
  priority: Priority;
  // The project it is in; null for none.
  projectId: number | null;
  // Goes up by one with every change; send it back when changing the todo.
  version: number;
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
  projectId?: number | null;
  // Sending the same key again returns the todo it made instead of adding another.
  key?: Header<"Idempotency-Key">;
}

interface UpdateRequest {
  id: number;
  // The version the change was based on. If the todo has changed since, the
  // change is refused with `aborted` and the todo as it is now. A whole
  // number from 1 to 2147483647 (the column is a 32-bit integer).
  version: number & Min<1> & Max<2147483647>;
  title?: string & MatchesRegexp<"^[^\x00]*$">;
  done?: boolean;
  priority?: Priority;
  // null takes it out of its project.
  projectId?: number | null;
  // Sending a change again with the same key after it was applied returns
  // the todo instead of a conflict.
  key?: Header<"Idempotency-Key">;
}

interface DeleteRequest {
  id: number;
}

interface TitleProblem {
  id: number;
  title: string;
  rule: TitleRule;
}

interface TitleProblemsResponse {
  problems: TitleProblem[];
}

interface TodoRow {
  id: number;
  title: string;
  done: boolean;
  priority: Priority;
  project_id: number | null;
  version: number;
  created_by: string | null;
  updated_by: string | null;
  change_key: string | null;
}

const toTodo = (r: TodoRow): Todo => ({
  id: r.id,
  title: r.title,
  done: r.done,
  priority: r.priority,
  projectId: r.project_id,
  version: r.version,
  createdBy: r.created_by,
  updatedBy: r.updated_by,
});

// Ids are positive integers that fit in a BIGINT column; any other number
// can't name a todo.
function checkId(id: number): number {
  if (!Number.isSafeInteger(id) || id < 1) throw APIError.notFound("todo not found");
  return id;
}

const currentUserId = () => Number(getAuthData()!.userID);

async function findTodo(id: number): Promise<TodoRow | null> {
  return db.queryRow<TodoRow>`
    SELECT t.id, t.title, t.done, t.priority, t.project_id, t.version, t.change_key,
           c.email AS created_by, u.email AS updated_by
    FROM todos t
    LEFT JOIN users c ON c.id = t.created_by
    LEFT JOIN users u ON u.id = t.updated_by
    WHERE t.id = ${id}`;
}

// Lists all todos, newest first.
export const list = api(
  { expose: true, method: "GET", path: "/todos", auth: true },
  async (): Promise<ListResponse> => {
    const rows = await db.queryAll<TodoRow>`
      SELECT t.id, t.title, t.done, t.priority, t.project_id, t.version, t.change_key,
             c.email AS created_by, u.email AS updated_by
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
  async ({ title, priority, projectId, key }: CreateRequest): Promise<Todo> => {
    const me = currentUserId();
    const clean = cleanTitle(title);
    // This key's todo was made and then deleted: don't make it again.
    if (key && (await db.queryRow`SELECT 1 FROM deleted_todo_keys WHERE create_key = ${key}`)) {
      throw APIError.notFound("That todo was deleted.");
    }
    if (projectId != null) await requireProject(projectId);
    const inserted = await db.queryRow<{ id: number }>`
      INSERT INTO todos (title, priority, project_id, created_by, updated_by, create_key)
      VALUES (${clean}, ${priority ?? "normal"}, ${projectId ?? null}, ${me}, ${me}, ${key ?? null})
      ON CONFLICT (create_key) DO NOTHING
      RETURNING id`;
    // No row: this key already made a todo; that is the answer.
    const id =
      inserted?.id ?? (await db.queryRow<{ id: number }>`SELECT id FROM todos WHERE create_key = ${key!}`)?.id;
    const row = id === undefined ? null : await findTodo(id);
    if (!row) throw APIError.notFound("todo not found");
    return toTodo(row);
  },
);

// Renames a todo, marks it done or not done, changes its priority and/or
// moves it into or out of a project, if nobody changed it since `version`.
export const update = api(
  { expose: true, method: "PATCH", path: "/todos/:id", auth: true },
  async ({ id, version, title, done, priority, projectId, key }: UpdateRequest): Promise<Todo> => {
    checkId(id);
    // Encore checks the range; only whole numbers can be a version.
    if (!Number.isInteger(version)) throw APIError.invalidArgument("version must be a whole number");
    const newTitle = title === undefined ? null : cleanTitle(title);
    const moving = projectId !== undefined;
    if (projectId != null) await requireProject(projectId);
    const updated = await db.queryRow<{ id: number }>`
      UPDATE todos
      SET title = COALESCE(${newTitle}, title),
          done = COALESCE(${done ?? null}, done),
          priority = COALESCE(${priority ?? null}, priority),
          project_id = CASE WHEN ${moving} THEN ${projectId ?? null}::bigint ELSE project_id END,
          updated_by = ${currentUserId()},
          version = version + 1,
          change_key = ${key ?? null}
      WHERE id = ${id} AND version = ${version}
      RETURNING id`;
    const row = await findTodo(id);
    if (!row) throw APIError.notFound("todo not found");
    if (!updated && !(key && row.change_key === key)) {
      throw APIError.aborted("Someone else changed this todo since you opened it.").withDetails({
        current: toTodo(row),
      });
    }
    return toTodo(row);
  },
);

// Deletes a todo.
export const remove = api(
  { expose: true, method: "DELETE", path: "/todos/:id", auth: true },
  async ({ id }: DeleteRequest): Promise<void> => {
    // Its add key is kept, so resending that add later isn't a new todo.
    const row = await db.queryRow`
      WITH gone AS (DELETE FROM todos WHERE id = ${checkId(id)} RETURNING id, create_key),
           kept AS (
             INSERT INTO deleted_todo_keys (create_key)
             SELECT create_key FROM gone WHERE create_key IS NOT NULL
             ON CONFLICT DO NOTHING
           )
      SELECT id FROM gone`;
    if (!row) throw APIError.notFound("todo not found");
  },
);

// Todos whose titles break the title rules (from before the rules existed),
// oldest first, for someone to fix. They are never changed automatically.
export const titleProblems = api(
  { expose: true, method: "GET", path: "/todos/title-problems", auth: true },
  async (): Promise<TitleProblemsResponse> => {
    const rows = await db.queryAll<{ id: number; title: string }>`SELECT id, title FROM todos ORDER BY id`;
    const problems: TitleProblem[] = [];
    for (const { id, title } of rows) {
      const rule = titleProblem(title);
      if (rule) problems.push({ id, title, rule });
    }
    return { problems };
  },
);
