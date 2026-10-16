import { defineConfig } from '@playwright/test';
import { settings } from './lib/settings';

// One app process and one disposable database are shared by every test, and
// the restart checks stop that process, so everything runs serially.
export default defineConfig({
  testDir: './tests',
  fullyParallel: false,
  workers: 1,
  retries: 0,
  timeout: 60_000,
  expect: { timeout: 10_000 },
  globalSetup: './lib/global-setup.ts',
  globalTeardown: './lib/global-teardown.ts',
  reporter: [['list'], ['json', { outputFile: `${settings.resultsDir}/results.json` }]],
  outputDir: `${settings.resultsDir}/artifacts`,
  use: {
    baseURL: settings.baseURL,
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
  },
  projects: [
    { name: 'api', testMatch: /api\.spec\.ts/ },
    { name: 'browser', testMatch: /browser\.spec\.ts/, dependencies: ['api'] },
    { name: 'restart', testMatch: /restart\.spec\.ts/, dependencies: ['browser'] },
  ],
});
