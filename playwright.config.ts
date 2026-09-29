import { defineConfig, devices } from "@playwright/test";
import { baseUrl, freePort } from "./e2e/server";

// Pick the server's port once, in the main process; workers inherit it.
process.env.E2E_PORT ??= String(await freePort());

// One server and one shared list, so tests run one at a time.
export default defineConfig({
  testDir: "./e2e",
  workers: 1,
  fullyParallel: false,
  globalSetup: "./e2e/global-setup.ts",
  globalTeardown: "./e2e/global-teardown.ts",
  use: { baseURL: baseUrl(), trace: "retain-on-failure" },
  projects: [{ name: "chromium", use: { ...devices["Desktop Chrome"] } }],
});
