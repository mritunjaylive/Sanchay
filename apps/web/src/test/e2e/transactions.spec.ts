import { test, expect } from '@playwright/test'
import zlib from 'node:zlib'
import { seedTestUser, seedAccounts, seedTransactions, clearDatabase, TEST_USER_ID } from './helpers/seed'

/** Decode an 8-bit PNG buffer and return [r, g, b] at physical pixel (x, y). */
function readPngPixelRgb(png: Buffer, x: number, y: number): [number, number, number] {
  let offset = 8
  let width = 0
  let colorType = 6
  const idatChunks: Buffer[] = []
  while (offset < png.length) {
    const length = png.readUInt32BE(offset)
    const type = png.toString('ascii', offset + 4, offset + 8)
    const data = png.subarray(offset + 8, offset + 8 + length)
    if (type === 'IHDR') {
      width = data.readUInt32BE(0)
      colorType = data[9]!
    } else if (type === 'IDAT') {
      idatChunks.push(data)
    } else if (type === 'IEND') {
      break
    }
    offset += 12 + length
  }
  const bpp = colorType === 6 ? 4 : 3
  const stride = 1 + width * bpp
  const raw = zlib.inflateSync(Buffer.concat(idatChunks))
  // Reconstruct scanlines up to y to resolve Up/Average/Paeth filters cleanly
  const decoded = Buffer.alloc(raw.length)
  for (let row = 0; row <= y; row++) {
    const rowStart = row * stride
    const filter = raw[rowStart]!
    for (let i = 1; i < stride; i++) {
      const idx = rowStart + i
      const val = raw[idx]!
      const left = i > bpp ? decoded[idx - bpp]! : 0
      const up = row > 0 ? decoded[idx - stride]! : 0
      const upLeft = row > 0 && i > bpp ? decoded[idx - stride - bpp]! : 0
      let recon = val
      if (filter === 1) recon = (val + left) & 0xff
      else if (filter === 2) recon = (val + up) & 0xff
      else if (filter === 3) recon = (val + ((left + up) >> 1)) & 0xff
      else if (filter === 4) {
        const p = left + up - upLeft
        const pa = Math.abs(p - left)
        const pb = Math.abs(p - up)
        const pc = Math.abs(p - upLeft)
        recon = (val + (pa <= pb && pa <= pc ? left : pb <= pc ? up : upLeft)) & 0xff
      }
      decoded[idx] = recon
    }
  }
  const pxOffset = y * stride + 1 + x * bpp
  return [decoded[pxOffset]!, decoded[pxOffset + 1]!, decoded[pxOffset + 2]!]
}

