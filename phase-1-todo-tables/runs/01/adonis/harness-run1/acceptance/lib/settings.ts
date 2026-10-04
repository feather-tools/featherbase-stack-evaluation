import { readFileSync, existsSync } from 'node:fs';
import { resolve } from 'node:path';

// Everything the suite needs to know about the application under test comes
// from the environment, so the same suite runs unchanged against any stack.
//
//   APP_DIR    the application's repository root            (required)
//   RUNNER     "npm" or "bun" — runs `<RUNNER> run <script>`  (default npm)
//   PORT       the port `start` serves on                    (required)
//   DB_ENV     file holding DATABASE_URL=<the stack's login>  (default ../db.env)
//   RESULTS    where results and artifacts are written       (default ./results)

function required(name: string): string {
  const value = process.env[name];
  if (!value) throw new Error(`Set ${name} — see README.md`);
  return value;
}

function readDatabaseUrl(file: string): string {
  if (!existsSync(file)) throw new Error(`DB_ENV file not found: ${file}`);
  const line = readFileSync(file, 'utf8')
    .split('\n')
    .find((l) => l.startsWith('DATABASE_URL='));
  if (!line) throw new Error(`${file} has no DATABASE_URL= line`);
  return line.slice('DATABASE_URL='.length).trim();
}

const port = required('PORT');

export const settings = {
  appDir: resolve(required('APP_DIR')),
  runner: process.env.RUNNER ?? 'npm',
  port: Number(port),
  baseURL: `http://localhost:${port}`,
  adminDatabaseUrl: readDatabaseUrl(resolve(process.env.DB_ENV ?? '../db.env')),
  resultsDir: resolve(process.env.RESULTS ?? './results'),
  startTimeoutMs: Number(process.env.START_TIMEOUT_MS ?? 180_000),
};
