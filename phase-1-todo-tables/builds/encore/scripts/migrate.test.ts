import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import pg from "pg";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { migrate, migrationFiles, MIGRATIONS_DIR } from "./migrate.ts";

const serverUrl = process.env.DATABASE_URL;
if (!serverUrl) throw new Error("Set DATABASE_URL to a Postgres server where you can create databases.");

const quiet = { log: () => undefined };
const files = migrationFiles();
const LATEST = files[files.length - 1].version;
let dbName: string;
let dbUrl: string;

async function onServer(sql: string) {
  const c = new pg.Client({ connectionString: serverUrl });
  await c.connect();
  try {
    await c.query(sql);
  } finally {
    await c.end();
  }
}

async function query<T extends pg.QueryResultRow>(sql: string, params: unknown[] = []): Promise<T[]> {
  const c = new pg.Client({ connectionString: dbUrl });
  await c.connect();
  try {
    return (await c.query<T>(sql, params)).rows;
  } finally {
    await c.end();
  }
}

beforeEach(async () => {
  dbName = `todo_encore_t_${process.pid}_${Date.now()}`;
  await onServer(`CREATE DATABASE ${dbName}`);
  const url = new URL(serverUrl!);
  url.pathname = `/${dbName}`;
  dbUrl = url.toString();
});

afterEach(async () => {
  await onServer(`DROP DATABASE IF EXISTS ${dbName} WITH (FORCE)`);
});

// A list as people left it before priority: two users, todos done and not,
// one renamed by someone else, one from before accounts, one deleted.
async function populateAtVersion2() {
  await migrate(dbUrl, { target: 2, ...quiet });
  await query(`INSERT INTO users (email, password_hash) VALUES ('me@example.com', 'scrypt$a$b'), ('sam@example.com', 'scrypt$c$d')`);
  await query(`INSERT INTO todos (title, done) VALUES ('Walk dog', true)`);
  await query(`INSERT INTO todos (title, done, created_by, updated_by) VALUES
    ('Buy milk', false, 1, 1), ('Pay rent', true, 1, 2), ('Call mum', false, 2, 2), ('Gone', false, 1, 1)`);
  await query(`UPDATE todos SET title = 'Pay the rent' WHERE title = 'Pay rent'`);
  await query(`DELETE FROM todos WHERE title = 'Gone'`);
}

const snapshot = () =>
  query(`SELECT id, title, done, created_by, updated_by FROM todos ORDER BY id DESC`);

describe("Existing todos become normal", () => {
  it("Upgrade my list", async () => {
    await populateAtVersion2();
    const before = await snapshot();
    await migrate(dbUrl, quiet);
    expect(await snapshot()).toEqual(before);
    expect(await query(`SELECT title, priority FROM todos ORDER BY id DESC`)).toEqual([
      { title: "Call mum", priority: "normal" },
      { title: "Pay the rent", priority: "normal" },
      { title: "Buy milk", priority: "normal" },
      { title: "Walk dog", priority: "normal" },
    ]);
  });
});

describe("Put todos in projects", () => {
  it("Existing todos start without a project", async () => {
    await populateAtVersion2();
    await migrate(dbUrl, { target: 3, ...quiet });
    const before = await snapshot();
    await migrate(dbUrl, quiet);
    expect(await snapshot()).toEqual(before);
    expect(await query(`SELECT title, project_id, version FROM todos ORDER BY id DESC`)).toEqual([
      { title: "Call mum", project_id: null, version: 1 },
      { title: "Pay the rent", project_id: null, version: 1 },
      { title: "Buy milk", project_id: null, version: 1 },
      { title: "Walk dog", project_id: null, version: 1 },
    ]);
  });
});

describe("Upgrades keep existing data", () => {
  it("Upgrade a populated database", async () => {
    await populateAtVersion2();
    const before = await snapshot();
    const first = await migrate(dbUrl, quiet);
    expect(first).toEqual({
      from: 2,
      to: LATEST,
      applied: files.filter((f) => f.version > 2).map((f) => f.name),
    });
    const afterFirst = await query(`SELECT * FROM todos ORDER BY id`);
    const schemaAfterFirst = await query(
      `SELECT table_name, column_name, data_type, is_nullable, column_default FROM information_schema.columns
       WHERE table_schema = 'public' ORDER BY table_name, column_name`,
    );

    const second = await migrate(dbUrl, quiet);
    expect(second).toEqual({ from: LATEST, to: LATEST, applied: [] });
    expect(await query(`SELECT * FROM todos ORDER BY id`)).toEqual(afterFirst);
    expect(
      await query(
        `SELECT table_name, column_name, data_type, is_nullable, column_default FROM information_schema.columns
         WHERE table_schema = 'public' ORDER BY table_name, column_name`,
      ),
    ).toEqual(schemaAfterFirst);
    expect((await snapshot()).length).toBe(before.length);
    expect(await query(`SELECT version::int, dirty FROM schema_migrations`)).toEqual([{ version: LATEST, dirty: false }]);
  });

  it("A failed run can be retried after the cause is fixed", async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "todo-migrations-"));
    for (const f of fs.readdirSync(MIGRATIONS_DIR)) fs.copyFileSync(path.join(MIGRATIONS_DIR, f), path.join(dir, f));
    const broken = `${LATEST + 1}_broken.up.sql`;
    fs.writeFileSync(path.join(dir, broken), "ALTER TABLE todos ADD COLUMN note TEXT;\nSELECT no_such_function();\n");

    await expect(migrate(dbUrl, { dir, ...quiet })).rejects.toThrow(
      new RegExp(`${LATEST + 1}_broken\\.up\\.sql failed and was rolled back; the database is at version ${LATEST}`),
    );
    expect(await query(`SELECT version::int, dirty FROM schema_migrations`)).toEqual([{ version: LATEST, dirty: false }]);
    expect(await query(`SELECT column_name FROM information_schema.columns WHERE table_name = 'todos' AND column_name = 'note'`)).toEqual([]);

    fs.writeFileSync(path.join(dir, broken), "ALTER TABLE todos ADD COLUMN note TEXT;\n");
    expect(await migrate(dbUrl, { dir, ...quiet })).toEqual({ from: LATEST, to: LATEST + 1, applied: [broken] });
    fs.rmSync(dir, { recursive: true });
  });
});
