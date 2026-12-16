import React from 'react'
import { describe, it, expect, beforeEach, vi } from 'vitest'
import { act, renderHook, waitFor } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'

vi.mock('../../../pwa/register', () => ({
  registerSW: () => {},
  applyUpdate: async () => {},
  registerPeriodicSync: async () => {},
  initPWA: () => {},
  applyServiceWorkerUpdate: async () => {},
}))

import 'fake-indexeddb/auto'
import '../../../i18n/i18n'
import { db } from '../../../db/db'
import { useTransactionStore } from '../../../db/transactionStore'
import { subtractOneMonth, todayLocal } from '../../../domain/dates'
import { useTransactionList } from '../hooks/useTransactionList'
import type { Transaction } from '@sanchay/shared'

function makeTx(
  id: string,
  occurredOn: string,
  overrides: Partial<Transaction> = {},
): Transaction {
  const ts = `${occurredOn}T10:00:00.000Z`
  return {
    id,
    userId: 'user-1',
    type: 'expense',
    accountId: 'acc-1',
    toAccountId: null,
    amountMinor: 5000,
    toAmountMinor: null,
    baseAmountMinor: 5000,
    fxRate: '1',
    occurredOn,
    occurredTime: '10:00',
    categoryId: null,
    payee: id,
    note: null,
    paymentMethod: null,
    source: 'manual',
    recurringRuleId: null,
    recurringOccurrenceDate: null,
    personId: null,
    iouDirection: null,
    adjustmentSign: null,
    createdAt: ts,
    updatedAt: ts,
    deletedAt: null,
    serverSeq: null,
    version: 1,
    ...overrides,
  }
}

function createWrapper(initialEntry = '/transactions') {
  return function Wrapper({ children }: { children: React.ReactNode }) {
    return <MemoryRouter initialEntries={[initialEntry]}>{children}</MemoryRouter>
  }
}

describe('useTransactionList windowing, loadOlderMonth, and all-time search', () => {
  beforeEach(async () => {
    useTransactionStore.getState().reset()
    await db.transactions.clear()
    await db.accounts.clear()
    await db.categories.clear()
  })

  it('windows Daily view to current month + 2 previous months, extends 1 month via loadOlderMonth, and finds 2-year-old tx via debounced search & month navigation', async () => {
    const todayStr = todayLocal()
    const curYm = todayStr.substring(0, 7)
    const threeMonthsAgoYm = subtractOneMonth(subtractOneMonth(subtractOneMonth(curYm)))
    const twoYearsAgoYear = String(Number(curYm.substring(0, 4)) - 2)
    const twoYearsAgoYm = `${twoYearsAgoYear}-04`

    await db.transactions.bulkPut([
      makeTx('tx-recent', todayStr, { payee: 'Recent Coffee', amountMinor: 15000, baseAmountMinor: 15000 }),
      makeTx('tx-3mo', `${threeMonthsAgoYm}-15`, { payee: 'Three Months Ago', amountMinor: 20000, baseAmountMinor: 20000 }),
      makeTx('tx-2yr', `${twoYearsAgoYm}-10`, { payee: 'Ancient Bookstore', amountMinor: 42000, baseAmountMinor: 42000 }),
    ])

    const { result } = renderHook(() => useTransactionList(), {
      wrapper: createWrapper(),
    })

    await waitFor(() => {
      expect(result.current.isLoading).toBe(false)
    })

    // Default window includes tx-recent only (tx-3mo and tx-2yr are older than current+2 months)
    expect(result.current.filtered.map((t) => t.id)).toEqual(['tx-recent'])
    expect(result.current.hasOlderTransactions).toBe(true)

    // Extending window by 1 month brings in tx-3mo
    act(() => {
      result.current.loadOlderMonth()
    })
    await waitFor(() => {
      expect(result.current.filtered.map((t) => t.id)).toEqual(['tx-recent', 'tx-3mo'])
    })
    expect(result.current.hasOlderTransactions).toBe(true)

    // Searching finds tx-2yr across all time after the 200ms debounce
    act(() => {
      result.current.setSearchQuery('Ancient Bookstore')
    })
    await waitFor(() => {
      expect(result.current.filtered.map((t) => t.id)).toEqual(['tx-2yr'])
    })

    // Clear search -> returns to windowed view
    act(() => {
      result.current.clearAllFilters()
    })
    await waitFor(() => {
      expect(result.current.filtered.map((t) => t.id)).toEqual(['tx-recent', 'tx-3mo'])
    })

    // Navigating directly to the month 2 years ago shows tx-2yr AND computes accurate headerSummary
    act(() => {
      result.current.applyMonthFilter(twoYearsAgoYm)
    })
    await waitFor(() => {
      expect(result.current.filtered.map((t) => t.id)).toEqual(['tx-2yr'])
    })
    expect(result.current.headerSummary.expenseMinor).toBe(42000)
    expect(result.current.headerSummary.count).toBe(1)
  })
})
