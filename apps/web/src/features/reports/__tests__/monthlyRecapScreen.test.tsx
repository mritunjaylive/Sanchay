import React from 'react'
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'

vi.mock('../../../pwa/register', () => ({
  registerSW: vi.fn(),
  checkForUpdates: vi.fn(),
  subscribeUpdateStatus: () => () => {},
}))

import MonthlyRecapScreen from '../screens/MonthlyRecapScreen'
import { db } from '../../../db/db'
import { useAuthStore } from '../../auth/stores/authStore'
import { useSettingsStore } from '../../settings/stores/settingsStore'
import { useTransactionStore } from '../../../db/transactionStore'
import type { Category, Transaction } from '@sanchay/shared'

const USER = '11111111-1111-4111-8111-111111111111'
const ACC = '22222222-2222-4222-8222-222222222222'
const CAT = '33333333-3333-4333-8333-333333333333'

describe('MonthlyRecapScreen', () => {
  beforeEach(async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    // Day 15 of December -> defaults to current month "2026-12" labelled "So far"
    vi.setSystemTime(new Date(2026, 11, 15, 10, 0, 0))
    await db.wipeAll()

    const now = '2026-12-15T10:00:00.000Z'
    const cat: Category = {
      id: CAT,
      userId: USER,
      name: 'Food',
      kind: 'expense',
      parentId: null,
      icon: 'utensils',
      color: '#10b981',
      sortOrder: 0,
      archivedAt: null,
      systemKey: null,
      createdAt: now,
      updatedAt: now,
      deletedAt: null,
      serverSeq: 1,
      version: 1,
    }
    const txs: Transaction[] = [
      {
        id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
        userId: USER,
        type: 'expense',
        accountId: ACC,
        amountMinor: 25000,
        occurredOn: '2026-12-10',
        occurredTime: null,
        categoryId: CAT,
        toAccountId: null,
        toAmountMinor: null,
        payee: 'Swiggy',
        note: null,
        paymentMethod: null,
        fxRate: null,
        baseAmountMinor: 25000,
        recurringRuleId: null,
        recurringOccurrenceDate: null,
        personId: null,
        iouDirection: null,
        source: 'manual',
        adjustmentSign: null,
        createdAt: now,
        updatedAt: now,
        deletedAt: null,
        serverSeq: 1,
        version: 1,
      },
      {
        id: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
        userId: USER,
        type: 'expense',
        accountId: ACC,
        amountMinor: 10000,
        occurredOn: '2026-11-10',
        occurredTime: null,
        categoryId: CAT,
        toAccountId: null,
        toAmountMinor: null,
        payee: 'Swiggy',
        note: null,
        paymentMethod: null,
        fxRate: null,
        baseAmountMinor: 10000,
        recurringRuleId: null,
        recurringOccurrenceDate: null,
        personId: null,
        iouDirection: null,
        source: 'manual',
        adjustmentSign: null,
        createdAt: now,
        updatedAt: now,
        deletedAt: null,
        serverSeq: 1,
        version: 1,
      },
    ]

    await db.categories.put(cat)
    await db.transactions.bulkPut(txs)
    useTransactionStore.setState({ transactions: txs, status: 'ready' })
    useSettingsStore.setState({ baseCurrency: 'INR', locale: 'en-IN', hideBalances: false })
    useAuthStore.setState({
      profile: {
        id: USER,
        userId: USER,
        displayName: 'Alice',
        baseCurrency: 'INR',
        locale: 'en-IN',
        timeZone: 'Asia/Kolkata',
        theme: 'system',
        accent: 'emerald',
        defaultAccountId: null,
        hideBalances: false,
        weekStart: 1,
        monthStartDay: 1,
        onboardedAt: now,
        notificationPrefs: {},
        createdAt: now,
        updatedAt: now,
        deletedAt: null,
        serverSeq: 1,
        version: 1,
      },
    })
  })

  afterEach(() => {
    vi.useRealTimers()
  })

  it('renders current unfinished month labelled "So far" with same-days comparison and no Share button', async () => {
    render(
      <MemoryRouter initialEntries={['/reports/recap']}>
        <MonthlyRecapScreen />
      </MemoryRouter>,
    )

    await waitFor(() => {
      expect(screen.getByTestId('recap-so-far-badge')).toBeInTheDocument()
    })
    expect(screen.getByText(/Compared with first 15 days of/i)).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /share/i })).not.toBeInTheDocument()
    expect(screen.getAllByText('Food').length).toBeGreaterThanOrEqual(1)
    expect(screen.getAllByText('Swiggy').length).toBeGreaterThanOrEqual(1)
    // Single merged Highlights card
    const highlights = screen.getByTestId('recap-highlights-card')
    expect(highlights).toBeInTheDocument()
    // Spending increase (₹250 vs ₹100) must show a + sign, not -
    expect(within(highlights).getByText('+₹150.00')).toBeInTheDocument()
    expect(screen.queryByText('-₹150.00')).not.toBeInTheDocument()
    // Singular grammar for count === 1
    expect(screen.getByText('1 transaction')).toBeInTheDocument()
    expect(screen.getAllByText(/1 entry/).length).toBeGreaterThanOrEqual(1)
    expect(screen.queryByText(/1 entries/)).not.toBeInTheDocument()
  })

  it('shows upcoming unpaid dues for the next 30 days inside Bills & Recurring', async () => {
    const now = '2026-12-15T10:00:00.000Z'
    await db.recurringRules.put({
      id: '55555555-0000-4000-8000-000000000099',
      userId: USER,
      title: 'Fiber Internet',
      type: 'expense',
      accountId: ACC,
      toAccountId: null,
      amountMinor: 119900,
      categoryId: CAT,
      payee: 'Airtel',
      note: null,
      freq: 'monthly',
      interval: 1,
      byWeekday: null,
      byMonthDay: 20,
      startDate: '2026-11-20',
      endDate: null,
      maxCount: null,
      mode: 'remind_only',
      remindDaysBefore: 2,
      pausedAt: null,
      createdAt: now,
      updatedAt: now,
      deletedAt: null,
      serverSeq: 1,
      version: 1,
    })

    render(
      <MemoryRouter initialEntries={['/reports/recap']}>
        <MonthlyRecapScreen />
      </MemoryRouter>,
    )

    await waitFor(() => {
      expect(screen.getByTestId('recap-upcoming-dues')).toBeInTheDocument()
    })
    expect(screen.getByText('Fiber Internet')).toBeInTheDocument()
    expect(screen.getByText('₹1,199.00')).toBeInTheDocument()
  })

  it('masks KPI amounts and period/category deltas when hideBalances is enabled', async () => {
    useSettingsStore.setState({ hideBalances: true })
    render(
      <MemoryRouter initialEntries={['/reports/recap']}>
        <MonthlyRecapScreen />
      </MemoryRouter>,
    )

    await waitFor(() => {
      expect(screen.getByTestId('recap-so-far-badge')).toBeInTheDocument()
    })
    expect(screen.queryByText('+₹150.00')).not.toBeInTheDocument()
    expect(screen.queryByText(/₹250\.00/)).not.toBeInTheDocument()
    expect(screen.getAllByLabelText('Hidden Balance').length).toBeGreaterThanOrEqual(4)
  })
})
