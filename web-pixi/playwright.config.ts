import { defineConfig } from '@playwright/test';

export default defineConfig({
  testDir: './tests',
  workers: 1,
  use: { baseURL: 'http://localhost:4178', channel: process.env.PLAYWRIGHT_CHANNEL },
  webServer: {
    env: { VITE_CONVEX_URL: process.env.BLINKY_TEST_CONVEX_URL ?? 'http://127.0.0.1:3210' },
    command: 'npm run dev -- --host localhost --port 4178 --strictPort',
    url: 'http://localhost:4178',
  },
});
