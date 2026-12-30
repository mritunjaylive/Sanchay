import { expect, test } from '@playwright/test'
import { clearDatabase, seedAccounts, seedTestUser } from './helpers/seed'

test.describe('Step 4 — Desktop Persistent Collapsible Sidebar', () => {
  test.setTimeout(180000)

  test.beforeEach(async ({ page }) => {
    await page.goto('/', { waitUntil: 'load', timeout: 60000 })
    await clearDatabase(page)
    await seedTestUser(page, { onboarded: true, baseCurrency: 'INR' })
    await seedAccounts(page, [
      { id: 'acc-1', name: 'Primary Bank', openingBalanceMinor: 500000 },
    ])
  })

  test('expands at 1440x900, collapses and persists across reload with zero overflow', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 })
    await page.goto('/transactions', { waitUntil: 'domcontentloaded' })

    const sidebar = page.getByTestId('desktop-sidebar')
    await expect(sidebar).toBeVisible()
    await expect(page.getByRole('button', { name: /open navigation menu/i })).toBeHidden()

    const expandedBox = await sidebar.boundingBox()
    expect(expandedBox?.width).toBeCloseTo(240, 0)

    const overflowExpanded = await page.evaluate(
      () => document.documentElement.scrollWidth > window.innerWidth,
    )
    expect(overflowExpanded).toBe(false)

    // Collapse sidebar and verify width + reload persistence
    await page.getByTestId('sidebar-collapse-toggle').click()
    await page.waitForTimeout(250)

    const collapsedBox = await sidebar.boundingBox()
    expect(collapsedBox?.width).toBeCloseTo(72, 0)

    await page.reload({ waitUntil: 'domcontentloaded' })
    await expect(sidebar).toBeVisible()
    const afterReloadBox = await sidebar.boundingBox()
    expect(afterReloadBox?.width).toBeCloseTo(72, 0)

    const overflowCollapsed = await page.evaluate(
      () => document.documentElement.scrollWidth > window.innerWidth,
    )
    expect(overflowCollapsed).toBe(false)
  })

  test('renders collapsed icon rail at 1024x768, slide-over drawer at 768x1024, and bottom nav at 390x844', async ({ page }) => {
    const sidebar = page.getByTestId('desktop-sidebar')

    // 1024x768: collapsed 72px rail, no hamburger button, Commands icon visible, zero overflow
    await page.setViewportSize({ width: 1024, height: 768 })
    await page.goto('/transactions', { waitUntil: 'domcontentloaded' })
    await expect(sidebar).toBeVisible()
    await expect(page.getByRole('button', { name: /open navigation menu/i })).toBeHidden()
    await expect(page.getByTestId('sidebar-commands-btn')).toBeVisible()
    expect((await sidebar.boundingBox())?.width).toBeCloseTo(72, 0)
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true)

    // 768x1024: rail hidden, hamburger opens slide-over drawer with full nav, zero overflow
    await page.setViewportSize({ width: 768, height: 1024 })
    await page.goto('/transactions', { waitUntil: 'domcontentloaded' })
    await expect(sidebar).toBeHidden()
    const menuBtn = page.getByRole('button', { name: /open navigation menu/i })
    await expect(menuBtn).toBeVisible()
    await menuBtn.click()
    const tabletDrawer = page.getByRole('dialog', { name: /navigation/i })
    await expect(tabletDrawer).toBeVisible()
    await expect(tabletDrawer.getByRole('link', { name: 'Accounts' })).toBeVisible()
    await page.getByRole('button', { name: 'Close', exact: true }).click()
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true)

    // 390x844: hamburger hidden, search icon & avatar sync dot visible, bottom dock has Home/Stats/Add/Accounts/More
    await page.setViewportSize({ width: 390, height: 844 })
    await page.goto('/transactions', { waitUntil: 'domcontentloaded' })
    await expect(sidebar).toBeHidden()
    await expect(menuBtn).toBeHidden()
    await expect(page.getByTestId('header-search-btn')).toBeVisible()
    await expect(page.getByTestId('avatar-sync-dot')).toBeVisible()
    const dock = page.locator('nav[aria-label="Main navigation"]')
    await expect(dock).toBeVisible()
    await expect(dock.getByRole('link', { name: 'Home' })).toBeVisible()
    await expect(dock.getByRole('link', { name: 'Stats' })).toBeVisible()
    await expect(dock.getByRole('link', { name: 'Accounts' })).toBeVisible()
    await page.getByTestId('mobile-dock-more-btn').click()
    const moreSheet = page.getByTestId('mobile-more-sheet')
    await expect(moreSheet).toBeVisible()
    await expect(moreSheet.getByRole('link', { name: 'Budget' })).toBeVisible()
    await expect(moreSheet.getByRole('link', { name: 'People & IOUs' })).toBeVisible()
    await expect(moreSheet.getByRole('link', { name: 'Settings' })).toBeVisible()
    await expect(moreSheet.getByRole('link', { name: 'Daily' })).toBeVisible()
    await expect(moreSheet.getByRole('link', { name: 'Data & Backup' })).toBeVisible()
    await expect(moreSheet.getByRole('link', { name: 'Categories' })).toBeVisible()
    await expect(moreSheet.getByRole('link', { name: 'Recently deleted' })).toBeVisible()
    await expect(moreSheet.getByRole('link', { name: 'Help & Support' })).toBeVisible()
    await page.getByRole('button', { name: 'Close', exact: true }).click()
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true)
  })

  test('tapping Daily in the phone More sheet navigates cleanly on the first tap from /home, /accounts, and /settings', async ({
    page,
  }, testInfo) => {
    test.skip(testInfo.project.name !== 'mobile-chrome', 'Mobile More sheet first-tap test')
    await page.setViewportSize({ width: 390, height: 844 })

    for (const startRoute of ['/home', '/accounts', '/settings']) {
      await page.goto(startRoute, { waitUntil: 'domcontentloaded' })
      await page.getByTestId('mobile-dock-more-btn').click()
      const moreSheet = page.getByTestId('mobile-more-sheet')
      await expect(moreSheet).toBeVisible()

      await moreSheet.getByRole('link', { name: 'Daily' }).click()
      await page.waitForURL('**/transactions')
      await expect(page.getByTestId('daily-sticky-header')).toBeVisible()
      await expect(moreSheet).toBeHidden()

      // Verify no sentinel stayed behind and Back returns straight to startRoute
      await page.goBack()
      await page.waitForURL(`**${startRoute}`)
    }
  })

  test('hides redundant Daily summary strip on xl desktop and shows single profile row in Settings', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1280, height: 800 })
    await page.goto('/transactions', { waitUntil: 'domcontentloaded' })
    await expect(page.getByTestId('daily-summary-strip')).toBeHidden()

    await page.goto('/settings', { waitUntil: 'load', timeout: 60000 })
    await expect(page.getByTestId('settings-section-list')).toBeVisible({ timeout: 30000 })
    await expect(page.getByTestId('settings-nav-profile')).toHaveCount(1)
    await page.getByTestId('settings-nav-profile').click()
    await expect(page.getByTestId('settings-profile-username')).toBeVisible({ timeout: 30000 })
    await expect(page.getByRole('button', { name: /edit profile/i })).toHaveCount(0)

    await page.setViewportSize({ width: 390, height: 844 })
    await page.goto('/transactions', { waitUntil: 'load', timeout: 60000 })
    await expect(page.getByTestId('daily-summary-strip')).toBeVisible()

    await page.goto('/settings', { waitUntil: 'load', timeout: 60000 })
    await expect(page.getByTestId('settings-section-list')).toBeVisible({ timeout: 30000 })
    await expect(page.getByTestId('settings-nav-profile')).toHaveCount(1)
    await page.getByTestId('settings-nav-profile').click()
    await expect(page.getByTestId('settings-mobile-back')).toBeVisible({ timeout: 30000 })
    await expect(page.getByTestId('settings-profile-username')).toBeVisible({ timeout: 30000 })
  })
})
