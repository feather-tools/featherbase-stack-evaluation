import fs from "node:fs";
import path from "node:path";
import { request } from "@playwright/test";
import { withE2eDatabase } from "./db";
import { baseUrl, startServer } from "./server";
import { OWNER, OWNER_STATE } from "./users";

export default async function globalSetup() {
  await startServer();
  // Every run starts from empty tables in the e2e namespace.
  await withE2eDatabase((db) => db.query("TRUNCATE stars, deleted_todo_keys, todos, projects, sessions, users RESTART IDENTITY"));

  const api = await request.newContext({ baseURL: baseUrl() });
  const res = await api.post("/auth/signup", { data: OWNER });
  if (!res.ok()) throw new Error(`signing up the test owner failed: ${res.status()}`);
  fs.mkdirSync(path.dirname(OWNER_STATE), { recursive: true });
  await api.storageState({ path: OWNER_STATE });
  await api.dispose();
}
