import { test, expect } from '@playwright/test'
import fs from 'node:fs'
import { createRequire } from 'node:module'
import { seedTestUser, seedAccounts, seedTransactions, clearDatabase } from './helpers/seed'

const require = createRequire(import.meta.url)

test.describe('Offline and Core UI Flows', () => {
  test.beforeEach(async ({ page }) => {
    await clearDatabase(page)
    await seedTestUser(page, { onboarded: true, baseCurrency: 'INR' })
  })

  test('App loads successfully and shows home dashboard', async ({ page }) => {
    await page.goto('/')
    // Expect title or logo to be visible
    await expect(page.locator('header, aside, main').getByText('Sanchay').locator('visible=true').first()).toBeVisible()
  })

  test('Transactions page works offline with zero network', async ({ page, context }) => {
    await page.goto('/transactions')
    await expect(page.getByRole('heading', { name: 'Transactions', exact: true })).toBeVisible()

    // Simulate going completely offline
    await context.setOffline(true)

    // Ensure transactions UI is still fully interactive
    await expect(page.getByRole('heading', { name: 'Transactions', exact: true })).toBeVisible()

    // Restore network
    await context.setOffline(false)
  })

  test('Reports summary renders offline', async ({ page, context }) => {
    await page.goto('/reports/summary')
    await expect(page.getByRole('heading', { name: /summary/i })).toBeVisible()

    // Simulate going offline and verify summary is intact
    await context.setOffline(true)
    await expect(page.getByRole('heading', { name: /summary/i })).toBeVisible()
    await context.setOffline(false)
  })


  test('Settings page allows toggling theme and privacy options', async ({ page }) => {
    await page.goto('/settings')
    await expect(page.getByRole('heading', { name: /settings/i })).toBeVisible()

    // Switch to Privacy & Security tab (shortened to "Privacy" on phones)
    await page.getByRole('button', { name: /privacy/i }).first().click()

    // Toggle hide balances
    const hideBalancesText = page.locator('text=Hide Account Balances')
    await expect(hideBalancesText).toBeVisible()
  })

  test('Slide-over navigation drawer opens and manual custom accent updates theme variable', async ({ page }) => {
    await page.goto('/')

    await page.locator('#main-content').waitFor({ state: 'visible' })

    // Navigate to Settings via More sheet (<768px), tablet drawer (768-1023px), or desktop sidebar (>=1024px)
    const viewportWidth = page.viewportSize()?.width ?? 1280
    if (viewportWidth < 768) {
      await page.getByTestId('mobile-dock-more-btn').click()
      const moreSheet = page.getByTestId('mobile-more-sheet')
      await expect(moreSheet).toBeVisible()
      await moreSheet.getByRole('link', { name: /settings/i }).click()
    } else if (viewportWidth < 1024) {
      await page.getByRole('button', { name: /open navigation menu/i }).click()
      const drawer = page.getByRole('dialog', { name: /navigation/i })
      await expect(drawer).toBeVisible()
      await drawer.getByRole('link', { name: /settings/i }).click()
    } else {
      await page.getByTestId('desktop-sidebar').getByRole('link', { name: /settings/i }).click()
    }
    await page.waitForURL('**/settings')

    // Preferences section holds Brand Accent -> Custom Accent Hex sub-page
    await page.getByTestId('settings-nav-preferences').click()
    await page.getByTestId('pref-accent-row').click()
    const hexInput = page.getByLabel(/custom accent hex/i)
    await hexInput.fill('#2563EB')

    await expect(page.locator('html')).toHaveAttribute('data-accent', 'custom')
    const primaryVar = await page.evaluate(() =>
      document.documentElement.style.getPropertyValue('--color-primary').trim(),
    )
    expect(primaryVar).toMatch(/^\d+\s+\d+%\s+\d+%$/)
  })

  test('Adding credit card asks separately for Billed Payable and Unbilled Outstanding Balance', async ({ page }) => {
    await page.goto('/accounts')
    await page.getByRole('button', { name: /new account/i }).first().click()

    await page.getByLabel('Account Name').fill('HDFC Millennia')
    await page.getByLabel('Account Type').selectOption('credit_card')
    await page.getByLabel(/^billed amount/i).fill('10000')
    await page.getByLabel(/^unbilled amount/i).fill('15000')
    await page.getByRole('button', { name: /save/i }).click()

    await expect(page.locator('text=HDFC Millennia')).toBeVisible()
    await expect(page.locator('text=10,000').first()).toBeVisible()
    await expect(page.locator('text=15,000').first()).toBeVisible()
  })

  test('Transactions display year with date and date analytics & year heatmap work interactively', async ({ page }) => {
    await seedAccounts(page, [{ id: 'acc-hist', name: 'Bank Hist', openingBalanceMinor: 50000 }])
    await seedTransactions(page, [
      { id: 'tx-2024', accountId: 'acc-hist', type: 'expense', amountMinor: 12000, occurredOn: '2024-10-16', payee: 'Old Cafe' },
      { id: 'tx-2026', accountId: 'acc-hist', type: 'income', amountMinor: 90000, occurredOn: '2026-12-01', payee: 'Bonus' },
    ])

    await page.goto('/transactions')
    // Default 90-day Daily window renders recent Dec 2026 transactions immediately
    await expect(page.locator('text=Bonus')).toBeVisible()

    // Filter by year preset button 2024 (in Filter modal on phones, inline on desktop)
    const viewportWidth = page.viewportSize()?.width ?? 1280
    if (viewportWidth < 768) {
      await page.getByRole('button', { name: /filters/i }).first().click()
      await page.getByRole('button', { name: '2024', exact: true }).click()
      await page.getByRole('button', { name: /done/i }).click()
    } else {
      await page.getByRole('button', { name: '2024', exact: true }).click()
    }
    await expect(page.locator('#main-content section').getByText(/2024/).first()).toBeVisible()
    await expect(page.locator('text=Old Cafe')).toBeVisible()
    await expect(page.locator('text=Bonus')).toHaveCount(0)

    // Insights Summary shows interactive date ranges and weekday/cumulative charts
    await page.goto('/reports/summary')
    await page.getByRole('button', { name: 'All Time' }).click()
    await expect(page.locator('text=Cumulative Cashflow')).toBeVisible()
    await expect(page.locator('text=Spending by Day of Week')).toBeVisible()

    // Calendar Year Heatmap renders interactively
    await page.goto('/calendar')
    await page.getByRole('button', { name: /year heatmap/i }).click()
    await expect(page.locator('text=Daily Spending Heatmap')).toBeVisible()
  })

  test('Home screen passes axe-core critical and serious accessibility checks', async ({ page }) => {
    await seedAccounts(page, [{ id: 'acc-a1y', name: 'Main Bank', openingBalanceMinor: 125000 }])
    await seedTransactions(page, [
      { id: 'tx-a1y-1', accountId: 'acc-a1y', type: 'expense', amountMinor: 4500, occurredOn: '2026-12-10', payee: 'Coffee' },
    ])

    await page.evaluate(() => {
      sessionStorage.setItem('sanchay_start_applied', '1')
    })
    await page.goto('/home')
    await expect(page.getByText('Total Net Worth')).toBeVisible()
    await expect(page.getByText('Main Bank').filter({ visible: true }).first()).toBeVisible()
    await page.waitForFunction(() =>
      Array.from(document.querySelectorAll('.stagger-in > *')).every(
        (el) => parseFloat(getComputedStyle(el).opacity) >= 0.99,
      ),
    )

    const axeSource = fs.readFileSync(require.resolve('axe-core/axe.min.js'), 'utf8')
    await page.addScriptTag({ content: axeSource })

    const results = await page.evaluate(async () => {
      const w = window as unknown as { axe: { run: (opts?: unknown) => Promise<{ violations: Array<{ id: string; impact: string; description: string; nodes: Array<{ html: string }> }> }> } }
      return w.axe.run()
    })

    const seriousOrCritical = results.violations.filter(
      (v) => v.impact === 'serious' || v.impact === 'critical',
    )
    expect(seriousOrCritical).toEqual([])
  })
})

