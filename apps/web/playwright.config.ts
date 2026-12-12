import { defineConfig, devices } from '@playwright/test'

export default defineConfig({
  testDir: './src/test/e2e',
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
    // `pnpm.cmd` only exists on Windows; plain `pnpm` is needed on Linux/macOS (GitHub Actions).
    command: `${process.platform === 'win32' ? 'pnpm.cmd' : 'pnpm'} dev --host 127.0.0.1 --port 5173`,
    url: 'http://127.0.0.1:5173',
    reuseExistingServer: !process.env['CI'],
    timeout: 120000,
    env: {
      ...process.env,
      VITE_EXPOSE_E2E_DB: '1',
    },
  },
})
