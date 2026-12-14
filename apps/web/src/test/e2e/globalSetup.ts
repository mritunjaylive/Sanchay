import type { FullConfig } from '@playwright/test'

/**
 * Warms Vite's module graph and dependency pre-bundler before Test #1's timer starts
 * so cold Windows/CI dev-server startup does not eat into the first test's beforeEach timeout.
 */
export default async function globalSetup(config: FullConfig): Promise<void> {
  const baseURL = config.projects[0]?.use?.baseURL ?? 'http://127.0.0.1:5173'
  for (const entry of ['/', '/src/main.tsx']) {
    try {
      await fetch(`${baseURL}${entry}`, { signal: AbortSignal.timeout(120000) })
    } catch {
      // Best-effort warm-up; individual tests still exercise navigation directly.
    }
  }
}