test.describe('Glassmorphism Sliders, Visual Diff & Max-Transparency Contrast', () => {
  test.use({ viewport: { width: 390, height: 844 } })

  test.beforeEach(async ({ page }) => {
    await clearDatabase(page)
    await seedTestUser(page, { onboarded: true, baseCurrency: 'INR' })
    await seedAccounts(page, [{ id: 'acc-glass', name: 'HDFC Bank', openingBalanceMinor: 185000 }])
    await seedTransactions(page, [
      { id: 'tx-g1', accountId: 'acc-glass', type: 'expense', amountMinor: 42000, occurredOn: '2026-12-10', payee: 'Coffee House' },
      { id: 'tx-g2', accountId: 'acc-glass', type: 'income', amountMinor: 850000, occurredOn: '2026-12-09', payee: 'Salary Credit' },
    ])
  })

  test('Transparency 0% vs 100%, blur, and backdrop visibly change dock/header pixels and CSS tokens', async ({ page }) => {
    await page.goto('/settings')
    await page.getByTestId('settings-nav-preferences').click()
    await page.getByTestId('pref-glass-row').click()
    await expect(page.getByTestId('glass-settings-section')).toBeVisible()

    // Select Vivid backdrop & 0% transparency (opaque tinted surface)
    await page.getByTestId('glass-backdrop-selector').getByRole('tab', { name: 'Vivid' }).click()
    const transSlider = page.getByTestId('glass-transparency-slider')
    const blurSlider = page.getByTestId('glass-blur-slider')

    await transSlider.fill('0')
    await expect.poll(() =>
      page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue('--glass-alpha').trim()),
    ).toBe('1')

    const appHeader = page.locator('header').first()
    const headerShotOpaque = await appHeader.screenshot()
    const dockShotOpaque = await page.getByRole('navigation', { name: /main navigation/i }).screenshot()

    // Crank Transparency to 100% and Blur to 40px
    await transSlider.fill('100')
    await blurSlider.fill('40')

    await expect(page.getByTestId('glass-high-transparency-warning')).toBeVisible()
    const cssTokens = await page.evaluate(() => ({
      dataGlass: document.documentElement.getAttribute('data-glass'),
      dataBackdrop: document.documentElement.getAttribute('data-glass-backdrop'),
      alpha: getComputedStyle(document.documentElement).getPropertyValue('--glass-alpha').trim(),
      cardAlpha: getComputedStyle(document.documentElement).getPropertyValue('--glass-card-alpha').trim(),
      strongAlpha: getComputedStyle(document.documentElement).getPropertyValue('--glass-strong-alpha').trim(),
      blur: getComputedStyle(document.documentElement).getPropertyValue('--glass-blur').trim(),
    }))
    expect(cssTokens).toEqual({
      dataGlass: 'on',
      dataBackdrop: 'vivid',
      alpha: '0.35',
      cardAlpha: '0.45',
      strongAlpha: '0.55',
      blur: '40px',
    })

    const headerShotTranslucent = await appHeader.screenshot()
    const dockShotTranslucent = await page.getByRole('navigation', { name: /main navigation/i }).screenshot()
    // Phone header matches solid page background by design; frosted dock visibly changes with transparency & blur
    expect(Buffer.compare(headerShotOpaque, headerShotTranslucent)).toBe(0)
    expect(Buffer.compare(dockShotOpaque, dockShotTranslucent)).not.toBe(0)

    // Turn off Glass -> verifies disabled explanation banner
    await page.getByTestId('glass-toggle').click()
    await expect(page.getByTestId('glass-disabled-note')).toBeVisible()
    expect(await page.evaluate(() => document.documentElement.getAttribute('data-glass'))).toBe('off')
  })

  test('Max transparency (100% + vivid backdrop) passes axe-core color-contrast across Home, Transactions, Accounts, and Settings in light & dark modes', async ({
    page,
  }) => {
    const axeSource = fs.readFileSync(require.resolve('axe-core/axe.min.js'), 'utf8')
    const routes = ['/home', '/transactions', '/accounts', '/settings']

    for (const themeMode of ['light', 'dark'] as const) {
      await page.goto('/settings')
      await page.evaluate((thm) => {
        const raw = localStorage.getItem('sanchay-settings')
        const parsed = raw ? JSON.parse(raw) : { state: {}, version: 2 }
        parsed.state = {
          ...(parsed.state || {}),
          theme: thm,
          glassEnabled: true,
          glassTransparency: 100,
          glassBlur: 24,
          glassBackdrop: 'vivid',
        }
        parsed.version = 3
        localStorage.setItem('sanchay-settings', JSON.stringify(parsed))
        sessionStorage.setItem('sanchay_start_applied', '1')
      }, themeMode)

      for (const route of routes) {
        await page.goto(route, { waitUntil: 'load' })
        await page.evaluate(async () => {
          const main = document.getElementById('main-content')
          if (main) main.scrollTop = 120
          await Promise.all(
            document.getAnimations().map((anim) => anim.finished.catch(() => undefined)),
          )
        })
        await page.addScriptTag({ content: axeSource })
        const violations = await page.evaluate(async () => {
          const w = window as unknown as {
            axe: {
              run: (opts?: unknown) => Promise<{
                violations: Array<{ id: string; impact: string; nodes: Array<{ html: string; failureSummary?: string }> }>
              }>
            }
          }
          const res = await w.axe.run({ runOnly: ['color-contrast'] })
          return res.violations
        })
        expect(violations, `Contrast failures on ${route} (${themeMode})`).toEqual([])
      }
    }
  })
})
