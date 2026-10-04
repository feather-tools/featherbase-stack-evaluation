// Starts the production image against the database in DATABASE_URL.
//
// Encore's self-hosted image reads its infrastructure config from the file
// in ENCORE_INFRA_CONFIG_PATH. This writes that file from DATABASE_URL (the
// password stays out of it: the config names the DB_PASSWORD environment
// variable, which only the `docker run` child gets), mounts it, and serves
// on API_PORT (default 8102). It never migrates: run `npm run migrate` first.
import { execFileSync, spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { IMAGE } from "./image.ts";

const databaseUrl = process.env.DATABASE_URL;
if (!databaseUrl) {
  console.error("Set DATABASE_URL to the database to serve.");
  process.exit(2);
}
const port = Number(process.env.API_PORT ?? 8102);
const bind = process.env.BIND_ADDRESS ?? "127.0.0.1";

try {
  execFileSync("docker", ["image", "inspect", IMAGE], { stdio: "ignore" });
} catch {
  console.error(`No image ${IMAGE}; run \`npm run build:prod\` first.`);
  process.exit(2);
}

const url = new URL(databaseUrl);
// Inside the container, the host's own Postgres is host.docker.internal.
const local = ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname);
const host = `${local ? "host.docker.internal" : url.hostname}:${url.port || 5432}`;

const config = {
  metadata: {
    app_id: "todo-encore",
    env_name: "production",
    env_type: "production",
    cloud: "self-hosted",
    base_url: `http://localhost:${port}`,
  },
  sql_servers: [
    {
      host,
      databases: {
        todo: {
          name: decodeURIComponent(url.pathname.slice(1)),
          username: decodeURIComponent(url.username),
          password: { $env: "DB_PASSWORD" },
        },
      },
    },
  ],
  // What this image serves: every service and the gateway.
  hosted_services: ["todo", "web"],
  hosted_gateways: ["api-gateway"],
  cors: {},
};

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "todo-encore-"));
const configFile = path.join(dir, "infra.config.json");
fs.writeFileSync(configFile, JSON.stringify(config, null, 2), { mode: 0o600 });

const name = `todo-encore-${port}`;
const child = spawn(
  "docker",
  [
    "run", "--rm", "--name", name,
    "--add-host", "host.docker.internal:host-gateway",
    "-p", `${bind}:${port}:8080`,
    "-e", "DB_PASSWORD",
    "-e", "ENCORE_INFRA_CONFIG_PATH=/config/infra.config.json",
    "-v", `${configFile}:/config/infra.config.json:ro`,
    IMAGE,
  ],
  { stdio: "inherit", env: { ...process.env, DB_PASSWORD: decodeURIComponent(url.password) } },
);
console.log(`serving ${IMAGE} on http://${bind === "0.0.0.0" ? "localhost" : bind}:${port}`);

const stop = () => {
  try {
    execFileSync("docker", ["stop", name], { stdio: "ignore" });
  } catch {
    // Already stopped.
  }
};
process.on("SIGINT", stop);
process.on("SIGTERM", stop);
child.on("exit", (code) => {
  fs.rmSync(dir, { recursive: true, force: true });
  process.exit(code ?? 0);
});
