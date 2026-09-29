import { APIError } from "encore.dev/api";
import { todo } from "~encore/clients";
import { db } from "./db";
import type { Priority } from "./todo";

// Test helpers. Calls go through `~encore/clients`, so Encore's runtime runs
// (request validation, auth checks, middleware); direct calls skip it.

async function versionOf(id: number): Promise<number> {
  return (await db.queryRow<{ version: number }>`SELECT version FROM todos WHERE id = ${id}`)?.version ?? 1;
}

export async function resetData() {
  await db.exec`DELETE FROM todos`;
  await db.exec`DELETE FROM deleted_todo_keys`;
  await db.exec`DELETE FROM projects`;
  await db.exec`DELETE FROM sessions`;
  await db.exec`DELETE FROM users`;
}

let counter = 0;

// Signs up a new person and returns a todo client acting as them.
export async function signUp(email = `person${++counter}@example.com`, password = "correct horse") {
  const { user, session } = await todo.signup({ email, password });
  const authData = { userID: String(user.id), email: user.email, sessionHash: "test" };
  const opts = { authData };
  return {
    user,
    session,
    list: () => todo.list(opts),
    create: (p: { title: string; priority?: Priority; projectId?: number | null; key?: string }) =>
      todo.create(p, opts),
    // Sends the todo's current version unless the test gives one.
    update: async (p: {
      id: number;
      version?: number;
      title?: string;
      done?: boolean;
      priority?: Priority;
      projectId?: number | null;
      key?: string;
    }) => todo.update({ ...p, version: p.version ?? (await versionOf(p.id)) }, opts),
    remove: (p: { id: number }) => todo.remove(p, opts),
    titleProblems: () => todo.titleProblems(opts),
    listProjects: () => todo.listProjects(opts),
    createProject: (p: { title: string; key?: string }) => todo.createProject(p, opts),
    renameProject: (p: { id: number; title: string }) => todo.renameProject(p, opts),
    deleteProject: (p: { id: number }) => todo.deleteProject(p, opts),
    listStars: () => todo.listStars(opts),
    star: (projectId: number) => todo.star({ projectId }, opts),
    unstar: (projectId: number) => todo.unstar({ projectId }, opts),
  };
}

export async function errorOf(p: Promise<unknown>): Promise<APIError> {
  try {
    await p;
  } catch (err) {
    if (err instanceof APIError) return err;
    throw err;
  }
  throw new Error("expected the call to fail");
}
