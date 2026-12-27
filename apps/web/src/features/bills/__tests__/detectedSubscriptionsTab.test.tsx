import { describe, expect, it, vi, beforeEach } from 'vitest'

vi.mock('../../../pwa/register', () => ({
  registerPeriodicSync: async () => {},
  initPWA: () => {},
  applyUpdate: async () => {},
}))

import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import type { Account, Transaction } from '@sanchay/shared'
import DetectedSubscriptionsTab from '../components/DetectedSubscriptionsTab'
import { db } from '../../../db/db'
import { useToastStore } from '../../../ui'

const USER_ID = '11111111-1111-4111-8111-111111111111'
const ACC_ID = '22222222-2222-4222-8222-222222222222'
const NOW = '2026-01-01T00:00:00.000Z'

const account: Account = {
  id: ACC_ID,
  userId: USER_ID,
  name: 'HDFC Card',
  kind: 'credit_card',
  currency: 'INR',
  openingBalanceMinor: 0,
  openingDate: '2025-01-01',
  icon: null,
  color: null,
  sortOrder: 0,
  archivedAt: null,
  excludeFromNetWorth: false,
  creditLimitMinor: null,
  statementDay: null,
  dueDay: null,
  note: null,
  createdAt: NOW,
  updatedAt: NOW,
  deletedAt: null,
  serverSeq: null,
  version: 1,
}

const transactions: Transaction[] = [
  { id: 't1', occurredOn: '2026-09-10', amountMinor: 10000 },
  { id: 't2', occurredOn: '2026-10-10', amountMinor: 10000 },
  { id: 't3', occurredOn: '2026-11-10', amountMinor: 14000 },
].map((t) => ({
  ...t,
  userId: USER_ID,
  type: 'expense' as const,
  accountId: ACC_ID,
  toAccountId: null,
  toAmountMinor: null,
  baseAmountMinor: t.amountMinor,
  fxRate: '1',
  occurredTime: null,
  categoryId: null,
  payee: 'Cloud Box',
  note: null,
  paymentMethod: null,
  adjustmentSign: null,
  recurringRuleId: null,
  recurringOccurrenceDate: null,
  source: 'manual' as const,
  personId: null,
  iouDirection: null,
  createdAt: NOW,
  updatedAt: NOW,
  deletedAt: null,
  serverSeq: null,
  version: 1,
}))

describe('DetectedSubscriptionsTab', () => {
  beforeEach(async () => {
    await db.wipeAll()
    useToastStore.setState({ toasts: [] })
  })

  it('renders price-increase badge, triggers Add to Bills callback, and supports Ignore + Undo', async () => {
    const user = userEvent.setup()
    const onAddToBills = vi.fn()

    render(
      <DetectedSubscriptionsTab
        userId={USER_ID}
        transactions={transactions}
        accounts={[account]}
        categories={[]}
        rules={[]}
        accountMap={new Map([[ACC_ID, account]])}
        categoryMap={new Map()}
        todayStr="2026-11-20"
        locale="en-IN"
        onAddToBills={onAddToBills}
      />,
    )

    expect(await screen.findByText('Cloud Box')).toBeInTheDocument()
    expect(screen.getByTestId('price-increase-badge')).toHaveTextContent('+40%')

    await user.click(screen.getByRole('button', { name: /add to bills/i }))
    expect(onAddToBills).toHaveBeenCalledTimes(1)
    expect(onAddToBills.mock.calls[0]![0]).toMatchObject({
      displayName: 'Cloud Box',
      latestAmountMinor: 14000,
      suggestedFreq: 'monthly',
      suggestedInterval: 1,
    })

    await user.click(screen.getByRole('button', { name: /^ignore$/i }))
    await waitFor(() => {
      expect(screen.queryByText('Cloud Box')).not.toBeInTheDocument()
    })

    const toasts = useToastStore.getState().toasts
    expect(toasts).toHaveLength(1)
    expect(toasts[0]?.action).toBeDefined()

    toasts[0]!.action!.onClick()
    expect(await screen.findByText('Cloud Box')).toBeInTheDocument()
  })
})
