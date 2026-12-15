/**
 * Repeatable desktop Chrome 4x CPU-throttled benchmark runner for Sanchay.
 * Usage: node scripts/perf-bench.mjs [--label="Step X"]
 */
import { spawn } from 'node:child_process'
import { rmSync } from 'node:fs'
import { createRequire } from 'node:module'

const require = createRequire(new URL('../apps/web/package.json', import.meta.url))
const { chromium } = require('@playwright/test')

const PORT = 4175
const BASE_URL = `http://127.0.0.1:${PORT}`
const labelArg = process.argv.find((a) => a.startsWith('--label='))?.slice(8) ?? 'Run'

async function waitForServer(url, timeoutMs = 45000) {
  const start = Date.now()
  while (Date.now() - start < timeoutMs) {
    try {
      const res = await fetch(url)
      if (res.ok) return
    } catch {
      // retry
    }
    await new Promise((r) => setTimeout(r, 400))
  }
  throw new Error(`Timed out waiting for ${url}`)
}

async function run() {
  // Build once with VITE_PERF_LOG=1 & VITE_ENABLE_PERF_SEED=1 into a temp dist-perf dir via preview
  console.log(`[perf-bench] Building preview bundle with perf flags...`)
  await new Promise((resolve, reject) => {
    const build = spawn(
      process.execPath,
      [
        'node_modules/vite/bin/vite.js',
        'build',
        '--outDir',
        'dist-perf',
        '--emptyOutDir',
      ],
      {
        cwd: 'apps/web',
        env: {
          ...process.env,
          VITE_PERF_LOG: '1',
          VITE_ENABLE_PERF_SEED: '1',
          VITE_EXPOSE_E2E_DB: '1',
        },
        stdio: 'inherit',
      },
    )
    build.on('exit', (code) =>
      code === 0 ? resolve() : reject(new Error(`vite build failed with code ${code}`)),
    )
  })

  const server = spawn(
    process.execPath,
    [
      'node_modules/vite/bin/vite.js',
      'preview',
      '--outDir',
      'dist-perf',
      '--host',
      '127.0.0.1',
      '--port',
      String(PORT),
      '--strictPort',
    ],
    {
      cwd: 'apps/web',
      env: process.env,
      stdio: 'pipe',
    },
  )

  try {
    await waitForServer(BASE_URL)
    const browser = await chromium.launch({ headless: true })
    const context = await browser.newContext({ viewport: { width: 1280, height: 800 } })
    const page = await context.newPage()

    // Apply 4x CPU throttling via Chrome DevTools Protocol
    const cdp = await context.newCDPSession(page)
    await cdp.send('Emulation.setCPUThrottlingRate', { rate: 4 })

    await page.goto(BASE_URL, { waitUntil: 'domcontentloaded' })
    await page.waitForFunction(() => Boolean(window.__SANCHAY_PERF__), null, { timeout: 30000 })

    console.log(`[perf-bench] Seeding 6,500 transactions (3 years, 8 accounts, 25 categories)...`)
    const seedSummary = await page.evaluate(() => window.__SANCHAY_PERF__.seed6500({ count: 6500 }))

    // Prevent startScreen='daily' from immediately redirecting away from /home on cold load
    await page.evaluate(() => sessionStorage.setItem('sanchay_start_applied', '1'))

    // Cold load onto /home with 4x CPU throttle
    await page.goto(`${BASE_URL}/home`, { waitUntil: 'domcontentloaded' })
    try {
      await page.waitForFunction(
        () => Boolean(window.__SANCHAY_PERF_METRICS__?.measures?.['sanchay:home-first-render']?.length),
        null,
        { timeout: 60000 },
      )
    } catch (e) {
      console.error('[perf-bench] Debug URL:', page.url(), 'metrics:', await page.evaluate(() => window.__SANCHAY_PERF_METRICS__))
      throw e
    }
    // Wait briefly for idle stabilization
    await page.waitForTimeout(300)

    const homeCold = await page.evaluate(() => {
      const m = window.__SANCHAY_PERF_METRICS__
      return {
        homeFirstRenderMs: m.measures['sanchay:home-first-render']?.[0] ?? null,
        homeMountToDataMs: m.measures['sanchay:home-mount-to-data']?.[0] ?? null,
        txQueriesCount: m.txQueriesCount,
        txFullTableReads: m.txFullTableReads,
      }
    })

    // Reset counters and run 5-screen SPA navigation: Home -> Transactions -> Accounts -> Summary -> Budgets
    await page.evaluate(() => window.__SANCHAY_PERF_METRICS__.reset())

    const clickNav = async (href) => {
      await page.locator(`a[href="${href}"]`).first().click()
    }

    await clickNav('/transactions')
    await page.waitForFunction(
      () => Boolean(window.__SANCHAY_PERF_METRICS__?.measures?.['sanchay:txlist-ready']?.length),
      null,
      { timeout: 60000 },
    )
    await page.waitForTimeout(150)

    await clickNav('/accounts')
    await page.waitForLoadState('networkidle').catch(() => {})
    await page.waitForTimeout(300)

    await clickNav('/reports/summary')
    await page.waitForFunction(
      () => Boolean(window.__SANCHAY_PERF_METRICS__?.measures?.['sanchay:summary-ready']?.length),
      null,
      { timeout: 60000 },
    )
    await page.waitForTimeout(150)

    await clickNav('/budgets')
    await page.waitForTimeout(300)

    await clickNav('/home')
    await page.waitForFunction(
      () => Boolean(window.__SANCHAY_PERF_METRICS__?.measures?.['sanchay:home-mount-to-data']?.length),
      null,
      { timeout: 60000 },
    )
    await page.waitForTimeout(150)

    const navMetrics = await page.evaluate(() => {
      const m = window.__SANCHAY_PERF_METRICS__
      return {
        homeNavMs: m.measures['sanchay:home-mount-to-data']?.[0] ?? null,
        txListReadyMs: m.measures['sanchay:txlist-ready']?.[0] ?? null,
        summaryReadyMs: m.measures['sanchay:summary-ready']?.[0] ?? null,
        txQueriesCount5Screens: m.txQueriesCount,
        txFullTableReads5Screens: m.txFullTableReads,
      }
    })

    console.log(`[perf-bench] Benchmarking 500-row sync pull page with 5,000-row outbox...`)
    const pullBench = await page.evaluate(() =>
      window.__SANCHAY_PERF__.benchmarkPullPageWithOutbox(500, 5000),
    )

    const output = {
      label: labelArg,
      seedSummary,
      homeCold,
      navMetrics,
      pullBench,
    }
    console.log(JSON.stringify(output, null, 2))
    await browser.close()
  } finally {
    try {
      server.kill('SIGKILL')
    } catch {
      // ignore
    }
    try {
      rmSync('apps/web/dist-perf', { recursive: true, force: true })
    } catch {
      // ignore
    }
  }
}

run().catch((err) => {
  console.error(err)
  process.exit(1)
})
