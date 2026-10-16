import { defineConfig, devices } from '@playwright/test'

// Run through `bun run test:e2e`, which starts the server on a free port with its own database.
// The setup project signs each person in once (sign-in is rate-limited) and saves their session.
export default defineConfig({
  testDir: 'e2e',
  timeout: 60_000,
  fullyParallel: false,
  workers: 1,
  reporter: [['list']],
  use: { baseURL: process.env.BASE_URL, trace: 'retain-on-failure', ...devices['Desktop Chrome'] },
  projects: [
    { name: 'sign-in', testMatch: /sign-in\.setup\.ts/ },
    { name: 'slices', dependencies: ['sign-in'], use: { storageState: 'e2e/.auth/siraj.json' } },
  ],
})
