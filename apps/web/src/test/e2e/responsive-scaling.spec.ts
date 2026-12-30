import { test, expect } from '@playwright/test'
import {
  clearDatabase,
  seedAccounts,
  seedTestUser,
  seedTransactions,
  TEST_USER_ID,
  waitForDb,
} from './helpers/seed'

const ROUTES = [
  '/transactions',
  '/accounts',
  '/budgets',
  '/loans',
  '/home',
  '/reports/summary',
  '/reports/trends',
  '/reports/forecast',
  '/reports/categories',
  '/people',
  '/settings',
] as const

const SCENARIOS = [
  { name: '360x740 compact Android dark + xlarge', width: 360, height: 740, fontScale: 'xlarge' as const, isMobile: true, theme: 'dark' as const },
  { name: '360x800 compact Android dark + normal', width: 360, height: 800, fontScale: 'normal' as const, isMobile: true, theme: 'dark' as const },
  { name: '390x844 standard mobile dark + large', width: 390, height: 844, fontScale: 'large' as const, isMobile: true, theme: 'dark' as const },
  { name: '390x844 standard mobile light + normal', width: 390, height: 844, fontScale: 'normal' as const, isMobile: true, theme: 'light' as const },
  { name: '768x1024 tablet + normal', width: 768, height: 1024, fontScale: 'normal' as const, isMobile: false, theme: 'light' as const },
  { name: '1280x800 desktop + normal', width: 1280, height: 800, fontScale: 'normal' as const, isMobile: false, theme: 'dark' as const },
]

