import { defineConfig, devices } from '@playwright/test'

// Run `bun run build` first: the tests drive the production build.
// E2E_BASE_URL is set by global-setup.ts, which starts the server on a free port.
export default defineConfig({
	testDir: 'tests/e2e',
	globalSetup: './tests/e2e/global-setup.ts',
	fullyParallel: false,
	workers: 1,
	reporter: 'list',
	use: { baseURL: process.env.E2E_BASE_URL, trace: 'retain-on-failure' },
	projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'] } }]
})
