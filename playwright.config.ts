import { defineConfig, devices } from '@playwright/test';

export default defineConfig({
  testDir: 'tests/e2e',
  timeout: 120_000,
  reporter: 'list',
  use: { ...devices['Pixel 7'], trace: 'retain-on-failure', actionTimeout: 5_000 },
});
