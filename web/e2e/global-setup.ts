import { spawn } from "node:child_process";
import path from "node:path";
import readline from "node:readline";

const SERVER = path.resolve(import.meta.dirname, "../../server");

export default async function globalSetup() {
  const child = spawn("uv", ["run", "python", "scripts/e2e_stack.py"], {
    cwd: SERVER,
    stdio: ["pipe", "pipe", "inherit"],
  });
  const line = await new Promise<string>((resolve, reject) => {
    const rl = readline.createInterface({ input: child.stdout! });
    rl.once("line", resolve);
    child.once("exit", (code) => reject(new Error(`e2e stack exited with ${code}`)));
  });
  const info = JSON.parse(line) as { base_url?: string; error?: string; log?: string; db?: string };
  if (!info.base_url) throw new Error(info.error ?? "e2e stack failed");
  process.env.E2E_BASE_URL = info.base_url;
  process.env.E2E_SERVER_LOG = info.log;
  process.env.E2E_DB = info.db ?? "";
  return async () => {
    child.stdin!.end();
    await new Promise((r) => child.once("exit", r));
  };
}
