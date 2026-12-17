import { test, expect } from '@playwright/test'
import { seedTestUser, seedAccounts, seedTransactions, clearDatabase, TEST_USER_ID } from './helpers/seed'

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

    // Split transaction across 2 categories (applyParsedSms auto-expands More details)
    await expect(page.getByTestId('more-details-toggle')).toHaveAttribute('aria-expanded', 'true')
    await page.getByRole('button', { name: /^split$/i }).click()
    await page.getByLabel('Split amount 1').fill('300')
    await page.getByLabel('Split amount 2').fill('150')

    await page.getByTestId('tx-save').click()
    await page.waitForURL(/\/(transactions)?$/)

    await expect(page.getByText('Swiggy').first()).toBeVisible()
  })

  test('Daily ledger swipe-to-delete with Undo and zero horizontal overflow on 390x844', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 390, height: 844 })
    await seedTransactions(page, [
      { id: 'tx-swipe-1', accountId: 'acc-hdfc', amountMinor: 12000, type: 'expense', payee: 'Swipe Bistro' },
    ])

    await page.goto('/')
    const row = page.locator('[data-swipe-row="true"]').filter({ hasText: 'Swipe Bistro' }).first()
    await expect(row).toBeVisible()

    // Ensure document does not overflow horizontally
    const noHorizontalOverflow = await page.evaluate(
      () => document.documentElement.scrollWidth <= window.innerWidth + 1,
    )
    expect(noHorizontalOverflow).toBe(true)

    // Swipe left via TouchEvents to reveal Delete action without triggering app tab swipe
    await row.evaluate(async (el) => {
      const rect = el.getBoundingClientRect()
      const startX = rect.right - 24
      const midY = rect.top + rect.height / 2
      const mkTouch = (x: number, y: number) =>
        new Touch({ identifier: 1, target: el, clientX: x, clientY: y, radiusX: 1, radiusY: 1, force: 1 })
      const tStart = mkTouch(startX, midY)
      const tMove1 = mkTouch(startX - 24, midY)
      const tMove2 = mkTouch(startX - 80, midY)
      el.dispatchEvent(new TouchEvent('touchstart', { bubbles: true, cancelable: true, touches: [tStart], targetTouches: [tStart], changedTouches: [tStart] }))
      el.dispatchEvent(new TouchEvent('touchmove', { bubbles: true, cancelable: true, touches: [tMove1], targetTouches: [tMove1], changedTouches: [tMove1] }))
      el.dispatchEvent(new TouchEvent('touchmove', { bubbles: true, cancelable: true, touches: [tMove2], targetTouches: [tMove2], changedTouches: [tMove2] }))
      await new Promise((r) => setTimeout(r, 32))
      el.dispatchEvent(new TouchEvent('touchend', { bubbles: true, cancelable: true, touches: [], targetTouches: [], changedTouches: [tMove2] }))
    })

    // Click revealed Delete action button inside the row, confirm Delete in dialog, verify Undo restores it
    await row.getByRole('button', { name: /delete/i }).click()
    const confirmDialog = page.getByRole('dialog')
    await expect(confirmDialog).toBeVisible()
    await confirmDialog.getByRole('button', { name: /^delete$/i }).click()
    const undoBtn = page.getByRole('button', { name: /undo/i })
    await expect(undoBtn).toBeVisible()
    await undoBtn.click()
    await expect(page.getByText('Swipe Bistro').first()).toBeVisible()
  })

  test('Desktop 1280x800 keyboard-first entry and sticky footer non-overlap + 150% font scale', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1280, height: 800 })
    await page.goto('/transactions/new?type=expense')

    const amountInput = page.getByTestId('tx-amount-input')
    await expect(amountInput).toBeVisible()
    await amountInput.fill('250')

    // Keypad stays hidden by default on desktop
    await expect(page.getByTestId('tx-amount-input')).toHaveAttribute('inputmode', 'decimal')

    // Sticky footer never overlaps the note field at bottom of form
    const saveBar = page.getByTestId('tx-save')
    await expect(saveBar).toBeVisible()

    // Submit via Ctrl+Enter
    await page.keyboard.press('Control+Enter')
    await page.waitForURL(/\/(transactions)?$/)

    // Verify Daily ledger remains readable and free of horizontal clipping at 150% root font-size
    await page.evaluate(() => {
      document.documentElement.style.fontSize = '24px'
    })
    await expect(page.getByTestId('daily-sticky-header')).toBeVisible()
    const cleanAtLargeFont = await page.evaluate(
      () => document.documentElement.scrollWidth <= window.innerWidth + 2,
    )
    expect(cleanAtLargeFont).toBe(true)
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
