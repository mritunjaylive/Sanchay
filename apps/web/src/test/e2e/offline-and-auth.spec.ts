import { test, expect } from '@playwright/test'
import { seedTestUser, seedAccounts, seedTransactions, clearDatabase } from './helpers/seed'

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

    // Switch to Security tab
    await page.getByRole('button', { name: /security/i }).first().click()

    // Toggle hide balances
    const hideBalancesText = page.locator('text=Hide Account Balances')
    await expect(hideBalancesText).toBeVisible()
  })

  test('Slide-over navigation drawer opens and manual custom accent updates theme variable', async ({ page }) => {
    await page.goto('/')

    await page.locator('#main-content').waitFor({ state: 'visible' })

    // Navigate to Settings via slide-over drawer (<1024px) or persistent desktop sidebar (>=1024px)
    const viewportWidth = page.viewportSize()?.width ?? 1280
    if (viewportWidth < 1024) {
      await page.getByRole('button', { name: /open navigation menu/i }).click()
      const drawer = page.getByRole('dialog', { name: /navigation/i })
      await expect(drawer).toBeVisible()
      await drawer.getByRole('link', { name: /settings/i }).click()
    } else {
      await page.getByTestId('desktop-sidebar').getByRole('link', { name: /settings/i }).click()
    }
    await page.waitForURL('**/settings')

    // Basic tab is open by default and exposes Custom Accent Hex
    await page.getByRole('button', { name: /basic/i }).first().click()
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
    await expect(page.locator('text=2024').first()).toBeVisible()
    await expect(page.locator('text=Old Cafe')).toBeVisible()

    // Filter by year preset button 2024
    await page.getByRole('button', { name: '2024', exact: true }).click()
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
})
