import { defineConfig, devices } from "@playwright/test";

// The app is started by e2e/global-setup.ts on a port the OS chooses, with
// its own database; tests read the address from E2E_BASE_URL.
export default defineConfig({
  testDir: "./e2e",
  fullyParallel: false,
  workers: 1,
  timeout: 60_000,
  reporter: [["list"]],
  globalSetup: "./e2e/global-setup.ts",
  expect: { timeout: 10_000 },
  // An Indian browser, as the demo users have no profile settings: phones
  // without a code read as India, times as India Standard Time.
  use: {
    trace: "retain-on-failure",
    actionTimeout: 10_000,
    ...devices["Desktop Chrome"],
    locale: "en-IN",
    timezoneId: "Asia/Kolkata",
  },
});
