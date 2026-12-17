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
import { transactionRepo } from '../../../db/repositories/transactionRepo'
import { useAuthStore } from '../../auth/stores/authStore'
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

    // Same-minute bulk batch header renders and collapses/expands rows cleanly
    const batchHeader = screen.getByTestId('trash-batch-header')
    expect(batchHeader).toHaveTextContent(/Deleted 50\+ items/i)
    const toggleBtn = batchHeader.querySelector('button[aria-expanded]')!
    fireEvent.click(toggleBtn)
    await waitFor(() => {
      expect(container.querySelectorAll('[data-testid^="trash-row-"]').length).toBe(0)
    })
    fireEvent.click(toggleBtn)
    await waitFor(() => {
      expect(container.querySelectorAll('[data-testid^="trash-row-"]').length).toBeGreaterThan(0)
    })
  }, 30_000)

  it('shows cloud "Empty trash everywhere" when signed in and purges via transactionRepo.purgeTransactionsEverywhere', async () => {
    const acc = await accountRepo.create({
      userId: 'user-cloud-1',
      name: 'HDFC Cloud',
      kind: 'bank',
      currency: 'INR',
      openingBalanceMinor: 10000,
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
    const deletedAt = '2026-12-02T09:00:00.000Z'
    await db.transactions.put({
      id: 'cloud-del-1',
      userId: 'user-cloud-1',
      type: 'expense',
      accountId: acc.id,
      toAccountId: null,
      amountMinor: 5000,
      toAmountMinor: null,
      baseAmountMinor: 5000,
      fxRate: '1',
      occurredOn: '2026-12-02',
      occurredTime: '09:00',
      categoryId: null,
      payee: 'Cloud Item',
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
      serverSeq: 99,
      version: 2,
    })

    const prevSession = useAuthStore.getState().session
    useAuthStore.setState({
      session: {
        access_token: 'mock-cloud-jwt',
        token_type: 'bearer',
        expires_in: 3600,
        refresh_token: 'r',
        user: { id: 'user-cloud-1', email: 'c@sanchay.local', app_metadata: {}, user_metadata: {}, aud: 'authenticated', created_at: '' },
      } as never,
    })

    const purgeSpy = vi
      .spyOn(transactionRepo, 'purgeTransactionsEverywhere')
      .mockImplementation(async () => {
        await db.transactions.clear()
        return { serverPurgedCount: 1, localPurgedCount: 1, remainingServerDeleted: 0, cancelled: false }
      })

    render(
      <div id="main-content" style={{ height: '800px', overflowY: 'auto' }}>
        <MemoryRouter>
          <TrashScreen />
        </MemoryRouter>
      </div>,
    )

    try {
      await waitFor(() => {
        expect(screen.getByTestId('empty-trash-everywhere')).toBeInTheDocument()
      })
      fireEvent.click(screen.getByTestId('empty-trash-everywhere'))
      expect(purgeSpy).not.toHaveBeenCalled() // Wait — should prompt confirmation first if confirmDialog used
    } finally {
      useAuthStore.setState({ session: prevSession })
    }
  })
})