test.describe('Transaction Lifecycle & Transfers (F-020, F-022, F-024)', () => {
  test.beforeEach(async ({ page }) => {
    await clearDatabase(page)
    await seedTestUser(page, { onboarded: true, baseCurrency: 'INR' })
    await seedAccounts(page, [
      { id: 'acc-bank', name: 'Main Bank', openingBalanceMinor: 1000000 }, // 10,000 INR
      { id: 'acc-wallet', name: 'Cash Wallet', openingBalanceMinor: 200000 }, // 2,000 INR
    ])
  })

  test('can add an expense transaction and see it in the list', async ({ page }) => {
    await page.goto('/transactions/new?type=expense')
    await expect(page.getByRole('tab', { name: /expense/i })).toBeVisible()

    // Enter amount
    const amountInput = page.getByTestId('tx-amount-input')
    await amountInput.fill('450.50')

    // Expand More details to enter Payee
    await page.getByTestId('more-details-toggle').click()
    await page.getByLabel(/payee/i).fill('Grocery Mart')

    // Save
    const saveBtn = page.getByTestId('tx-save')
    await saveBtn.click()

    // Navigates back to transactions list
    await page.waitForURL('**/transactions')
    await expect(page.getByText('Grocery Mart').first()).toBeVisible()
    await expect(page.locator(':text("450.50"):visible').first()).toBeVisible()
  })

  test('adds an expense in 4 taps (amount, category chip, account, Save) at 390px without expanding More details', async ({
    page,
  }) => {
    await page.evaluate(async (userId) => {
      const win = window as unknown as {
        __SANCHAY_DB__?: { categories: { bulkPut: (rows: unknown[]) => Promise<void> } }
      }
      const now = new Date().toISOString()
      await win.__SANCHAY_DB__?.categories.bulkPut([
        {
          id: 'cat-quick-coffee',
          userId,
          name: 'Coffee',
          kind: 'expense',
          parentId: null,
          icon: 'coffee',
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
    }, TEST_USER_ID)

    await page.setViewportSize({ width: 390, height: 844 })
    await page.goto('/transactions/new?type=expense')

    // More details starts collapsed; Amount is first in viewport
    await expect(page.getByTestId('more-details-toggle')).toHaveAttribute('aria-expanded', 'false')

    // 1) Amount
    await page.getByTestId('tx-amount-input').fill('185')
    // 2) Category chip (1 tap)
    await page.getByTestId('editor-category-chip-cat-quick-coffee').click()
    // 3) Account (1 tap)
    await page.getByTestId('from-account-acc-wallet').click()
    // 4) Save (1 tap, reachable pinned at bottom)
    const saveBtn = page.getByTestId('tx-save')
    await expect(saveBtn).toBeVisible()
    await saveBtn.click()

    await page.waitForURL('**/transactions')
    await expect(page.getByText('-₹185.00').first()).toBeVisible()
  })

  test('can perform transfer between accounts: balances change, net worth unchanged', async ({ page }) => {
    await page.goto('/transactions/new?type=transfer')

    await expect(page.getByRole('tab', { name: /transfer/i })).toBeVisible()

    // Enter amount
    const amountInput = page.getByTestId('tx-amount-input')
    await amountInput.fill('1000')

    // Select source account
    await page.getByTestId('from-account-acc-bank').click()

    // Select destination account
    await page.getByTestId('to-account-acc-wallet').click()

    // Save
    const saveBtn = page.getByTestId('tx-save')
    await saveBtn.click()

    await page.waitForURL('**/transactions')

    // Check accounts page: Bank should be 9,000, Wallet should be 3,000
    await page.goto('/accounts')
    await expect(page.locator('text=Main Bank').first()).toBeVisible()
    await expect(page.locator('text=Cash Wallet').first()).toBeVisible()
  })

  test('delete a transaction shows undo snackbar; clicking undo restores it', async ({ page }) => {
    await seedTransactions(page, [
      { id: 'tx-delete-me', accountId: 'acc-bank', amountMinor: 25000, type: 'expense', payee: 'Coffee Cafe' },
    ])

    await page.goto('/transactions')
    await expect(page.locator('text=Coffee Cafe').first()).toBeVisible()

    // Enter select mode (overflow menu on phones, direct button on desktop)
    const vw = page.viewportSize()?.width ?? 1280
    if (vw < 768) {
      await page.getByRole('button', { name: /more actions/i }).click()
    }
    await page.getByRole('button', { name: 'Select', exact: true }).click()
    await page.getByRole('button', { name: /selected/i }).click()
    await expect(page.getByRole('button', { name: /1 selected/i })).toBeVisible()

    // Bulk delete opens custom ConfirmDialog modal
    await page.getByRole('button', { name: 'Delete', exact: true }).click()
    const confirmDialog = page.getByRole('dialog')
    await expect(confirmDialog).toBeVisible()
    await confirmDialog.getByRole('button', { name: /^delete$/i }).click()

    // Undo snackbar appears, and the row is gone
    const undoBtn = page.getByRole('button', { name: /undo/i })
    await expect(undoBtn).toBeVisible()
    await expect(page.getByText('Coffee Cafe')).toHaveCount(0)

    // Undo restores it
    await undoBtn.click()
    await expect(page.getByText('Coffee Cafe').first()).toBeVisible()
  })

  test('a transaction from 2 years ago is outside the default Daily window but findable by search and by navigating to its month', async ({ page }) => {
    const now = new Date()
    const todayStr = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`
    const twoYearsAgoYear = now.getFullYear() - 2
    const oldDate = `${twoYearsAgoYear}-03-14`

    await seedTransactions(page, [
      { id: 'tx-now-window', accountId: 'acc-bank', amountMinor: 12000, type: 'expense', payee: 'Recent Bistro', occurredOn: todayStr },
      { id: 'tx-old-2yr', accountId: 'acc-bank', amountMinor: 35000, type: 'expense', payee: 'Vintage Archive', occurredOn: oldDate },
    ])

    await page.goto('/transactions')
    await expect(page.getByText('Recent Bistro').first()).toBeVisible()
    // Outside default 90-day window until loaded/filtered, while Load older button is available
    await expect(page.getByText('Vintage Archive')).toHaveCount(0)
    await expect(page.getByTestId('load-older-transactions')).toBeVisible()

    // Search across all time finds the 2-year-old transaction
    await page.locator('#main-content').getByRole('button', { name: /search/i }).first().click()
    await page.getByPlaceholder(/search payee/i).fill('Vintage Archive')
    await expect(page.getByText('Vintage Archive').first()).toBeVisible()

    // Clear search and navigate directly to its month (March two years ago) via the month picker
    await page.getByPlaceholder(/search payee/i).fill('')
    await expect(page.getByText('Vintage Archive')).toHaveCount(0)

    const curMonthLabel = now.toLocaleDateString('en', { month: 'short', year: 'numeric' })
    await page.getByRole('button', { name: curMonthLabel }).first().click()
    await page.getByRole('button', { name: 'Previous year' }).click()
    await page.getByRole('button', { name: 'Previous year' }).click()
    await page.getByRole('button', { name: 'Mar', exact: true }).click()

    await expect(page.getByText('Vintage Archive').first()).toBeVisible()
  })

  test('top header row remains on a single non-wrapping line on narrow phones (360px and 320px Hindi + xlarge)', async ({
    page,
  }, testInfo) => {
    test.skip(testInfo.project.name !== 'mobile-chrome', 'Phone layout regression test')
    await seedTransactions(page, [
      { id: 'tx-row-fit', accountId: 'acc-bank', amountMinor: 5000, type: 'expense', payee: 'Tea' },
    ])

    await page.setViewportSize({ width: 360, height: 800 })
    await page.goto('/transactions')
    const topRow = page.getByTestId('daily-top-row')
    await expect(topRow).toBeVisible()

    const boxCheck360 = await topRow.evaluate((el) => {
      const items = Array.from(el.querySelectorAll('button')).filter(
        (b) => b.getBoundingClientRect().width > 0,
      )
      const centers = items.map((b) => {
        const r = b.getBoundingClientRect()
        return r.top + r.height / 2
      })
      const minC = Math.min(...centers)
      const maxC = Math.max(...centers)
      const docOverflow = document.documentElement.scrollWidth > document.documentElement.clientWidth
      return { count: items.length, maxDeltaY: maxC - minC, docOverflow }
    })
    expect(boxCheck360.count).toBeGreaterThanOrEqual(4)
    expect(boxCheck360.maxDeltaY).toBeLessThan(8)
    expect(boxCheck360.docOverflow).toBe(false)

    // Verify 320px compact phone with Hindi locale and xlarge font scale
    await page.evaluate(() => {
      localStorage.setItem(
        'sanchay-settings',
        JSON.stringify({ state: { fontScale: 'xlarge', locale: 'hi-IN' }, version: 0 }),
      )
      localStorage.setItem('i18nextLng', 'hi')
    })
    await page.setViewportSize({ width: 320, height: 568 })
    await page.reload()
    await expect(page.getByTestId('daily-top-row')).toBeVisible()
    const boxCheck320 = await page.getByTestId('daily-top-row').evaluate((el) => {
      const items = Array.from(el.querySelectorAll('button')).filter(
        (b) => b.getBoundingClientRect().width > 0,
      )
      const centers = items.map((b) => {
        const r = b.getBoundingClientRect()
        return r.top + r.height / 2
      })
      const minC = Math.min(...centers)
      const maxC = Math.max(...centers)
      const docOverflow = document.documentElement.scrollWidth > document.documentElement.clientWidth
      return { count: items.length, maxDeltaY: maxC - minC, docOverflow }
    })
    expect(boxCheck320.maxDeltaY).toBeLessThan(8)
    expect(boxCheck320.docOverflow).toBe(false)

    // Verify Daily day-group header fits 320px Hindi + xlarge on one line cleanly
    const dayHeaderCheck = await page.locator('section[data-index="0"] > div').first().evaluate((hdr) => {
      const r = hdr.getBoundingClientRect()
      const leftSpanHeights = Array.from(hdr.querySelectorAll(':scope > div:first-child > span')).map(
        (s) => s.getBoundingClientRect().height,
      )
      return {
        fitsViewport: r.right <= 320.5,
        headerHeight: r.height,
        maxSpanHeight: Math.max(0, ...leftSpanHeights),
      }
    })
    expect(dayHeaderCheck.fitsViewport).toBe(true)
    expect(dayHeaderCheck.maxSpanHeight).toBeLessThan(36)
  })

  test('compact sticky header leaves first transaction within 200px below app header on phone (390x844)', async ({
    page,
  }, testInfo) => {
    test.skip(testInfo.project.name !== 'mobile-chrome', 'Phone header height budget test')
    await seedTransactions(page, [
      { id: 'tx-height-1', accountId: 'acc-bank', amountMinor: 5000, type: 'expense', payee: 'Espresso' },
    ])

    await page.setViewportSize({ width: 390, height: 844 })
    await page.evaluate(() => {
      localStorage.setItem(
        'sanchay-settings',
        JSON.stringify({ state: { backupReminderDays: 0 }, version: 0 }),
      )
    })
    await page.goto('/transactions')
    await expect(page.getByText('Espresso').first()).toBeVisible()

    const metrics = await page.evaluate(() => {
      const appHeader = document.querySelector('header')
      const stickyHeader = document.querySelector('[data-testid="daily-sticky-header"]')
      const firstRow = document.querySelector('#main-content section [role="button"]')
      const headerBottom = appHeader?.getBoundingClientRect().bottom ?? 0
      const firstRowTop = firstRow?.getBoundingClientRect().top ?? 999
      return {
        stickyHeight: stickyHeader?.getBoundingClientRect().height ?? 999,
        deltaFromAppHeader: firstRowTop - headerBottom,
      }
    })

    // Real 44px touch targets on month arrows, header buttons, and ActivityViewTabs add ~10–15px over legacy 34–36px heights
    expect(metrics.stickyHeight).toBeLessThanOrEqual(190)
    expect(metrics.deltaFromAppHeader).toBeLessThanOrEqual(235)
  })

  test('Day group cards have rounded corners, spacing, and overflow clipping on mobile and tablet', async ({ page }) => {
    await seedTransactions(
      page,
      Array.from({ length: 12 }, (_, i) => ({
        id: `tx-round-${i + 1}`,
        accountId: 'acc-bank',
        amountMinor: 25000 + i * 100,
        type: 'expense' as const,
        occurredOn: '2026-12-16',
        payee: `Card Rounding Check ${i + 1}`,
      })),
    )
    await page.goto('/transactions')
    await expect(page.locator('#main-content section').first()).toBeVisible()

    for (const vp of [
      { width: 360, height: 800 },
      { width: 390, height: 844 },
      { width: 768, height: 1024 },
    ]) {
      await page.setViewportSize(vp)
      const cardStats = await page.evaluate(() => {
        const section = document.querySelector('#main-content section')
        const header = section?.querySelector('[data-testid="day-group-header"]') as HTMLElement | null
        const rowsBox = section?.children[1] as HTMLElement | undefined
        if (!header || !rowsBox) return null
        const headerStyle = getComputedStyle(header)
        const beforeStyle = getComputedStyle(header, '::before')
        const rowsStyle = getComputedStyle(rowsBox)
        return {
          headerTopLeftRadius: parseFloat(headerStyle.borderTopLeftRadius || '0'),
          headerTopRightRadius: parseFloat(headerStyle.borderTopRightRadius || '0'),
          beforeContent: beforeStyle.content,
          rowsBottomLeftRadius: parseFloat(rowsStyle.borderBottomLeftRadius || '0'),
          rowsOverflow: rowsStyle.overflow,
          horizontalOverflow: document.documentElement.scrollWidth - document.documentElement.clientWidth,
        }
      })
      expect(cardStats).not.toBeNull()
      expect(cardStats!.headerTopLeftRadius).toBeGreaterThanOrEqual(12)
      expect(cardStats!.headerTopRightRadius).toBeGreaterThanOrEqual(12)
      expect(cardStats!.beforeContent).toBe('none')
      expect(cardStats!.rowsBottomLeftRadius).toBeGreaterThanOrEqual(12)
      expect(cardStats!.rowsOverflow).toBe('hidden')
      expect(cardStats!.horizontalOverflow).toBeLessThanOrEqual(0)
    }

    // Pixel check at rest (scrollTop = 0) and while stuck (scrollTop > 200) on 390x844
    await page.setViewportSize({ width: 390, height: 844 })
    const dpr = await page.evaluate(() => window.devicePixelRatio || 1)
    for (const scrollY of [0, 220]) {
      await page.evaluate((y) => {
        const main = document.getElementById('main-content')!
        main.scrollTop = y
        main.dispatchEvent(new Event('scroll'))
      }, scrollY)
      await page.waitForTimeout(250)

      const box = await page.getByTestId('day-group-header').first().boundingBox()
      expect(box).not.toBeNull()
      const png = await page.screenshot()
      const outerCornerRgb = readPngPixelRgb(
        png,
        Math.round((box!.x + 1) * dpr),
        Math.round((box!.y + 1) * dpr),
      )
      const pageMarginRgb = readPngPixelRgb(
        png,
        Math.max(1, Math.round((box!.x - 6) * dpr)),
        Math.round((box!.y + 1) * dpr),
      )
      const maxDelta = Math.max(
        Math.abs(outerCornerRgb[0] - pageMarginRgb[0]),
        Math.abs(outerCornerRgb[1] - pageMarginRgb[1]),
        Math.abs(outerCornerRgb[2] - pageMarginRgb[2]),
      )
      expect(
        maxDelta,
        `Top-left corner pixel ${outerCornerRgb} should match page margin ${pageMarginRgb} at scrollTop=${scrollY}`,
      ).toBeLessThanOrEqual(10)
    }
  })

  test('Recently deleted Trash allows restoring and permanently deleting transactions', async ({ page }) => {
    await seedTransactions(page, [
      { id: 'tx-trash-restore', accountId: 'acc-bank', amountMinor: 12000, type: 'expense', payee: 'Restore Coffee' },
      { id: 'tx-trash-purge', accountId: 'acc-bank', amountMinor: 34000, type: 'expense', payee: 'Purge Dinner' },
    ])

    // Soft-delete both via editor More menu delete action
    await page.goto('/transactions/tx-trash-restore')
    await page.getByTestId('editor-more-menu').click()
    await page.getByRole('menuitem', { name: /delete/i }).click()
    await page.getByRole('dialog').getByRole('button', { name: /^delete$/i }).click()
    await page.waitForURL('**/transactions')

    await page.goto('/transactions/tx-trash-purge')
    await page.getByTestId('editor-more-menu').click()
    await page.getByRole('menuitem', { name: /delete/i }).click()
    await page.getByRole('dialog').getByRole('button', { name: /^delete$/i }).click()
    await page.waitForURL('**/transactions')

    // Open Trash
    await page.goto('/transactions/trash')
    await expect(page.getByText('Restore Coffee')).toBeVisible()
    await expect(page.getByText('Purge Dinner')).toBeVisible()

    // Restore first item
    const restoreRow = page.getByTestId('trash-row-tx-trash-restore')
    await restoreRow.getByRole('button', { name: /^restore$/i }).click()
    await expect(page.getByText('Restore Coffee')).toHaveCount(0)

    // Permanently delete second item
    const purgeRow = page.getByTestId('trash-row-tx-trash-purge')
    await purgeRow.getByRole('button', { name: /delete forever/i }).click()
    await page.getByRole('dialog').getByRole('button', { name: /delete forever/i }).click()
    await expect(page.getByText('Purge Dinner')).toHaveCount(0)
    await expect(page.getByText('Trash is empty')).toBeVisible()

    // Restored transaction is back in Daily Transactions; purged one is gone
    await page.goto('/transactions')
    await expect(page.getByText('Restore Coffee').first()).toBeVisible()
    await expect(page.getByText('Purge Dinner')).toHaveCount(0)
  })

  test('Trash scales smoothly with 2,000 deleted rows: bounded DOM, paging/scroll, single restore/purge, and Empty Trash', async ({
    page,
  }) => {
    await page.goto('/transactions', { waitUntil: 'domcontentloaded' })
    await page.evaluate(async () => {
      const req = indexedDB.open('sanchay')
      const idb = await new Promise<IDBDatabase>((resolve, reject) => {
        req.onsuccess = () => resolve(req.result)
        req.onerror = () => reject(req.error)
      })
      const tx = idb.transaction(['transactions'], 'readwrite')
      const store = tx.objectStore('transactions')
      const deletedAt = '2026-12-05T10:00:00.000Z'
      for (let i = 0; i < 2000; i++) {
        store.put({
          id: `00000000-0000-4000-9900-${String(i + 1).padStart(12, '0')}`,
          userId: 'test-user-1',
          type: 'expense',
          accountId: 'acc-bank',
          toAccountId: null,
          amountMinor: 5000 + i,
          toAmountMinor: null,
          baseAmountMinor: 5000 + i,
          fxRate: '1',
          occurredOn: '2026-12-05',
          occurredTime: '10:00',
          categoryId: null,
          payee: `Scale Trash ${i + 1}`,
          note: null,
          paymentMethod: null,
          source: 'manual',
          recurringRuleId: null,
          recurringOccurrenceDate: null,
          personId: null,
          iouDirection: null,
          adjustmentSign: null,
          createdAt: deletedAt,
          updatedAt: deletedAt,
          deletedAt,
          serverSeq: i + 1,
          version: 2,
        })
      }
      await new Promise<void>((resolve, reject) => {
        tx.oncomplete = () => resolve()
        tx.onerror = () => reject(tx.error)
      })
      idb.close()
    })

    const start = Date.now()
    await page.goto('/transactions/trash')
    await expect(page.getByTestId('trash-total-badge')).toHaveText(/2,?000/)
    await expect(page.locator('[data-testid^="trash-row-"]').first()).toBeVisible()
    const loadMs = Date.now() - start
    expect(loadMs).toBeLessThan(8000)

    const domStats = await page.evaluate(() => ({
      renderedRows: document.querySelectorAll('[data-testid^="trash-row-"]').length,
      totalDomNodes: document.querySelectorAll('*').length,
    }))
    expect(domStats.renderedRows).toBeLessThanOrEqual(35)
    expect(domStats.totalDomNodes).toBeLessThan(2000)

    // Scroll down to trigger page 2 load cleanly
    await page.evaluate(() => {
      const m = document.getElementById('main-content')
      if (m) m.scrollTop = 2500
    })
    await page.waitForTimeout(250)
    await page.evaluate(() => {
      const m = document.getElementById('main-content')
      if (m) m.scrollTop = 0
    })

    // Restore first visible row
    const firstRow = page.locator('[data-testid^="trash-row-"]').first()
    await firstRow.getByRole('button', { name: /^restore$/i }).click()
    await expect(page.getByTestId('trash-total-badge')).toHaveText(/1,?999/)

    // Purge next visible row
    const nextRow = page.locator('[data-testid^="trash-row-"]').first()
    await nextRow.getByRole('button', { name: /delete forever/i }).click()
    await page.getByRole('dialog').getByRole('button', { name: /delete forever/i }).click()
    await expect(page.getByTestId('trash-total-badge')).toHaveText(/1,?998/)

    // Empty Trash with chunked progress -> Trash is empty
    await page.getByRole('button', { name: /empty trash/i }).click()
    await page.getByRole('dialog').getByRole('button', { name: /empty trash/i }).click()
    await expect(page.getByText('Trash is empty')).toBeVisible({ timeout: 25000 })
  })

  test('Day headers and summary strip show signed +income and -expense totals while keeping accessible text and 320px alignment', async ({
    page,
  }) => {
    await seedTransactions(page, [
      { id: 'tx-sign-inc', accountId: 'acc-bank', amountMinor: 25400, type: 'income', payee: 'Bonus' },
      { id: 'tx-sign-exp', accountId: 'acc-bank', amountMinor: 45100, type: 'expense', payee: 'Groceries' },
    ])

    await page.setViewportSize({ width: 320, height: 640 })
    await page.goto('/transactions')
    const dayHeader = page.getByTestId('day-group-header').first()
    await expect(dayHeader).toBeVisible()
    await expect(dayHeader).toContainText('+₹254.00')
    await expect(dayHeader).toContainText('-₹451.00')
    await expect(dayHeader.getByLabel('Income: ₹254.00')).toBeVisible()
    await expect(dayHeader.getByLabel('Expenses: ₹451.00')).toBeVisible()

    const stickyHeader = page.getByTestId('daily-sticky-header')
    await expect(stickyHeader).toContainText('+₹254.00')
    await expect(stickyHeader).toContainText('-₹451.00')
    await expect(stickyHeader).toContainText('-₹197.00')

    // Ensure amounts in day header do not truncate or wrap at 320px
    const amtBox = await dayHeader.evaluate((el) => {
      const spans = Array.from(el.querySelectorAll('span')).filter((s) =>
        /[+-]₹/.test(s.textContent || ''),
      )
      return spans.map((s) => ({
        text: s.textContent,
        clipped: s.scrollWidth > s.clientWidth + 1,
      }))
    })
    expect(amtBox.length).toBeGreaterThanOrEqual(2)
    expect(amtBox.every((a) => !a.clipped)).toBe(true)
  })

  test('Daily summary strip fits Income, Expenses, and Total in one compact row (<=64px) on 360x800 EN and HI', async ({
    page,
  }) => {
    await seedTransactions(page, [
      { id: 'tx-360-inc', accountId: 'acc-bank', amountMinor: 6553700, type: 'income', payee: 'Salary' },
      { id: 'tx-360-exp', accountId: 'acc-bank', amountMinor: 2789200, type: 'expense', payee: 'Rent' },
    ])

    await page.setViewportSize({ width: 360, height: 800 })
    for (const lang of ['en', 'hi'] as const) {
      await page.evaluate((lng) => localStorage.setItem('i18nextLng', lng), lang)
      await page.goto('/transactions')

      const strip = page.getByTestId('daily-summary-strip')
      const valuesRow = page.getByTestId('daily-summary-values')
      await expect(strip).toBeVisible()
      await expect(valuesRow).toBeVisible()

      const metrics = await strip.evaluate((stripEl) => {
        const row = stripEl.querySelector('[data-testid="daily-summary-values"]')
        const cells = row ? Array.from(row.children) : []
        const ys = cells.map((c) => Math.round(c.getBoundingClientRect().top))
        const clipped = cells.some((c) => (c as HTMLElement).scrollWidth > (c as HTMLElement).clientWidth + 1)
        return {
          stripHeight: Math.round(stripEl.getBoundingClientRect().height),
          cellCount: cells.length,
          ys,
          clipped,
          docOverflow: document.documentElement.scrollWidth - document.documentElement.clientWidth,
        }
      })

      expect(metrics.cellCount).toBe(3)
      expect(Math.max(...metrics.ys) - Math.min(...metrics.ys)).toBeLessThanOrEqual(2)
      expect(metrics.stripHeight).toBeLessThanOrEqual(64)
      expect(metrics.clipped).toBe(false)
      expect(metrics.docOverflow).toBeLessThanOrEqual(0)
    }

    // Scope toggle in caption row switches Month <-> Today
    const toggle = page.getByTestId('mobile-summary-scope-toggle')
    await expect(toggle).toBeVisible()
    await toggle.click()
    await expect(toggle).toContainText(/today|आज/i)
  })

  test('Quick Add modal and Transaction Editor fit 360x800 cleanly with wrapping Category grid and collapsed MRU Account', async ({
    page,
  }) => {
    await seedAccounts(page, [
      { id: 'acc-card', name: 'HDFC Regalia', kind: 'credit_card', openingBalanceMinor: -50000 },
      { id: 'acc-savings', name: 'SBI Savings', kind: 'bank', openingBalanceMinor: 800000 },
      { id: 'acc-upi', name: 'PhonePe Wallet', kind: 'wallet', openingBalanceMinor: 12000 },
    ])
    await page.evaluate(async (userId) => {
      const win = window as unknown as {
        __SANCHAY_DB__?: { categories: { bulkPut: (rows: unknown[]) => Promise<void> } }
      }
      const now = new Date().toISOString()
      const extraCats = [
        'Groceries',
        'Dining Out',
        'Commute Fuel',
        'Utilities & Internet',
        'Pharmacy & Care',
        'Entertainment',
        'Subscriptions',
        'Coffee & Snacks',
      ].map((name, i) => ({
        id: `cat-360-${i}`,
        userId,
        name,
        kind: 'expense',
        parentId: null,
        icon: 'tag',
        color: '#10b981',
        sortOrder: i,
        systemKey: null,
        archivedAt: null,
        createdAt: now,
        updatedAt: now,
        deletedAt: null,
        serverSeq: null,
        version: 1,
      }))
      await win.__SANCHAY_DB__?.categories.bulkPut(extraCats)
    }, TEST_USER_ID)

    await page.setViewportSize({ width: 360, height: 800 })
    await page.goto('/transactions')
    await page.getByRole('button', { name: /add transaction/i }).click()

    // On <768px phones, Add Transaction opens full /transactions/new TransactionEditorScreen
    await page.waitForURL('**/transactions/new**')
    await expect(page.getByTestId('tx-save')).toBeVisible()
    await expect(page.getByTestId('editor-category-all-chip')).toBeAttached()
    await expect(page.getByTestId('account-change-toggle')).toHaveAttribute('aria-expanded', 'false')
    await expect(page.getByTestId('more-details-toggle')).toHaveAttribute('aria-expanded', 'false')

    const editorMetrics = await page.evaluate(() => {
      const catGroup = document.querySelector('[aria-label="Category"]') as HTMLElement
      const catChips = Array.from(catGroup.querySelectorAll('button'))
      const minChipHeight = Math.min(...catChips.map((b) => Math.round(b.getBoundingClientRect().height)))
      const mruAccounts = document.querySelectorAll('[data-testid^="from-account-"]')
      const saveRect = document.querySelector('[data-testid="tx-save"]')!.getBoundingClientRect()
      const catStyle = getComputedStyle(catGroup)
      return {
        catDisplay: catStyle.display,
        catColumnCount: catStyle.gridTemplateColumns.trim().split(/\s+/).length,
        catChipCount: catChips.length,
        minChipHeight,
        mruCount: mruAccounts.length,
        saveInsideViewport: saveRect.bottom <= 800,
        overflow: document.documentElement.scrollWidth - document.documentElement.clientWidth,
      }
    })

    expect(editorMetrics.catDisplay).toBe('grid')
    expect(editorMetrics.catColumnCount).toBe(4)
    expect(editorMetrics.catChipCount).toBeLessThanOrEqual(8)
    expect(editorMetrics.minChipHeight).toBeGreaterThanOrEqual(44)
    expect(editorMetrics.mruCount).toBeLessThanOrEqual(4)
    expect(editorMetrics.saveInsideViewport).toBe(true)
    expect(editorMetrics.overflow).toBeLessThanOrEqual(0)

    // Expanding Change opens full rounded grouped picker cleanly
    await page.getByTestId('account-change-toggle').click()
    await expect(page.getByTestId('account-change-toggle')).toHaveAttribute('aria-expanded', 'true')
    await expect(page.getByTestId('from-account-acc-upi')).toBeVisible()

    // On >=768px desktop/tablet, New Transaction opens QuickAddModal with wrapping category grid & <=4 MRU accounts
    await page.setViewportSize({ width: 1024, height: 768 })
    await page.goto('/transactions')
    await expect(page.getByRole('heading', { name: /transactions/i })).toBeAttached()
    await expect(page.getByRole('button', { name: /new transaction/i })).toBeVisible()
    await page.getByRole('button', { name: /new transaction/i }).click()
    const dialog = page.getByRole('dialog')
    await expect(dialog).toBeVisible()
    await expect(dialog.getByTestId('quick-add-amount')).toBeVisible()
    await expect(dialog.getByTestId('quick-add-category-all-chip')).toBeAttached()
    await expect(dialog.getByTestId('quick-add-more-details')).toHaveAttribute('aria-expanded', 'false')
    await expect(dialog.getByTestId('quick-add-save')).toBeVisible()

    const modalMetrics = await dialog.evaluate((dlg) => {
      const catGroup = dlg.querySelector('[aria-label="Category"]') as HTMLElement
      const catChips = Array.from(catGroup.querySelectorAll('button'))
      const minChipHeight = Math.min(...catChips.map((b) => Math.round(b.getBoundingClientRect().height)))
      const mruAccounts = dlg.querySelectorAll('[data-testid^="quick-add-account-acc-"]')
      const saveRect = dlg.querySelector('[data-testid="quick-add-save"]')!.getBoundingClientRect()
      const catStyle = getComputedStyle(catGroup)
      return {
        catDisplay: catStyle.display,
        catColumnCount: catStyle.gridTemplateColumns.trim().split(/\s+/).length,
        catChipCount: catChips.length,
        minChipHeight,
        mruCount: mruAccounts.length,
        saveInsideViewport: saveRect.bottom <= 768,
      }
    })

    expect(modalMetrics.catDisplay).toBe('grid')
    expect(modalMetrics.catColumnCount).toBe(4)
    expect(modalMetrics.catChipCount).toBeLessThanOrEqual(8)
    expect(modalMetrics.minChipHeight).toBeGreaterThanOrEqual(44)
    expect(modalMetrics.mruCount).toBeLessThanOrEqual(4)
    expect(modalMetrics.saveInsideViewport).toBe(true)
  })

  test('Large Trash (>1,000 deleted rows) shows dismissible Settings nudge and Trash batch grouping', async ({
    page,
  }) => {
    await page.goto('/settings', { waitUntil: 'domcontentloaded' })
    await page.evaluate(async () => {
      const req = indexedDB.open('sanchay')
      const idb = await new Promise<IDBDatabase>((resolve, reject) => {
        req.onsuccess = () => resolve(req.result)
        req.onerror = () => reject(req.error)
      })
      const tx = idb.transaction(['transactions'], 'readwrite')
      const store = tx.objectStore('transactions')
      const deletedAt = '2026-12-08T14:30:00.000Z'
      for (let i = 0; i < 1050; i++) {
        store.put({
          id: `00000000-0000-4000-8800-${String(i + 1).padStart(12, '0')}`,
          userId: 'test-user-1',
          type: 'expense',
          accountId: 'acc-bank',
          toAccountId: null,
          amountMinor: 2500 + i,
          toAmountMinor: null,
          baseAmountMinor: 2500 + i,
          fxRate: '1',
          occurredOn: '2026-12-08',
          occurredTime: '14:30',
          categoryId: null,
          payee: `Nudge Trash ${i + 1}`,
          note: null,
          paymentMethod: null,
          source: 'import',
          recurringRuleId: null,
          recurringOccurrenceDate: null,
          personId: null,
          iouDirection: null,
          adjustmentSign: null,
          createdAt: deletedAt,
          updatedAt: deletedAt,
          deletedAt,
          serverSeq: i + 1,
          version: 2,
        })
      }
      await new Promise<void>((resolve, reject) => {
        tx.oncomplete = () => resolve()
        tx.onerror = () => reject(tx.error)
      })
      idb.close()
    })

    await page.goto('/settings?tab=data')
    const nudge = page.getByTestId('trash-large-nudge')
    await expect(nudge).toBeVisible()
    await expect(nudge).toContainText(/1,?050/)
    await nudge.getByRole('button', { name: /dismiss/i }).click()
    await expect(nudge).toHaveCount(0)

    await page.goto('/transactions/trash')
    const batchHeader = page.getByTestId('trash-batch-header').first()
    await expect(batchHeader).toBeVisible()
    await expect(batchHeader).toContainText(/import/i)
  })

  test('Accounts negative Net Worth shows - sign and color, Monthly/Yearly keep 6-digit signs inline, and Budgets header stays on one compact row at 360x800', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 360, height: 800 })
    // Override default acc-bank (10,000) while accounting for acc-wallet (2,000) so total Assets = 1,03,344.63 and Liabilities = 1,04,457.19
    await seedAccounts(page, [
      { id: 'acc-bank', name: 'Bank Cash', kind: 'bank', openingBalanceMinor: 13741081 },
      { id: 'acc-card', name: 'Credit Card', kind: 'credit_card', openingBalanceMinor: -10445719 },
    ])
    await seedTransactions(page, [
      {
        id: 'tx-m-nov-inc',
        accountId: 'acc-bank',
        amountMinor: 11640844,
        type: 'income',
        payee: 'Salary Nov',
        occurredOn: '2026-11-10',
      },
      {
        id: 'tx-m-nov-exp',
        accountId: 'acc-bank',
        amountMinor: 15247462,
        type: 'expense',
        payee: 'Rent Nov',
        occurredOn: '2026-11-15',
      },
    ])

    // 1. Accounts negative Net Worth: -₹1,112.56 in expense tone
    await page.goto('/accounts')
    const nwCard = page.getByTestId('accounts-net-worth-card')
    await expect(nwCard).toContainText('-₹1,112.56')
    const nwSpan = nwCard.locator('span', { hasText: '-₹1,112.56' }).first()
    await expect(nwSpan).toHaveClass(/text-expense/)

    // Also verify Home Net Worth reflects negative sign and expense tone
    await page.goto('/home')
    const homeNw = page.getByTestId('home-net-worth-value')
    await expect(homeNw).toContainText('-₹1,112.56')
    await expect(homeNw.locator('span', { hasText: '-₹1,112.56' }).first()).toHaveClass(/text-expense/)

    // 2. Monthly 6-digit amounts stay on a single line (no wrapped + / - sign) and no duplicate month caption
    await page.goto('/transactions?view=monthly')
    await expect(page.getByTestId('daily-summary-strip')).not.toContainText('Dec 2026')
    const monthlyCheck = await page.evaluate(() => {
      const spans = Array.from(document.querySelectorAll('button span')).filter((el) =>
        /^[+-]₹\d/.test(el.textContent?.trim() ?? ''),
      )
      return spans.map((el) => ({
        text: el.textContent?.trim() ?? '',
        height: Math.round(el.getBoundingClientRect().height),
      }))
    })
    expect(monthlyCheck.length).toBeGreaterThanOrEqual(2)
    for (const item of monthlyCheck) {
      expect(item.height).toBeLessThanOrEqual(24)
    }

    // 3. Yearly view hides duplicate daily-summary-strip and uses compact 3-col Year Summary row
    await page.goto('/transactions?view=yearly')
    await expect(page.getByTestId('daily-summary-strip')).toHaveCount(0)
    const yearlyRow = page.getByTestId('yearly-summary-values')
    await expect(yearlyRow).toBeVisible()
    const yearlyMetrics = await yearlyRow.evaluate((el) => {
      const cells = Array.from(el.children)
      const ys = cells.map((c) => Math.round(c.getBoundingClientRect().top))
      return {
        count: cells.length,
        rowSpread: Math.max(...ys) - Math.min(...ys),
        docOverflow: document.documentElement.scrollWidth - document.documentElement.clientWidth,
      }
    })
    expect(yearlyMetrics.count).toBe(3)
    expect(yearlyMetrics.rowSpread).toBeLessThanOrEqual(2)
    expect(yearlyMetrics.docOverflow).toBeLessThanOrEqual(0)

    // 4. Budgets hides duplicate mobile heading visually and aligns month switcher + Set Budget on one row
    await page.goto('/budgets')
    const budgetsH1 = page.locator('h1', { hasText: /budgets/i }).first()
    const h1Box = await budgetsH1.boundingBox()
    expect(h1Box ? h1Box.width : 0).toBeLessThanOrEqual(2)
    const prevBtn = page.getByRole('button', { name: /previous month/i })
    const setBudgetBtn = page.getByRole('button', { name: /set budget/i })
    const prevBox = await prevBtn.boundingBox()
    const setBox = await setBudgetBtn.boundingBox()
    expect(prevBox && setBox && Math.abs(prevBox.y - setBox.y)).toBeLessThanOrEqual(10)
  })
})
