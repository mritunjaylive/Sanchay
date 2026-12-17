import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { render, screen, waitFor, fireEvent } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import 'fake-indexeddb/auto'

vi.mock('../../../pwa/register', () => ({
  registerSW: () => {},
  applyUpdate: async () => {},
  registerPeriodicSync: async () => {},
  initPWA: () => {},
  applyServiceWorkerUpdate: async () => {},
}))

import '../../../i18n/i18n'
import { db } from '../../../db/db'
import { accountRepo } from '../../../db/repositories/accountRepo'
import TrashScreen from '../screens/TrashScreen'

describe('TrashScreen virtualized & bounded DOM rendering', () => {
  beforeEach(async () => {
    await db.wipeAll()
    vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockReturnValue(800)
    vi.spyOn(HTMLElement.prototype, 'offsetWidth', 'get').mockReturnValue(390)
  })

  afterEach(() => {
    vi.restoreAllMocks()
  })

  it('renders only a bounded virtual window of 1,500 deleted rows and supports selectAllMatching without materializing IDs', async () => {
    const acc = await accountRepo.create({
      userId: 'user-trash-ui',
      name: 'HDFC Bank',
      kind: 'bank',
      currency: 'INR',
      openingBalanceMinor: 50000,
      openingDate: '2026-01-01',
      creditLimitMinor: null,
      statementDay: null,
      dueDay: null,
      note: null,
      excludeFromNetWorth: false,
      icon: 'Landmark',
      color: '#0f766e',
      sortOrder: 0,
      archivedAt: null,
    })

    const deletedAt = '2026-12-01T12:00:00.000Z'
    const batch = Array.from({ length: 1500 }, (_, i) => ({
      id: `ui-del-${String(i + 1).padStart(4, '0')}`,
      userId: 'user-trash-ui',
      type: 'expense' as const,
      accountId: acc.id,
      toAccountId: null,
      amountMinor: 10000 + i,
      toAmountMinor: null,
      baseAmountMinor: 10000 + i,
      fxRate: '1',
      occurredOn: '2026-12-01',
      occurredTime: '12:00',
      categoryId: null,
      payee: `Deleted Payee ${i + 1}`,
      note: null,
      paymentMethod: null,
      source: 'manual' as const,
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
    }))
    await db.transactions.bulkPut(batch)

    // Provide a mock #main-content scroll parent around TrashScreen
    const { container } = render(
      <div id="main-content" style={{ height: '800px', overflowY: 'auto' }}>
        <MemoryRouter>
          <TrashScreen />
        </MemoryRouter>
      </div>,
    )

    await waitFor(() => {
      expect(screen.getByTestId('trash-total-badge').textContent).toMatch(/1,?500/)
    })

    const renderedRows = container.querySelectorAll('[data-testid^="trash-row-"]')
    expect(renderedRows.length).toBeGreaterThan(0)
    expect(renderedRows.length).toBeLessThanOrEqual(30)

    // Select all 1,500 via mode flag & exclude 1 item
    fireEvent.click(screen.getByRole('button', { name: /Select all 1,?500/i }))
    expect(screen.getByText(/1,?500 selected/i)).toBeInTheDocument()

    const firstCheckbox = renderedRows[0]!.querySelector('button[aria-label="Select item"]')!
    fireEvent.click(firstCheckbox)
    expect(screen.getByText(/1,?499 selected/i)).toBeInTheDocument()
  }, 30_000)
})
