import { execFileSync } from "node:child_process";
import pg from "pg";
import { NAMESPACE } from "./server";

// A superuser connection to the e2e namespace's database, for setting up data
// the app can't create (todos from before accounts) and for breaking things
// on purpose. Never the development or real database.
export async function e2eDatabase(): Promise<pg.Client> {
  const uri = execFileSync(
    "encore",
    ["db", "conn-uri", "todo", "--namespace", NAMESPACE, "--superuser"],
    { encoding: "utf8" },
  ).trim();
  const client = new pg.Client({ connectionString: uri });
  await client.connect();
  return client;
}

export async function withE2eDatabase<T>(fn: (db: pg.Client) => Promise<T>): Promise<T> {
  const db = await e2eDatabase();
  try {
    return await fn(db);
  } finally {
    await db.end();
  }
}
