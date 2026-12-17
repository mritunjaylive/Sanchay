import { describe, it, expect, beforeEach, vi } from 'vitest'
import { render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'

vi.mock('../../../pwa/register', () => ({
  registerSW: () => {},
  applyUpdate: async () => {},
  registerPeriodicSync: async () => {},
  initPWA: () => {},
  applyServiceWorkerUpdate: async () => {},
}))

vi.mock('../services/pushService', () => ({
  pushService: {
    getSubscription: vi.fn().mockResolvedValue(null),
  },
}))

import 'fake-indexeddb/auto'
import '../../../i18n/i18n'
import { db } from '../../../db/db'
import { useSettingsStore } from '../../settings/stores/settingsStore'
import { ReminderBanners } from '../components/ReminderBanners'
import { NotificationCenter } from '../components/NotificationCenter'
import type { Transaction } from '@sanchay/shared'

function makeTx(id: string, occurredOn: string, deletedAt: string | null = null): Transaction {
  const now = new Date().toISOString()
  return {
    id,
    userId: 'user-1',
    type: 'expense',
    accountId: 'acc-1',
    toAccountId: null,
    amountMinor: 1000,
    toAmountMinor: null,
    baseAmountMinor: 1000,
    fxRate: '1',
    occurredOn,
    occurredTime: null,
    categoryId: null,
    payee: null,
    note: null,
    paymentMethod: null,
    source: 'manual',
    recurringRuleId: null,
    recurringOccurrenceDate: null,
    personId: null,
    iouDirection: null,
    adjustmentSign: null,
    createdAt: now,
    updatedAt: now,
    deletedAt,
    serverSeq: null,
    version: 1,
  }
}

describe('ReminderBanners indexed queries', () => {
  beforeEach(async () => {
    await db.transactions.clear()
    await db.kv.clear()
    useSettingsStore.setState({
      backupReminderDays: 7,
      dailyReminderEnabled: true,
      dailyReminderTime: '00:00',
    })
  })

  it('renders nothing when only soft-deleted transactions exist and uses indexed queries instead of full filter', async () => {
    const today = new Date()
    const todayStr = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}-${String(today.getDate()).padStart(2, '0')}`
    await db.transactions.put(makeTx('tx-deleted', todayStr, new Date().toISOString()))

    const orderBySpy = vi.spyOn(db.transactions, 'orderBy')
    const whereSpy = vi.spyOn(db.transactions, 'where')
    const toArraySpy = vi.spyOn(db.transactions, 'toArray')

    const { container } = render(
      <MemoryRouter>
        <ReminderBanners />
      </MemoryRouter>,
    )

    await waitFor(() => {
      expect(orderBySpy).toHaveBeenCalledWith('occurredOn')
      expect(whereSpy).toHaveBeenCalledWith('occurredOn')
    })
    expect(toArraySpy).not.toHaveBeenCalled()
    expect(container.textContent).toBe('')

    orderBySpy.mockRestore()
    whereSpy.mockRestore()
    toArraySpy.mockRestore()
  })

  it('shows daily nudge when past transactions exist but zero active transactions today, and hides when today has an active tx', async () => {
    const today = new Date()
    const todayStr = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}-${String(today.getDate()).padStart(2, '0')}`
    await db.transactions.put(makeTx('tx-old', '2025-01-15', null))

    render(
      <MemoryRouter>
        <ReminderBanners />
      </MemoryRouter>,
    )

    await waitFor(() => {
      expect(screen.getByText(/log today/i)).toBeInTheDocument()
    })

    // Adding an active transaction for today hides the daily nudge
    await db.transactions.put(makeTx('tx-today', todayStr, null))
    await waitFor(() => {
      expect(screen.queryByText(/log today/i)).not.toBeInTheDocument()
    })
  })

  it('shows slim backup reminder only on home surface and surfaces bell dot on non-home screens', async () => {
    await db.transactions.put(makeTx('tx-old', '2025-01-15', null))

    const { unmount } = render(
      <MemoryRouter initialEntries={['/home']}>
        <ReminderBanners surface="home" />
        <NotificationCenter />
      </MemoryRouter>,
    )

    await waitFor(() => {
      expect(screen.getByTestId('backup-reminder-banner')).toBeInTheDocument()
    })
    expect(screen.queryByTestId('notification-bell-dot')).not.toBeInTheDocument()
    unmount()

    render(
      <MemoryRouter initialEntries={['/transactions']}>
        <ReminderBanners surface="list" />
        <NotificationCenter />
      </MemoryRouter>,
    )

    await waitFor(() => {
      expect(screen.getByTestId('notification-bell-dot')).toBeInTheDocument()
    })
    expect(screen.queryByTestId('backup-reminder-banner')).not.toBeInTheDocument()
  })
})
