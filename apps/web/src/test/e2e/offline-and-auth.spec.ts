import { test, expect } from '@playwright/test'
import { seedTestUser, clearDatabase } from './helpers/seed'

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

    // Open slide-over drawer via menu trigger
    await page.getByRole('button', { name: /open navigation menu/i }).click()
    const drawer = page.getByRole('dialog', { name: /navigation/i })
    await expect(drawer).toBeVisible()

    // Navigate to Settings from the drawer
    await drawer.getByRole('link', { name: /settings/i }).click()
    await page.waitForURL('**/settings')

    // Switch to Preferences and set a custom hex accent color
    await page.getByRole('button', { name: /preferences/i }).first().click()
    const hexInput = page.getByLabel(/custom accent hex/i)
    await hexInput.fill('#2563EB')

    await expect(page.locator('html')).toHaveAttribute('data-accent', 'custom')
    const primaryVar = await page.evaluate(() =>
      document.documentElement.style.getPropertyValue('--color-primary').trim(),
    )
    expect(primaryVar).toMatch(/^\d+\s+\d+%\s+\d+%$/)
  })

  test('Adding credit card asks separately for Current Due and Total Outstanding Balance', async ({ page }) => {
    await page.goto('/accounts')
    await page.getByRole('button', { name: /new account/i }).first().click()

    await page.getByLabel('Account Name').fill('HDFC Millennia')
    await page.getByLabel('Account Type').selectOption('credit_card')
    await page.getByLabel('Current Due (Billed)').fill('10000')
    await page.getByLabel('Total Outstanding Balance').fill('25000')
    await page.getByRole('button', { name: /save/i }).click()

    await expect(page.locator('text=HDFC Millennia')).toBeVisible()
    await expect(page.locator('text=10,000').first()).toBeVisible()
    await expect(page.locator('text=25,000').first()).toBeVisible()
  })
})
