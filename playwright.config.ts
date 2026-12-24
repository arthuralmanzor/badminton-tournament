import { defineConfig, devices } from '@playwright/test';

export default defineConfig({
  testDir: 'tests/e2e',
  timeout: 120_000,
  reporter: 'list',
  // The backend, on this computer, with an empty database for every run.
  webServer: { command: 'node tests/e2e/backend.mjs', url: 'http://localhost:8787/', timeout: 60_000, gracefulShutdown: { signal: 'SIGTERM', timeout: 5_000 } },
  use: { ...devices['Pixel 7'], trace: 'retain-on-failure', actionTimeout: 5_000 },
});
