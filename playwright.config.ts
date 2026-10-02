import { defineConfig, devices } from '@playwright/test'

// Run through `bun run test:e2e`, which starts the server on a free port with its own database.
export default defineConfig({
  testDir: 'e2e',
  timeout: 60_000,
  fullyParallel: false,
  workers: 1,
  reporter: [['list']],
  use: { baseURL: process.env.BASE_URL, trace: 'retain-on-failure', ...devices['Desktop Chrome'] },
})
