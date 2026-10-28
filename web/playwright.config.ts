import { defineConfig, devices } from '@playwright/test';

export default defineConfig({
  testDir: './e2e',
  use: { baseURL: 'http://127.0.0.1:5173', trace: 'retain-on-failure' },
  projects: [
    {
      name: 'chromium',
      use: { ...devices['Desktop Chrome'], channel: process.env.PLAYWRIGHT_CHANNEL },
    },
  ],
  webServer: [
    {
      command: 'pnpm --dir ../server build && pnpm --dir ../server start',
      url: 'http://127.0.0.1:3000/api/health/live',
      reuseExistingServer: false,
      timeout: 120000,
    },
    { command: 'pnpm dev', url: 'http://127.0.0.1:5173', reuseExistingServer: false },
  ],
});
