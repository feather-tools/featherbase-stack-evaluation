import { APIError } from "encore.dev/api";
import { todo } from "~encore/clients";
import { db } from "./db";
import type { Priority } from "./todo";

// Test helpers. Calls go through `~encore/clients`, so Encore's runtime runs
// (request validation, auth checks, middleware); direct calls skip it.

export async function resetData() {
  await db.exec`DELETE FROM todos`;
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
    create: (p: { title: string; priority?: Priority }) => todo.create(p, opts),
    update: (p: { id: number; title?: string; done?: boolean; priority?: Priority }) => todo.update(p, opts),
    remove: (p: { id: number }) => todo.remove(p, opts),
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
