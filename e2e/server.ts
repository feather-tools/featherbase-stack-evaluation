import { execFileSync, spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

// Browser tests drive `encore run` in their own infra namespace, so they get
// their own databases and never touch development data.
export const PORT = 8102;
export const BASE_URL = `http://127.0.0.1:${PORT}`;
const NAMESPACE = "e2e";
const STATE_DIR = path.resolve(import.meta.dirname, "..", "node_modules", ".cache", "e2e");
const PID_FILE = path.join(STATE_DIR, "encore.pid");
const LOG_FILE = path.join(STATE_DIR, "encore.log");

async function isUp(): Promise<boolean> {
  try {
    return (await fetch(`${BASE_URL}/todos`)).ok;
  } catch {
    return false;
  }
}

async function waitFor(check: () => Promise<boolean>, what: string) {
  const deadline = Date.now() + 180_000;
  while (Date.now() < deadline) {
    if (await check()) return;
    await new Promise((r) => setTimeout(r, 500));
  }
  throw new Error(`timed out waiting for ${what}; see ${LOG_FILE}`);
}

export async function startServer() {
  if (await isUp()) {
    throw new Error(`port ${PORT} is already serving; stop that server first`);
  }
  fs.mkdirSync(STATE_DIR, { recursive: true });
  try {
    execFileSync("encore", ["namespace", "create", NAMESPACE], { stdio: "ignore" });
  } catch {
    // Already exists.
  }
  const log = fs.openSync(LOG_FILE, "a");
  const child = spawn(
    "encore",
    ["run", "--port", String(PORT), "--namespace", NAMESPACE, "--watch=false", "--browser=never"],
    { detached: true, stdio: ["ignore", log, log] },
  );
  child.unref();
  fs.writeFileSync(PID_FILE, String(child.pid));
  await waitFor(isUp, "encore run to serve");
}

export async function stopServer() {
  if (!fs.existsSync(PID_FILE)) return;
  const pid = Number(fs.readFileSync(PID_FILE, "utf8"));
  fs.rmSync(PID_FILE);
  try {
    process.kill(-pid, "SIGINT");
  } catch {
    // Already gone.
  }
  await waitFor(async () => !(await isUp()), "encore run to stop");
}