test.describe('Responsive Scaling, Zero Overflow & Hide-on-Scroll', () => {
  test.setTimeout(300000)

  test.beforeEach(async ({ page }) => {
    await page.goto('/', { waitUntil: 'load', timeout: 60000 })
    await page.waitForFunction(
      () => !!(window as unknown as { __SANCHAY_DB__?: unknown }).__SANCHAY_DB__,
      null,
      { timeout: 60000 },
    )
    await clearDatabase(page)
    await seedTestUser(page, { onboarded: true, baseCurrency: 'INR' })
    await seedAccounts(page, [
      { id: '11111111-1111-4111-8111-111111111111', name: 'HDFC Salary Bank', kind: 'bank', openingBalanceMinor: 13206150 },
      { id: '22222222-2222-4222-8222-222222222222', name: 'Regalia Credit Card', kind: 'credit_card', openingBalanceMinor: -4523000, creditLimitMinor: 30000000, statementDay: 15, dueDay: 5 },
      { id: '33333333-3333-4333-8333-333333333333', name: 'Home Loan', kind: 'loan', openingBalanceMinor: -120000000 },
    ])

    await waitForDb(page)
    await page.evaluate(async (userId) => {
      const now = new Date().toISOString()
      const ym = now.slice(0, 7)
      const db = (window as unknown as {
        __SANCHAY_DB__: {
          categories: { bulkPut: (rows: unknown[]) => Promise<void> }
          budgets: { put: (row: unknown) => Promise<void> }
          loanTerms: { put: (row: unknown) => Promise<void> }
          people: { put: (row: unknown) => Promise<void> }
        }
      }).__SANCHAY_DB__

      await db.categories.bulkPut([
        {
          id: '44444444-4444-4444-8444-444444444444',
          userId,
          name: 'Groceries',
          kind: 'expense',
          parentId: null,
          icon: 'ShoppingCart',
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
      ])

      await db.budgets.put({
        id: '55555555-5555-4555-8555-555555555555',
        userId,
        categoryId: '44444444-4444-4444-8444-444444444444',
        amountMinor: 2500000,
        effectiveFrom: ym,
        rollover: true,
        alertThresholds: [80, 100],
        createdAt: now,
        updatedAt: now,
        deletedAt: null,
        serverSeq: null,
        version: 1,
      })

      await db.loanTerms.put({
        id: '66666666-6666-4666-8666-666666666666',
        userId,
        accountId: '33333333-3333-4333-8333-333333333333',
        direction: 'borrowed',
        counterparty: 'SBI Bank',
        principalMinor: 120000000,
        annualRateBps: 850,
        tenureMonths: 120,
        startDate: '2026-01-01',
        firstEmiDate: '2026-02-01',
        emiMinor: 1488000,
        paymentDay: 5,
        interestCategoryId: null,
        rateType: 'reducing',
        createdAt: now,
        updatedAt: now,
        deletedAt: null,
        serverSeq: null,
        version: 1,
      })

      await db.people.put({
        id: '77777777-7777-4777-8777-777777777777',
        userId,
        name: 'Aarav Mehta',
        phone: '+91 9876543210',
        note: 'Shared rent & dinner splits',
        createdAt: now,
        updatedAt: now,
        deletedAt: null,
        serverSeq: null,
        version: 1,
      })
    }, TEST_USER_ID)

    const nowDate = new Date()
    const ymPrefix = `${nowDate.getFullYear()}-${String(nowDate.getMonth() + 1).padStart(2, '0')}`
    const baseDay = Math.max(4, nowDate.getDate())
    await seedTransactions(
      page,
      Array.from({ length: 24 }, (_, idx) => {
        const dayOffset = Math.floor(idx / 6) // 4 distinct days of 6 transactions each
        const txDay = String(Math.max(1, baseDay - dayOffset)).padStart(2, '0')
        return {
          id: `88888888-8888-4888-8888-8888888888${String(idx).padStart(2, '0')}`,
          type: idx === 0 ? ('income' as const) : ('expense' as const),
          accountId: idx % 2 === 0 ? '11111111-1111-4111-8111-111111111111' : '22222222-2222-4222-8222-222222222222',
          categoryId: '44444444-4444-4444-8444-444444444444',
          amountMinor: idx === 0 ? 13206150 : 25000 * (idx + 1),
          occurredOn: `${ymPrefix}-${txDay}`,
          payee: idx === 0 ? 'Monthly Salary' : `Merchant Transaction #${idx + 1}`,
          note: 'Routine monthly spending item',
        }
      }),
    )
  })

  for (const scenario of SCENARIOS) {
    test(`layout integrity across all primary routes: ${scenario.name}`, async ({ page }) => {
      await page.setViewportSize({ width: scenario.width, height: scenario.height })
      await page.evaluate(
        ({ fontScale, theme }) => {
          const raw = localStorage.getItem('sanchay-settings')
          const parsed = raw ? JSON.parse(raw) : { state: {}, version: 0 }
          parsed.state = { ...(parsed.state ?? {}), fontScale, theme }
          localStorage.setItem('sanchay-settings', JSON.stringify(parsed))
        },
        { fontScale: scenario.fontScale, theme: scenario.theme },
      )

      for (const route of ROUTES) {
        await page.goto(route, { waitUntil: 'domcontentloaded' })
        await page.locator('#main-content').waitFor({ state: 'visible' })
        await page.waitForTimeout(250)

        const metrics = await page.evaluate(() => {
          const brandEl = document.querySelector('header button span.font-cinzel, header button span.font-khand')
          const brandClipped = brandEl
            ? brandEl.scrollWidth > brandEl.clientWidth + 1
            : false
          const navEl = document.querySelector('nav[aria-label="Main navigation"]')
          const navRect = navEl ? navEl.getBoundingClientRect() : null
          const themeMeta = document.querySelector('meta[name="theme-color"]')
          return {
            scrollWidth: document.documentElement.scrollWidth,
            innerWidth: window.innerWidth,
            innerHeight: window.innerHeight,
            brandClipped,
            brandText: brandEl?.textContent?.trim() ?? '',
            navBottomGap: navRect ? window.innerHeight - navRect.bottom : 0,
            themeMetaContent: themeMeta?.getAttribute('content') ?? '',
          }
        })

        expect(metrics.scrollWidth, `overflow on ${route} (${scenario.name})`).toBeLessThanOrEqual(
          metrics.innerWidth,
        )
        expect(metrics.brandText.length).toBeGreaterThan(0)
        expect(metrics.brandClipped, `brand clipped on ${route} (${scenario.name})`).toBe(false)
        if (scenario.isMobile) {
          expect(metrics.navBottomGap, `bottom nav clipped on ${route}`).toBeGreaterThanOrEqual(-1)
          expect(metrics.navBottomGap, `bottom nav floating too high on ${route}`).toBeLessThanOrEqual(16)
        }
        if (scenario.theme === 'dark') {
          expect(metrics.themeMetaContent).toBe('#000000')
        }
      }

      if (scenario.isMobile) {
        // 1. ReportHeader sticky strip is hairline-only (no top/side box borders), tabs do not clip rounded outer track, and Print lives in screen controls
        await page.goto('/reports/summary', { waitUntil: 'domcontentloaded' })
        await page.locator('nav[aria-label="Report navigation"]').waitFor({ state: 'visible' })
        await page.getByRole('button', { name: 'Sun', exact: true }).waitFor({ state: 'visible' })
        await page.waitForTimeout(200)
        const summaryMetrics = await page.evaluate(() => {
          const sticky = document.querySelector('[data-testid="report-sticky-header"]') as HTMLElement
          const stickyStyle = getComputedStyle(sticky)
          const track = document.querySelector('[data-testid="report-tabs-track"]')!
          const printBtn = document.querySelector('button[aria-label="Print Report"]')!
          const sundayBtn = Array.from(document.querySelectorAll('button')).find((b) => b.textContent?.trim() === 'Sun')!
          const saturdayBtn = Array.from(document.querySelectorAll('button')).find((b) => b.textContent?.trim() === 'Sat')!
          const preset7d = Array.from(document.querySelectorAll('button')).find((b) => b.textContent?.trim() === '7D')!
          return {
            stickyNoBoxBorders:
              stickyStyle.borderTopWidth === '0px' &&
              stickyStyle.borderLeftWidth === '0px' &&
              stickyStyle.borderRightWidth === '0px' &&
              stickyStyle.borderBottomWidth === '1px',
            printOutsideHeader: !sticky.contains(printBtn),
            trackNoDocOverflow: track.getBoundingClientRect().right <= document.documentElement.clientWidth,
            weekdaySameRow: Math.abs(sundayBtn.getBoundingClientRect().top - saturdayBtn.getBoundingClientRect().top) <= 2,
            presetParentHeight: preset7d.parentElement!.getBoundingClientRect().height,
          }
        })
        expect(summaryMetrics.stickyNoBoxBorders).toBe(true)
        expect(summaryMetrics.printOutsideHeader).toBe(true)
        expect(summaryMetrics.trackNoDocOverflow).toBe(true)
        expect(summaryMetrics.weekdaySameRow).toBe(true)
        expect(summaryMetrics.presetParentHeight).toBeLessThan(56)

        // 2. Forecast chart axis resolves CSS hsl() colors (zero raw var(--color-...) SVG attrs) and header date doesn't clip/wrap
        await page.goto('/reports/forecast', { waitUntil: 'domcontentloaded' })
        await page.locator('text=Projected Liquid Balance Curve').waitFor({ state: 'visible' })
        await page.waitForTimeout(300)
        const forecastMetrics = await page.evaluate(() => {
          const rawVarAttrs = Array.from(document.querySelectorAll('svg *')).filter((el) => {
            const fill = el.getAttribute('fill') ?? ''
            const stroke = el.getAttribute('stroke') ?? ''
            return fill.startsWith('var(') || stroke.startsWith('var(')
          }).length
          const dateSpan = Array.from(document.querySelectorAll('span')).find((s) =>
            /^\d{4}-\d{2}-\d{2}\s*–\s*\d{4}-\d{2}-\d{2}$/.test(s.textContent?.trim() ?? ''),
          )
          const dateRect = dateSpan?.getBoundingClientRect()
          const track = document.querySelector('[data-testid="report-tabs-track"]')!.getBoundingClientRect()
          const activeTab = document
            .querySelector('nav[aria-label="Report navigation"] a[aria-current="page"]')!
            .getBoundingClientRect()
          return {
            rawVarAttrs,
            dateHeight: dateRect?.height ?? 0,
            dateRight: dateRect?.right ?? 0,
            innerWidth: window.innerWidth,
            activeTabInsideTrack: activeTab.left >= track.left - 2 && activeTab.right <= track.right + 2,
          }
        })
        expect(forecastMetrics.rawVarAttrs).toBe(0)
        expect(forecastMetrics.dateHeight).toBeGreaterThan(0)
        expect(forecastMetrics.dateHeight).toBeLessThan(28)
        expect(forecastMetrics.dateRight).toBeLessThanOrEqual(forecastMetrics.innerWidth)
        expect(forecastMetrics.activeTabInsideTrack).toBe(true)

        // 3. Budget Edit/Delete sit on top-right same header row as title
        await page.goto('/budgets', { waitUntil: 'domcontentloaded' })
        await page.locator('button[aria-label="Edit"]').first().waitFor({ state: 'visible' })
        const budgetTopDiff = await page.evaluate(() => {
          const title = document.querySelector('h3')!.getBoundingClientRect()
          const editBtn = document.querySelector('button[aria-label="Edit"]')!.getBoundingClientRect()
          return Math.abs(editBtn.top - title.top)
        })
        expect(budgetTopDiff).toBeLessThan(16)

        // 4. Zero truncated PageHeader h1 titles (sr-only on <md /reports/* and <sm /budgets) & clean bottom-nav spacing around '+' button
        for (const [route, activeLabel] of [
          ['/budgets', 'More'],
          ['/reports/budget', 'Stats'],
          ['/reports/forecast', 'Stats'],
          ['/reports/summary', 'Stats'],
        ] as const) {
          await page.goto(route, { waitUntil: 'domcontentloaded' })
          const expectSrOnlyH1 =
            (route.startsWith('/reports/') && scenario.width < 768) ||
            (route === '/budgets' && scenario.width < 640)
          if (expectSrOnlyH1) {
            await page.locator('main h1').first().waitFor({ state: 'attached' })
            if (route.startsWith('/reports/')) {
              await page.locator('[data-testid="report-tabs-track"]').waitFor({ state: 'visible' })
            }
          } else {
            await page.locator('h1:not(.sr-only)').first().waitFor({ state: 'visible' })
          }
          const layoutChecks = await page.evaluate(
            ({ tabLabel, isSrOnly }) => {
              const h1 = document.querySelector('h1')!
              const nav = document.querySelector('nav[aria-label="Main navigation"]')!
              const addBtn = nav.querySelector('button[aria-label="Add Transaction"]')!
              const activeItem = Array.from(nav.querySelectorAll('a, button')).find(
                (el) => el.textContent?.trim() === tabLabel,
              )!
              const addRect = addBtn.getBoundingClientRect()
              const itemRect = activeItem.getBoundingClientRect()
              const horizontalOverlap =
                Math.min(addRect.right, itemRect.right) - Math.max(addRect.left, itemRect.left)
              return {
                titleClipped: isSrOnly ? false : h1.scrollWidth > h1.clientWidth + 1,
                hasAccessibleH1: Boolean(h1?.textContent?.trim()),
                pillOverlapsAdd: horizontalOverlap > 0,
              }
            },
            { tabLabel: activeLabel, isSrOnly: expectSrOnlyH1 },
          )
          expect(layoutChecks.hasAccessibleH1, `missing accessible h1 on ${route}`).toBe(true)
          expect(layoutChecks.titleClipped, `h1 clipped on ${route}`).toBe(false)
          expect(layoutChecks.pillOverlapsAdd, `nav pill overlaps '+' on ${route}`).toBe(false)
        }

        // 5. Home greeting & date sit cleanly above Net Worth card
        await page.goto('/home', { waitUntil: 'domcontentloaded' })
        await page.locator('h1:not(.sr-only)').first().waitFor({ state: 'visible' })
        const homeHeaderChecks = await page.evaluate(() => {
          const h1 = document.querySelector('h1:not(.sr-only)')!
          const netWorthCard = Array.from(document.querySelectorAll('span')).find(
            (s) => s.textContent?.toUpperCase().includes('NET WORTH'),
          )?.closest('div[class*="rounded"]')
          const h1Rect = h1.getBoundingClientRect()
          const cardRect = netWorthCard?.getBoundingClientRect()
          return {
            titleClipped: h1.scrollWidth > h1.clientWidth + 1,
            clearsNetWorthCard: cardRect ? h1Rect.bottom < cardRect.top : true,
          }
        })
        expect(homeHeaderChecks.titleClipped).toBe(false)
        expect(homeHeaderChecks.clearsNetWorthCard).toBe(true)
      }

      // Desktop DailyHeader 2-row layout & zero duplicate Add button
      await page.goto('/transactions', { waitUntil: 'domcontentloaded' })
      await page.locator('[data-testid="daily-sticky-header"]').waitFor({ state: 'visible' })
      await page.locator('#main-content section').first().waitFor({ state: 'visible' })

      if (!scenario.isMobile && scenario.width >= 1280) {
        const desktopHeaderMetrics = await page.evaluate(() => {
          const header = document.querySelector('[data-testid="daily-sticky-header"]')!
          const activityNav = header.querySelector('nav[aria-label="Activity view"]')!.getBoundingClientRect()
          const searchBtn = header.querySelector('button[aria-label="Search"]')!.getBoundingClientRect()
          const addButtons = Array.from(header.querySelectorAll('button')).filter(
            (b) => b.textContent?.trim() === 'Add',
          )
          return {
            sameToolbarRow: Math.abs(activityNav.top - searchBtn.top) < 12,
            duplicateAddCount: addButtons.length,
          }
        })
        expect(desktopHeaderMetrics.sameToolbarRow).toBe(true)
        expect(desktopHeaderMetrics.duplicateAddCount).toBe(0)
      }

      // Verify scrolling down hides the sticky DailyHeader and scrolling up reveals it on both mobile & desktop
      await page.evaluate(() => {
        const main = document.getElementById('main-content')!
        main.scrollTop = 0
        main.dispatchEvent(new Event('scroll'))
      })
      await page.waitForTimeout(100)

      await page.evaluate(() => {
        const main = document.getElementById('main-content')!
        main.scrollTop = 180
        main.dispatchEvent(new Event('scroll'))
      })
      await page.waitForTimeout(250)
      const hiddenClasses = await page
        .locator('[data-testid="daily-sticky-header"]')
        .getAttribute('class')
      expect(hiddenClasses).toContain('-translate-y-full')

      if (!scenario.isMobile && scenario.width >= 1280) {
        const railHiddenClasses = await page
          .locator('#main-content aside')
          .getAttribute('class')
        expect(railHiddenClasses).toContain('top-4')
      }

      // Scroll further down on mobile Daily list and verify per-day <section> sticky handoff & zero overlap
      if (scenario.isMobile) {
        await page.evaluate(() => {
          const main = document.getElementById('main-content')!
          main.scrollTop = 650
          main.dispatchEvent(new Event('scroll'))
        })
        await page.waitForTimeout(250)
        const stickyCheck = await page.evaluate(() => {
          const sections = Array.from(document.querySelectorAll('section[data-index]'))
          const stickyHeaders = sections
            .map((sec) => {
              const hdr = sec.firstElementChild as HTMLElement | null
              if (!hdr) return null
              const r = hdr.getBoundingClientRect()
              return { index: Number(sec.getAttribute('data-index')), top: r.top, bottom: r.bottom }
            })
            .filter((x): x is { index: number; top: number; bottom: number } => x !== null)

          let overlaps = false
          for (let i = 1; i < stickyHeaders.length; i++) {
            if (stickyHeaders[i]!.top < stickyHeaders[i - 1]!.bottom - 1) {
              overlaps = true
            }
          }
          return {
            sectionCount: sections.length,
            overlaps,
          }
        })
        expect(stickyCheck.sectionCount).toBeGreaterThanOrEqual(2)
        expect(stickyCheck.overlaps).toBe(false)
      }

      await page.evaluate(() => {
        const main = document.getElementById('main-content')!
        main.scrollTop = 120
        main.dispatchEvent(new Event('scroll'))
      })
      await page.waitForTimeout(250)
      const shownClasses = await page
        .locator('[data-testid="daily-sticky-header"]')
        .getAttribute('class')
      expect(shownClasses).not.toContain('-translate-y-full')
    })
  }

  test('Compact phone layout (360x800): unclipped PlanHeader tabs, empty Bills deduplicated CTA, Accounts single hero & overflow menu, mobile Loan cards', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 360, height: 800 })

    // 1. PlanHeader: all 4 tabs visible inside 360px & empty Bills has no zero-hero or duplicate CTA
    await page.goto('/bills')
    await expect(page.getByRole('navigation', { name: 'Plan navigation' })).toBeVisible()
    const planNav = page.getByRole('navigation', { name: 'Plan navigation' })
    for (const tabLabel of ['Budgets', 'Bills', 'Goals', 'Loans']) {
      const tab = planNav.getByRole('link', { name: tabLabel })
      await expect(tab).toBeVisible()
      const box = await tab.boundingBox()
      expect(box).not.toBeNull()
      expect(box!.x + box!.width).toBeLessThanOrEqual(360)
    }
    await expect(page.getByText('Upcoming Bills', { exact: true })).toHaveCount(0)
    await expect(page.getByText('No upcoming bills')).toBeVisible()
    await expect(page.getByRole('button', { name: /add rule/i })).toHaveCount(1)

    // 2. Accounts: title & New Account share top header row; single Net Worth hero; overflow menu opens Reorder/Show Archived
    await page.goto('/accounts')
    await expect(page.getByRole('heading', { name: 'Accounts' })).toBeVisible()
    const titleBox = await page.getByRole('heading', { name: 'Accounts' }).boundingBox()
    const newBtnBox = await page.getByRole('button', { name: /new account/i }).boundingBox()
    expect(titleBox).not.toBeNull()
    expect(newBtnBox).not.toBeNull()
    expect(Math.abs(titleBox!.y - newBtnBox!.y)).toBeLessThan(28)
    await expect(page.getByTestId('accounts-net-worth-card')).toHaveCount(1)
    await expect(page.getByText('Assets', { exact: true })).toHaveCount(1)

    await page.getByRole('button', { name: /more account actions/i }).click()
    await expect(page.getByRole('menuitem', { name: /reorder/i })).toBeVisible()
    await expect(page.getByRole('menuitem', { name: /show archived/i })).toBeVisible()

    // 3. Loans: stacked mobile schedule cards render cleanly with zero horizontal overflow
    await page.goto('/loans')
    await expect(page.getByTestId('loan-schedule-mobile')).toBeVisible()
    const loanOverflow = await page.evaluate(
      () => document.documentElement.scrollWidth > document.documentElement.clientWidth,
    )
    expect(loanOverflow).toBe(false)
  })

  test('Home net worth hierarchy leads with hero figure, fits crore values at 320/360/390 xlarge EN+HI without overflow or hide-balance jump', async ({
    page,
  }) => {
    await clearDatabase(page)
    await seedTestUser(page, { onboarded: true, baseCurrency: 'INR' })
    await seedAccounts(page, [
      { id: 'acc-crore', name: 'Treasury', openingBalanceMinor: 123456789045 },
    ])

    for (const cfg of [
      { width: 320, height: 640, lang: 'hi', locale: 'hi-IN' },
      { width: 360, height: 800, lang: 'en', locale: 'en-IN' },
      { width: 390, height: 844, lang: 'en', locale: 'en-IN' },
    ]) {
      await page.setViewportSize({ width: cfg.width, height: cfg.height })
      await page.evaluate(
        ({ lang, locale }) => {
          localStorage.setItem(
            'sanchay-settings',
            JSON.stringify({ state: { fontScale: 'xlarge', locale, hideBalances: false }, version: 3 }),
          )
          localStorage.setItem('i18nextLng', lang)
        },
        { lang: cfg.lang, locale: cfg.locale },
      )
      await page.goto('/home', { waitUntil: 'networkidle' })
      await expect(page.getByTestId('home-net-worth-value')).toBeVisible()
      await expect(page.getByTestId('home-net-worth-value')).toContainText('1,23,45,67,890.45')

      const metrics = await page.evaluate(() => {
        const hero = document.querySelector('[data-testid="home-net-worth-value"] span') as HTMLElement
        const delta = document.querySelector('[data-testid="home-net-worth-delta"]') as HTMLElement
        const savings = document.querySelector('[data-testid="home-net-savings-value"] span') as HTMLElement
        const card = document.querySelector('[data-testid="home-net-worth-card"]') as HTMLElement
        return {
          overflow: document.documentElement.scrollWidth - document.documentElement.clientWidth,
          heroSize: parseFloat(getComputedStyle(hero).fontSize),
          deltaSize: parseFloat(getComputedStyle(delta).fontSize),
          savingsSize: parseFloat(getComputedStyle(savings).fontSize),
          cardHeightBefore: card.getBoundingClientRect().height,
        }
      })
      expect(metrics.overflow).toBeLessThanOrEqual(0)
      expect(metrics.heroSize).toBeGreaterThan(metrics.savingsSize * 1.4)
      expect(metrics.heroSize).toBeGreaterThan(metrics.deltaSize * 1.5)

      // Toggling hideBalances should not cause major layout shift on the hero card
      // Below 360px, Hide Balances lives inside the avatar menu so the app name always fits
      if (cfg.width < 360) {
        await page.getByRole('button', { name: /user profile|उपयोगकर्ता प्रोफ़ाइल/i }).click()
        await page.getByTestId('avatar-menu-hide-balances-btn').click()
      } else {
        await page.getByTestId('balance-toggle-btn').click()
      }
      await expect(page.getByTestId('home-net-worth-value')).toContainText('••••••')
      const cardHeightAfter = await page.evaluate(() => {
        const card = document.querySelector('[data-testid="home-net-worth-card"]') as HTMLElement
        return card.getBoundingClientRect().height
      })
      expect(Math.abs(cardHeightAfter - metrics.cardHeightBefore)).toBeLessThanOrEqual(42)
    }
  })

  test('Stats sub-screens compact mobile layout at 360x800 starts KPI/chart near tabs with <=2-line budget legend and zero overflow', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 360, height: 800 })
    const routes = [
      '/reports/budget',
      '/reports/forecast',
      '/reports/net-worth',
      '/reports/cashback',
      '/reports/summary',
      '/reports/trends',
    ]

    for (const route of routes) {
      await page.goto(route, { waitUntil: 'networkidle' })
      await expect(page.getByTestId('report-tabs-track')).toBeVisible()
      await page.locator('main h1').first().waitFor({ state: 'attached' })
      const metrics = await page.evaluate(() => {
        const trackRect = document.querySelector('[data-testid="report-tabs-track"]')!.getBoundingClientRect()
        const main = document.querySelector('main')!
        const firstVisual =
          document.querySelector('[data-testid="budget-chart-card"]') ||
          main.querySelector('[role="region"], section, .rounded-2xl, [class*="rounded-[16px]"], [class*="Card"]') ||
          main.querySelector('div.grid > div, div.space-y-4 > div, div.space-y-3 > div')
        const firstRect = firstVisual?.getBoundingClientRect()
        const h1List = Array.from(main.querySelectorAll('h1'))
        const h1 = h1List[0]
        const style = h1 ? getComputedStyle(h1) : null
        const h1SrOnly =
          h1List.length === 1 &&
          Boolean(style && (parseFloat(style.width) <= 2 || style.clip === 'rect(0px, 0px, 0px, 0px)'))
        const budgetHeaderRow = document.querySelector('[data-testid="budget-chart-card"] > div:first-child')
        return {
          overflow: document.documentElement.scrollWidth - document.documentElement.clientWidth,
          deltaFromTabs: firstRect ? Math.round(firstRect.top - trackRect.bottom) : 999,
          h1Count: h1List.length,
          h1Debug: h1 ? `${h1.className} (w=${style?.width}, clip=${style?.clip})` : 'none',
          h1SrOnly,
          budgetLegendHeight: budgetHeaderRow ? Math.round(budgetHeaderRow.getBoundingClientRect().height) : 0,
        }
      })

      expect(metrics.overflow, `${route} overflow`).toBeLessThanOrEqual(0)
      expect(metrics.h1SrOnly, `${route} h1Count=${metrics.h1Count} ${metrics.h1Debug}`).toBe(true)
      expect(metrics.deltaFromTabs, `${route} first card top delta`).toBeLessThanOrEqual(210)
      if (route === '/reports/budget' && metrics.budgetLegendHeight > 0) {
        expect(metrics.budgetLegendHeight).toBeLessThanOrEqual(56)
      }
    }
  })
})
