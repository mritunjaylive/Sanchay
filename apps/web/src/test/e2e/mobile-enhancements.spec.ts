import { test, expect } from '@playwright/test'
import { seedTestUser, seedAccounts, clearDatabase, TEST_USER_ID } from './helpers/seed'

test.describe('Mobile Enhancements & Split / SMS Flows', () => {
  test.use({ viewport: { width: 390, height: 844 } })

  test.beforeEach(async ({ page }) => {
    await clearDatabase(page)
    await seedTestUser(page, { onboarded: true, baseCurrency: 'INR' })
    await seedAccounts(page, [
      { id: 'acc-hdfc', name: 'HDFC *1234', openingBalanceMinor: 500_000 },
    ])

    // Seed two expense categories directly via __SANCHAY_DB__
    await page.goto('/')
    await page.evaluate(
      async ({ userId }) => {
        const now = new Date().toISOString()
        const win = window as unknown as {
          __SANCHAY_DB__?: {
            categories: { bulkPut: (rows: unknown[]) => Promise<void> }
          }
        }
        await win.__SANCHAY_DB__?.categories.bulkPut([
          {
            id: 'cat-food',
            userId,
            name: 'Groceries',
            kind: 'expense',
            parentId: null,
            icon: 'shopping-cart',
            color: '#10b981',
            sortOrder: 0,
            systemKey: null,
            archivedAt: null,
            createdAt: now,
            updatedAt: now,
            deletedAt: null,
            serverSeq: null,
            version: 1,
          },
          {
            id: 'cat-home',
            userId,
            name: 'Household',
            kind: 'expense',
            parentId: null,
            icon: 'home',
            color: '#3b82f6',
            sortOrder: 1,
            systemKey: null,
            archivedAt: null,
            createdAt: now,
            updatedAt: now,
            deletedAt: null,
            serverSeq: null,
            version: 1,
          },
        ])
      },
      { userId: TEST_USER_ID },
    )
  })

  test('parses SMS via Paste SMS modal, creates a split transaction, and renders virtualized list on mobile', async ({
    page,
  }) => {
    await page.goto('/transactions/new?type=expense')

    // Built-in keypad starts collapsed (native decimal keyboard), expands on demand
    await expect(page.getByTestId('tx-amount-input')).toHaveAttribute('inputmode', 'decimal')
    await page.getByRole('button', { name: /show keypad/i }).click()
    await expect(page.getByTestId('tx-amount-input')).toHaveAttribute('inputmode', 'none')

    // Paste SMS / UPI modal fallback
    await page.getByRole('button', { name: /paste sms/i }).click()
    await page
      .getByPlaceholder(/Amt Sent Rs\.450\.50/i)
      .fill('Amt Sent Rs.450.00 From HDFC Bank A/C *1234 To Swiggy On 03-12-26')
    await page.getByRole('button', { name: /parse & fill/i }).click()

    await expect(page.getByTestId('tx-amount-input')).toHaveValue('450.00')
    await expect(page.getByLabel(/payee/i)).toHaveValue('Swiggy')

    // Split transaction across 2 categories
    await page.getByRole('button', { name: /^split$/i }).click()
    await page.getByLabel('Split amount 1').fill('300')
    await page.getByLabel('Split amount 2').fill('150')

    await page.getByTestId('tx-save').click()
    await page.waitForURL('**/transactions')

    await expect(page.getByText('Swiggy').first()).toBeVisible()
  })

  test('typing into Add Account modal input keeps focus across keystrokes on mobile', async ({
    page,
  }) => {
    await page.goto('/accounts')
    await page.getByRole('button', { name: /new account/i }).first().click()

    const accountNameInput = page.getByLabel(/account name/i)
    await expect(accountNameInput).toBeVisible()
    await accountNameInput.click()
    await expect(accountNameInput).toBeFocused()

    // Simulate mobile character-by-character typing and verify focus never drops after 1st char
    await accountNameInput.pressSequentially('HDFC Salary', { delay: 40 })
    await expect(accountNameInput).toBeFocused()
    await expect(accountNameInput).toHaveValue('HDFC Salary')

    await page.getByRole('button', { name: /^save$/i }).click()
    await expect(page.getByText('HDFC Salary').first()).toBeVisible()
  })
})
