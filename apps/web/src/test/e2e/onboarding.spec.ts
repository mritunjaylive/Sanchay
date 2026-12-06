import { test, expect } from '@playwright/test'
import { seedTestUser, clearDatabase } from './helpers/seed'

test.describe('Onboarding Flow (1-screen fast setup)', () => {
  test.beforeEach(async ({ page }) => {
    await clearDatabase(page)
  })

  test('new user can select currency & language in 1 screen and land on Daily ledger', async ({ page }) => {
    await seedTestUser(page, { onboarded: false })

    await page.goto('/onboarding')
    await expect(page.getByText(/welcome/i).first()).toBeVisible()

    // Select INR / USD currency via Base Currency selector
    const currencySelect = page.getByLabel(/base currency/i)
    await expect(currencySelect).toBeVisible()
    await currencySelect.selectOption('INR')

    // Click single-CTA "Get Started"
    const startBtn = page.getByRole('button', { name: /get started/i })
    await expect(startBtn).toBeVisible()
    await startBtn.click()

    // Redirected to Daily ledger at /
    await page.waitForURL(/\/$/)
    await expect(page.getByTestId('daily-sticky-header')).toBeVisible()

    // Verify default Cash & Bank starter accounts exist
    await page.goto('/accounts')
    await expect(page.getByText('Cash').first()).toBeVisible()
    await expect(page.getByText('Bank').first()).toBeVisible()
  })
})
