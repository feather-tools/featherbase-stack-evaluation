import { spawn, spawnSync } from 'node:child_process';
import { openSync, mkdirSync, readFileSync, writeFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import postgres from 'postgres';
import { settings } from './settings';

// The suite owns the application's lifecycle: it creates a disposable
// database, runs the app's own `migrate` and `start` against it, restarts it
// for persistence checks and removes it afterwards. The retained database is
// never touched.

const stateFile = join(settings.resultsDir, 'state.json');

type State = { database: string; databaseUrl: string; pid?: number; starts: number };

export function readState(): State {
  return JSON.parse(readFileSync(stateFile, 'utf8'));
}

function writeState(state: State) {
  mkdirSync(settings.resultsDir, { recursive: true });
  writeFileSync(stateFile, JSON.stringify(state, null, 2));
}

function withDatabase(url: string, database: string): string {
  const u = new URL(url);
  u.pathname = `/${database}`;
  return u.toString();
}

export async function createDisposableDatabase(): Promise<State> {
  const role = new URL(settings.adminDatabaseUrl).username;
  const database = `${role}_t_${Date.now()}`;
  const sql = postgres(settings.adminDatabaseUrl, { max: 1, onnotice: () => {} });
  await sql.unsafe(`CREATE DATABASE "${database}"`);
  await sql.unsafe(`REVOKE CONNECT ON DATABASE "${database}" FROM PUBLIC`);
  await sql.end();
  const state = { database, databaseUrl: withDatabase(settings.adminDatabaseUrl, database), starts: 0 };
  writeState(state);
  return state;
}

export async function dropDisposableDatabase() {
  if (!existsSync(stateFile)) return;
  const { database } = readState();
  if (process.env.KEEP_DB) return;
  const sql = postgres(settings.adminDatabaseUrl, { max: 1, onnotice: () => {} });
  await sql.unsafe(`DROP DATABASE IF EXISTS "${database}" WITH (FORCE)`);
  await sql.end();
}

function appEnv(databaseUrl: string) {
  return { ...process.env, DATABASE_URL: databaseUrl };
}

export function runScript(script: string, databaseUrl: string) {
  const log = join(settings.resultsDir, `${script}.log`);
  const out = openSync(log, 'a');
  const result = spawnSync(settings.runner, ['run', script], {
    cwd: settings.appDir,
    env: appEnv(databaseUrl),
    stdio: ['ignore', out, out],
    timeout: 300_000,
  });
  if (result.status !== 0) {
    throw new Error(`\`${settings.runner} run ${script}\` exited ${result.status} — see ${log}\n${tail(log)}`);
  }
}

function tail(file: string, lines = 30): string {
  try {
    return readFileSync(file, 'utf8').split('\n').slice(-lines).join('\n');
  } catch {
    return '';
  }
}

async function portAnswers(): Promise<boolean> {
  try {
    await fetch(`${settings.baseURL}/api/health`, { signal: AbortSignal.timeout(1_000) });
    return true;
  } catch {
    return false;
  }
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export async function startApp() {
  const state = readState();
  if (await portAnswers()) {
    throw new Error(
      `Something already answers on port ${settings.port}. Stop your own server — the suite starts the app itself.`,
    );
  }
  state.starts += 1;
  const log = join(settings.resultsDir, `start-${state.starts}.log`);
  const out = openSync(log, 'a');
  const child = spawn(settings.runner, ['run', 'start'], {
    cwd: settings.appDir,
    env: appEnv(state.databaseUrl),
    stdio: ['ignore', out, out],
    detached: true,
  });
  child.unref();
  state.pid = child.pid;
  writeState(state);

  let exited: number | null = null;
  child.on('exit', (code) => (exited = code ?? -1));
  const deadline = Date.now() + settings.startTimeoutMs;
  while (Date.now() < deadline) {
    if (exited !== null) {
      throw new Error(`\`${settings.runner} run start\` exited ${exited} before becoming healthy — see ${log}\n${tail(log)}`);
    }
    try {
      const res = await fetch(`${settings.baseURL}/api/health`, { signal: AbortSignal.timeout(2_000) });
      if (res.status === 200) return;
    } catch {
      /* not up yet */
    }
    await sleep(500);
  }
  throw new Error(`GET /api/health did not return 200 within ${settings.startTimeoutMs} ms — see ${log}\n${tail(log)}`);
}

function groupAlive(pid: number): boolean {
  try {
    process.kill(-pid, 0);
    return true;
  } catch {
    return false;
  }
}

// SIGTERM to the whole process group, as a service manager would.
export async function stopApp() {
  const state = readState();
  if (!state.pid) return;
  const pid = state.pid;
  try {
    process.kill(-pid, 'SIGTERM');
  } catch {
    /* already gone */
  }
  for (let i = 0; i < 60 && groupAlive(pid); i++) await sleep(500);
  if (groupAlive(pid)) {
    try {
      process.kill(-pid, 'SIGKILL');
    } catch {
      /* gone */
    }
  }
  // A listener that outlives its process group (e.g. a container) is waited
  // for briefly; if it survives, the next start reports the busy port.
  for (let i = 0; i < 40 && (await portAnswers()); i++) await sleep(500);
  state.pid = undefined;
  writeState(state);
}
