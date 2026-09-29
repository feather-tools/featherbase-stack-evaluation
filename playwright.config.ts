import { defineConfig, devices } from '@playwright/test'
import { E2E_PORT } from './tests/e2e/port'

// Run `bun run build` first: the tests drive the production build.
export default defineConfig({
	testDir: 'tests/e2e',
	globalSetup: './tests/e2e/global-setup.ts',
	fullyParallel: false,
	workers: 1,
	reporter: 'list',
	use: { baseURL: `http://localhost:${E2E_PORT}`, trace: 'retain-on-failure' },
	projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'] } }]
})
