import { defineConfig, devices } from '@playwright/test'

// `bun run screenshots`: captures the UI at phone and desktop widths into
// docs/screenshots/. Kept apart from `bun run test`, so tests never rewrite
// committed files.
export default defineConfig({
	testDir: 'tests/screenshots',
	globalSetup: './tests/e2e/global-setup.ts',
	workers: 1,
	reporter: 'list',
	use: { baseURL: process.env.E2E_BASE_URL },
	projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'] } }]
})
