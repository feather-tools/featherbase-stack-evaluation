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

// The Docker container holding the e2e namespace's Postgres, for stopping
// and starting the database on purpose. Encore names it after the
// namespace's id (`sqldb-<app>-e2e-<namespace id>`); the app id in
// .encore/manifest.json isn't reliable (the daemon remembers apps by folder).
function e2eContainer(): string {
  const namespaces: { id: string; name: string }[] = JSON.parse(
    execFileSync("encore", ["namespace", "list", "--output=json"], { encoding: "utf8" }),
  );
  const id = namespaces.find((n) => n.name === NAMESPACE)?.id;
  const names = execFileSync("docker", ["ps", "-a", "--format", "{{.Names}}"], { encoding: "utf8" })
    .split("\n")
    .filter((n) => id && n.startsWith("sqldb-") && n.endsWith(`-${NAMESPACE}-${id}`));
  if (names.length !== 1) throw new Error(`expected one e2e database container, found: ${names.join(", ")}`);
  return names[0];
}

export const stopE2eDatabase = () => execFileSync("docker", ["stop", e2eContainer()], { stdio: "ignore" });
export const startE2eDatabase = () => execFileSync("docker", ["start", e2eContainer()], { stdio: "ignore" });
