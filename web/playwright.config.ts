import { defineConfig, devices } from '@playwright/test';

export default defineConfig({
  testDir: './e2e',
  outputDir: '../docs/temp/playwright',
  // 并行 worker 抢占资源时，登录 + 多次导航的用例可能超过默认 30s，放宽到 60s；
  // reload 后查询链在负载下可能超过默认 5s，expect 同步放宽到 10s。
  timeout: 60_000,
  expect: { timeout: 10_000 },
  use: { baseURL: 'http://127.0.0.1:5173', trace: 'retain-on-failure' },
  projects: [
    {
      name: 'chromium',
      use: { ...devices['Desktop Chrome'], channel: process.env.PLAYWRIGHT_CHANNEL },
    },
  ],
  // UI contract tests intercept API calls. Real backend verification uses the
  // separately guarded test-database fixture, never the shared development DB.
  webServer: {
    command: 'pnpm dev',
    url: 'http://127.0.0.1:5173',
    reuseExistingServer: !process.env.CI,
  },
});
