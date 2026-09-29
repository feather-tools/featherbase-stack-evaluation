import { defineConfig, devices } from "@playwright/test";
import { BASE_URL } from "./e2e/server";

// One server and one shared list, so tests run one at a time.
export default defineConfig({
  testDir: "./e2e",
  workers: 1,
  fullyParallel: false,
  globalSetup: "./e2e/global-setup.ts",
  globalTeardown: "./e2e/global-teardown.ts",
  use: { baseURL: BASE_URL, trace: "retain-on-failure" },
  projects: [{ name: "chromium", use: { ...devices["Desktop Chrome"] } }],
});
