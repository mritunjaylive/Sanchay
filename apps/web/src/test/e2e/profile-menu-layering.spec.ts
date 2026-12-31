import { expect, test } from '@playwright/test'
import { clearDatabase, seedAccounts, seedTestUser } from './helpers/seed'

test.describe('UserProfileMenu portal layering above sticky headers', () => {
  test.beforeEach(async ({ page }) => {
    await clearDatabase(page)
    await seedTestUser(page, { onboarded: true, baseCurrency: 'INR' })
    await seedAccounts(page, [{ id: 'acc-layer', name: 'Main Bank', openingBalanceMinor: 500000 }])
  })

  test('renders open menu above sticky headers on Daily, Stats, Budgets, Bills, Goals, and Loans', async ({
    page,
  }) => {
    const routes = [
      '/transactions',
      '/reports/summary',
      '/budgets',
      '/bills',
      '/goals',
      '/loans',
    ]

    for (const route of routes) {
      await page.goto(route, { waitUntil: 'load' })
      await page.locator('#main-content').waitFor({ state: 'visible' })

      const trigger = page.getByRole('button', { name: /user profile/i }).first()
      await trigger.click()

      const dropdown = page.getByTestId('avatar-menu-dropdown')
      await expect(dropdown).toBeVisible()

      // Every corner & row (especially name/username at top and sign out at bottom) must sit above sticky headers
      const hitCheck = await page.evaluate(() => {
        const menu = document.querySelector('[data-testid="avatar-menu-dropdown"]') as HTMLElement | null
        const profileBtn = document.querySelector('[data-testid="avatar-menu-profile-btn"]') as HTMLElement | null
        const signOutBtn = document.querySelector('[data-testid="avatar-menu-signout-btn"]') as HTMLElement | null
        if (!menu || !profileBtn || !signOutBtn) {
          return { ok: false, reason: 'missing elements' }
        }
        const checkPoint = (el: HTMLElement) => {
          const r = el.getBoundingClientRect()
          const cx = r.left + r.width / 2
          const cy = r.top + r.height / 2
          const hit = document.elementFromPoint(cx, cy)
          return Boolean(hit && (menu === hit || menu.contains(hit)))
        }
        return {
          ok: checkPoint(profileBtn) && checkPoint(signOutBtn),
          profileOnTop: checkPoint(profileBtn),
          signOutOnTop: checkPoint(signOutBtn),
          parentIsBody: menu.parentElement === document.body,
        }
      })

      expect(hitCheck, `Profile menu covered on ${route}: ${JSON.stringify(hitCheck)}`).toEqual({
        ok: true,
        profileOnTop: true,
        signOutOnTop: true,
        parentIsBody: true,
      })

      await page.keyboard.press('Escape')
      await expect(dropdown).toBeHidden()
    }
  })
})
