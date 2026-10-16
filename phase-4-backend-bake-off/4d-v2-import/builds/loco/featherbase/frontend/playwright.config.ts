import { defineConfig } from "@playwright/test";

// Run through ../scripts/e2e.sh, which starts the server on a free port
// with a throwaway database and sets E2E_BASE_URL.
export default defineConfig({
  testDir: "e2e",
  fullyParallel: false,
  workers: 1,
  timeout: 60_000,
  expect: { timeout: 10_000 },
  reporter: [["list"]],
  use: {
    baseURL: process.env.E2E_BASE_URL,
    trace: "retain-on-failure",
  },
});
