import { defineConfig } from '@playwright/test'

const port = 8799

export default defineConfig({
  testDir: 'e2e',
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  workers: process.env.CI ? 4 : 6,
  timeout: 20_000,
  reporter: process.env.CI ? [['github'], ['list']] : 'list',
  use: {
    baseURL: `http://127.0.0.1:${port}`,
    viewport: { width: 1360, height: 820 },
    permissions: ['clipboard-read', 'clipboard-write'],
    actionTimeout: 5_000,
    trace: 'retain-on-failure',
  },
  // The built site and the real server, on an empty database in memory
  webServer: {
    command: 'bun run build && bun e2e/server.ts',
    url: `http://127.0.0.1:${port}/healthz`,
    env: { PORT: String(port) },
    reuseExistingServer: false,
  },
})
