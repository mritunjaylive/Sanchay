import { describe, it, expect, beforeEach, vi } from 'vitest'

vi.mock('../../../pwa/register', () => ({
  registerPeriodicSync: async () => {},
  initPWA: () => {},
  applyServiceWorkerUpdate: async () => {},
}))

import { render, screen, waitFor, fireEvent } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { db } from '../../../db/db'
import { useAuthStore } from '../../auth/stores/authStore'
import { useSettingsStore } from '../../settings/stores/settingsStore'
import LoansScreen from '../screens/LoansScreen'
import { TransactionRow } from '../../transactions/components/TransactionRow'
import { useReceiptTransactionIds } from '../../transactions/hooks/useReceiptTransactionIds'
import { BookmarkPillsBar } from '../../transactions/components/BookmarkPillsBar'
import { QuickAddModal } from '../../transactions/components/QuickAddModal'
import type { Transaction } from '@sanchay/shared'

describe('LoansScreen simulator overpayment & TransactionRow/BookmarkPills guards', () => {
  beforeEach(async () => {
    await db.accounts.clear()
    await db.loanTerms.clear()
    await db.transactions.clear()
    await db.attachments.clear()
    await db.pendingUploads.clear()

    useAuthStore.setState({
      session: { user: { id: 'user-1', email: 'test@example.com' } } as never,
      profile: {
        id: 'user-1',
        userId: 'user-1',
        displayName: 'Test User',
        baseCurrency: 'INR',
        locale: 'en-IN',
        monthStartDay: 1,
        onboardedAt: '2026-01-01T00:00:00.000Z',
        createdAt: '2026-01-01T00:00:00.000Z',
        updatedAt: '2026-01-01T00:00:00.000Z',
        deletedAt: null,
      } as never,
    })
    useSettingsStore.setState({
      baseCurrency: 'INR',
      locale: 'en-IN',
      hideBalances: false,
    })
  })

  it('excludes an overpaid borrowed loan from LoansScreen debt payoff simulator', async () => {
    await db.accounts.put({
      id: 'loan-1',
      userId: 'user-1',
      name: 'Overpaid Loan',
      kind: 'loan',
      currency: 'INR',
      openingBalanceMinor: -100000,
      openingBilledMinor: 0,
      openingDate: '2026-01-01',
      icon: null,
      color: null,
      sortOrder: 0,
      archivedAt: null,
      excludeFromNetWorth: false,
      creditLimitMinor: null,
      statementDay: null,
      dueDay: 5,
      note: null,
      createdAt: '2026-01-01T00:00:00Z',
      updatedAt: '2026-01-01T00:00:00Z',
      deletedAt: null,
      serverSeq: null,
      version: 1,
    })
    await db.loanTerms.put({
      id: 'terms-1',
      userId: 'user-1',
      accountId: 'loan-1',
      direction: 'borrowed',
      principalMinor: 100000,
      annualRateBps: 1200,
      rateType: 'reducing',
      tenureMonths: 12,
      startDate: '2026-01-01',
      firstEmiDate: '2026-02-05',
      emiMinor: 8885,
      paymentDay: 5,
      counterparty: null,
      interestCategoryId: null,
      createdAt: '2026-01-01T00:00:00Z',
      updatedAt: '2026-01-01T00:00:00Z',
      deletedAt: null,
      serverSeq: null,
      version: 1,
    })
    await db.transactions.put({
      id: 'tx-overpay-1',
      userId: 'user-1',
      type: 'transfer',
      accountId: 'bank-1',
      toAccountId: 'loan-1',
      amountMinor: 120000,
      toAmountMinor: 120000,
      baseAmountMinor: 120000,
      fxRate: '1',
      occurredOn: '2026-02-05',
      occurredTime: null,
      categoryId: null,
      payee: 'Settlement',
      note: null,
      paymentMethod: null,
      recurringRuleId: null,
      recurringOccurrenceDate: null,
      adjustmentSign: null,
      source: 'loan_schedule',
      createdAt: '2026-02-05T00:00:00Z',
      updatedAt: '2026-02-05T00:00:00Z',
      deletedAt: null,
      serverSeq: null,
      version: 1,
    })

    render(
      <MemoryRouter>
        <LoansScreen />
      </MemoryRouter>,
    )

    expect(await screen.findByText('Outstanding Principal')).toBeInTheDocument()
    expect(await screen.findByText('100% paid off')).toBeInTheDocument()
    expect(await screen.findByText(/Remaining:\s*₹0\.00/)).toBeInTheDocument()
    expect(screen.queryByText(/Debt Payoff Simulator/i)).not.toBeInTheDocument()
  })

  it('hides paperclip on TransactionRow when local-only attachment has no blob in pendingUploads', async () => {
    const tx: Transaction = {
      id: 'tx-orphan',
      userId: 'user-1',
      type: 'expense',
      accountId: 'acc-1',
      toAccountId: null,
      amountMinor: 5000,
      toAmountMinor: null,
      baseAmountMinor: 5000,
      fxRate: '1',
      occurredOn: '2026-12-01',
      occurredTime: null,
      categoryId: null,
      payee: 'Coffee Shop',
      note: null,
      paymentMethod: null,
      recurringRuleId: null,
      recurringOccurrenceDate: null,
      adjustmentSign: null,
      source: 'manual',
      createdAt: '2026-12-01T00:00:00Z',
      updatedAt: '2026-12-01T00:00:00Z',
      deletedAt: null,
      serverSeq: null,
      version: 1,
    }

    await db.attachments.put({
      id: 'att-orphan',
      userId: 'user-1',
      transactionId: 'tx-orphan',
      storagePath: 'local-only/receipts/tx-orphan/att-orphan.webp',
      mimeType: 'image/webp',
      sizeBytes: 1200,
      width: 600,
      height: 800,
      uploadState: 'pending',
      createdAt: '2026-12-01T00:00:00Z',
      updatedAt: '2026-12-01T00:00:00Z',
      deletedAt: null,
      serverSeq: null,
      version: 1,
    })

    function OrphanReceiptHarness() {
      const receiptIds = useReceiptTransactionIds([tx.id])
      return <TransactionRow transaction={tx} hasReceipt={receiptIds.has(tx.id)} />
    }

    render(
      <MemoryRouter>
        <OrphanReceiptHarness />
      </MemoryRouter>,
    )

    expect(await screen.findByText('Coffee Shop')).toBeInTheDocument()
    await waitFor(() => {
      expect(screen.queryByRole('button', { name: /view receipt photo/i })).not.toBeInTheDocument()
    })
  })

  it('renders top 5 bookmark pills and triggers callback on tap', () => {
    const onSelect = vi.fn()
    const bookmarks = Array.from({ length: 6 }, (_, i) => ({
      id: `bm-${i}`,
      label: `Template ${i + 1}`,
      type: 'expense' as const,
      amountMinor: (i + 1) * 1000,
      accountId: 'acc-1',
      createdAt: '2026-12-01T00:00:00Z',
    }))

    render(
      <BookmarkPillsBar
        bookmarks={bookmarks}
        fallbackCurrency="INR"
        locale="en-IN"
        onSelect={onSelect}
      />,
    )

    const buttons = screen.getAllByRole('button')
    expect(buttons).toHaveLength(5)
    expect(screen.queryByText(/Template 6/)).not.toBeInTheDocument()
    fireEvent.click(buttons[0]!)
    expect(onSelect).toHaveBeenCalledWith(bookmarks[0])
  })

  it('respects swipeActionsEnabled setting on TransactionRow', async () => {
    useSettingsStore.setState({ swipeActionsEnabled: true })
    const tx: Transaction = {
      id: 'tx-swipe-toggle',
      userId: 'user-1',
      type: 'expense',
      accountId: 'acc-1',
      toAccountId: null,
      amountMinor: 5000,
      toAmountMinor: null,
      baseAmountMinor: 5000,
      fxRate: '1',
      occurredOn: '2026-12-01',
      occurredTime: null,
      categoryId: null,
      payee: 'Tea Stall',
      note: null,
      paymentMethod: null,
      adjustmentSign: null,
      recurringRuleId: null,
      recurringOccurrenceDate: null,
      personId: null,
      source: 'manual',
      createdAt: '2026-12-01T00:00:00Z',
      updatedAt: '2026-12-01T00:00:00Z',
      deletedAt: null,
      serverSeq: null,
      version: 1,
    }

    const { container, rerender } = render(
      <MemoryRouter>
        <TransactionRow transaction={tx} onDelete={vi.fn()} onDuplicate={vi.fn()} />
      </MemoryRouter>,
    )

    expect(await screen.findByText('Tea Stall')).toBeInTheDocument()
    expect(container.querySelector('[data-swipe-row="true"]')).not.toBeNull()

    useSettingsStore.setState({ swipeActionsEnabled: false })
    rerender(
      <MemoryRouter>
        <TransactionRow transaction={tx} onDelete={vi.fn()} onDuplicate={vi.fn()} />
      </MemoryRouter>,
    )

    expect(container.querySelector('[data-swipe-row="true"]')).toBeNull()
  })

  it('renders QuickAddModal date, time, and payee in non-overlapping grid tracks when details expand', async () => {
    useSettingsStore.setState({ timeInputMode: 'always_show', quickAddShowDetails: false })
    render(
      <MemoryRouter>
        <QuickAddModal isOpen={true} onClose={vi.fn()} />
      </MemoryRouter>,
    )

    // Collapsed by default
    expect(screen.queryByPlaceholderText(/merchant or person/i)).not.toBeInTheDocument()
    // Expand More details
    const moreBtn = await screen.findByTestId('quick-add-more-details')
    moreBtn.click()

    const dateInput = await screen.findByLabelText(/date/i)
    const timeButton = screen.getByRole('button', { name: /^time$/i })
    const payeeInput = screen.getByPlaceholderText(/merchant or person/i)

    expect(dateInput).toHaveClass('min-w-0')
    expect(timeButton).toHaveClass('min-w-0')
    expect(payeeInput).toHaveClass('min-w-0')
  })
})
