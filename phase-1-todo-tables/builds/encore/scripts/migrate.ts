// Applies todo/migrations/*.up.sql to the database in DATABASE_URL.
//
// Encore applies migrations itself under `encore run`, `encore test` and on
// Encore Cloud, but its self-hosted image doesn't, and it has no migrate
// command. This runner uses Encore's own migration files and Encore's own
// bookkeeping table, `schema_migrations (version, dirty)` (golang-migrate's
// format), so both agree on a database's version. Each file runs in its own
// transaction together with its version bump: a failure leaves the database
// at the previous version, and running again after the fix just works.
import fs from "node:fs";
import path from "node:path";
import pg from "pg";

export const MIGRATIONS_DIR = path.resolve(import.meta.dirname, "..", "todo", "migrations");
const LOCK_KEY = "todo-encore migrate";

export interface Migration {
  version: number;
  name: string;
  sql: string;
}

export function migrationFiles(dir = MIGRATIONS_DIR): Migration[] {
  return fs
    .readdirSync(dir)
    .filter((f) => /^\d+_.*\.up\.sql$/.test(f))
    .map((name) => ({
      version: Number(name.split("_")[0]),
      name,
      sql: fs.readFileSync(path.join(dir, name), "utf8"),
    }))
    .sort((a, b) => a.version - b.version);
}

export interface MigrateResult {
  from: number;
  to: number;
  applied: string[];
}

// Brings the database up to `target` (default: the newest file).
export async function migrate(
  databaseUrl: string,
  { dir = MIGRATIONS_DIR, target = Infinity, log = console.log } = {},
): Promise<MigrateResult> {
  const client = new pg.Client({ connectionString: databaseUrl });
  await client.connect();
  try {
    await client.query("SELECT pg_advisory_lock(hashtext($1))", [LOCK_KEY]);
    await client.query(
      "CREATE TABLE IF NOT EXISTS schema_migrations (version BIGINT NOT NULL PRIMARY KEY, dirty BOOLEAN NOT NULL)",
    );
    const { rows } = await client.query<{ version: string; dirty: boolean }>(
      "SELECT version, dirty FROM schema_migrations ORDER BY version DESC LIMIT 1",
    );
    if (rows[0]?.dirty) {
      throw new Error(
        `schema_migrations marks version ${rows[0].version} as dirty: another tool failed part-way. ` +
          "Check the schema by hand, then set dirty = false.",
      );
    }
    const from = Number(rows[0]?.version ?? 0);
    const pending = migrationFiles(dir).filter((m) => m.version > from && m.version <= target);
    const applied: string[] = [];
    for (const m of pending) {
      try {
        await client.query("BEGIN");
        await client.query(m.sql);
        await client.query("DELETE FROM schema_migrations");
        await client.query("INSERT INTO schema_migrations (version, dirty) VALUES ($1, false)", [m.version]);
        await client.query("COMMIT");
      } catch (err) {
        await client.query("ROLLBACK");
        const at = applied.length ? pending[applied.length - 1].version : from;
        throw new Error(`${m.name} failed and was rolled back; the database is at version ${at}: ${(err as Error).message}`);
      }
      applied.push(m.name);
      log(`applied ${m.name}`);
    }
    const to = pending.length ? pending[pending.length - 1].version : from;
    log(applied.length ? `now at version ${to}` : `up to date at version ${to}; nothing to do`);
    return { from, to, applied };
  } finally {
    await client.end();
  }
}

if (process.argv[1] === import.meta.filename) {
  const url = process.env.DATABASE_URL;
  if (!url) {
    console.error("Set DATABASE_URL to the database to migrate.");
    process.exit(2);
  }
  try {
    await migrate(url);
  } catch (err) {
    console.error(`migration failed: ${(err as Error).message}`);
    process.exit(1);
  }
}
