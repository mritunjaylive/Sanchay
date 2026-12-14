import { defineConfig, devices } from '@playwright/test'

export default defineConfig({
  testDir: './src/test/e2e',
  globalSetup: './src/test/e2e/globalSetup.ts',
  fullyParallel: false,
  timeout: 90000,
  expect: {
    timeout: 20000,
  },
  forbidOnly: !!process.env['CI'],
  retries: process.env['CI'] ? 2 : 0,
  workers: 1,
  reporter: process.env['CI'] ? [['list'], ['html', { open: 'never' }]] : 'html',
  use: {
    baseURL: 'http://127.0.0.1:5173',
    navigationTimeout: 45000,
    actionTimeout: 25000,
    trace: 'on-first-retry',
  },
  projects: [
    {
      name: 'chromium',
      use: { ...devices['Desktop Chrome'] },
    },
    {
      name: 'mobile-chrome',
      use: { ...devices['Pixel 7'] },
    },
  ],
  webServer: {
    // Invoke Vite directly via Node so Windows doesn't spawn `pnpm.cmd` -> `cmd.exe` wrappers that hang/orphan under Playwright.
    command: 'node node_modules/vite/bin/vite.js --host 127.0.0.1 --port 5173',
    url: 'http://127.0.0.1:5173',
    reuseExistingServer: !process.env['CI'],
    timeout: 180000,
    env: {
      ...process.env,
      VITE_EXPOSE_E2E_DB: '1',
    },
  },
})
