import { defineConfig } from 'vitest/config'
import react from '@vitejs/plugin-react'
import path from 'path'

export default defineConfig({
  plugins: [react()],
  test: {
    globals: true,
    environment: 'jsdom',
    setupFiles: ['./src/test/setup.ts'],
    exclude: ['**/node_modules/**', '**/dist/**', 'src/test/e2e/**'],
    coverage: {
      provider: 'v8',
      include: ['src/domain/**', 'src/lib/**', 'src/sync/**'],
      thresholds: {
        lines: 90,
      },
    },
  },
  resolve: {
    alias: [
      { find: '@', replacement: path.resolve(__dirname, './src') },
      { find: '@sanchay/shared/tables', replacement: path.resolve(__dirname, '../../packages/shared/src/tables.ts') },
      { find: '@sanchay/shared/currency', replacement: path.resolve(__dirname, '../../packages/shared/src/currency.ts') },
      { find: '@sanchay/shared', replacement: path.resolve(__dirname, '../../packages/shared/src/index.ts') },
    ],
  },
})
