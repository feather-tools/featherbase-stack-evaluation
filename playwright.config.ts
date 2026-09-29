import { defineConfig, devices } from '@playwright/test'

// Run `bun run build` first: the tests drive the production build.
export default defineConfig({
	testDir: 'tests/e2e',
	globalSetup: './tests/e2e/global-setup.ts',
	fullyParallel: false,
	workers: 1,
	reporter: 'list',
	use: { baseURL: 'http://localhost:8113', trace: 'retain-on-failure' },
	projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'] } }]
})
