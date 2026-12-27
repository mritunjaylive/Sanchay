import { beforeEach, afterEach, describe, expect, it, vi } from 'vitest'
import { act, render, waitFor } from '@testing-library/react'
import { db } from '../../../db/db'
import { accountRepo } from '../../../db/repositories/accountRepo'
import { recurringRepo } from '../../../db/repositories/recurringRepo'
import { useAuthStore } from '../../auth/stores/authStore'
import { todayLocal } from '../../../domain/dates'
import { useRecurringScheduler } from '../hooks/useRecurringScheduler'

const USER_ID = '11111111-1111-4111-8111-111111111111'

function SchedulerHost() {
  useRecurringScheduler()
  return null
}

describe('useRecurringScheduler (dynamic recurringRepo import)', () => {
  beforeEach(async () => {
    await db.wipeAll()
    useAuthStore.setState({
      session: { user: { id: USER_ID, email: 'test@example.com' } } as never,
    })
  })

  afterEach(() => {
    vi.restoreAllMocks()
    useAuthStore.setState({ session: null })
  })

  it('posts due auto_post bill exactly once on startup and does not duplicate on resume', async () => {
    const todayStr = todayLocal()
    const account = await accountRepo.create({
      userId: USER_ID,
      name: 'Main Bank',
      kind: 'bank',
      currency: 'INR',
      openingBalanceMinor: 500000,
      openingDate: '2025-01-01',
      creditLimitMinor: null,
      statementDay: null,
      dueDay: null,
      excludeFromNetWorth: false,
      icon: null,
      color: null,
      sortOrder: 0,
      archivedAt: null,
      note: null,
    })

    const rule = await recurringRepo.createRule({
      userId: USER_ID,
      title: 'WiFi Bill',
      type: 'expense',
      accountId: account.id,
      toAccountId: null,
      amountMinor: 99900,
      categoryId: null,
      payee: 'ACT Fibernet',
      note: null,
      freq: 'monthly',
      interval: 1,
      byWeekday: null,
      byMonthDay: null,
      startDate: todayStr,
      endDate: null,
      maxCount: null,
      mode: 'auto_post',
      remindDaysBefore: 1,
      pausedAt: null,
    })

    const materializeSpy = vi.spyOn(recurringRepo, 'materializeDueOccurrences')

    const { unmount } = render(<SchedulerHost />)

    // Startup materialization posts the due occurrence exactly once
    await waitFor(
      async () => {
        const txs = await db.transactions.toArray()
        expect(txs).toHaveLength(1)
      },
      { timeout: 3000 },
    )

    const initialTxs = await db.transactions.toArray()
    expect(initialTxs[0]!.recurringRuleId).toBe(rule.id)
    expect(initialTxs[0]!.recurringOccurrenceDate).toBe(todayStr)
    expect(initialTxs[0]!.amountMinor).toBe(99900)
    expect(materializeSpy).toHaveBeenCalledTimes(1)

    // Resume (visibilitychange -> visible) re-runs safely and posts zero duplicates
    Object.defineProperty(document, 'visibilityState', {
      configurable: true,
      get: () => 'visible',
    })
    await act(async () => {
      document.dispatchEvent(new Event('visibilitychange'))
      await new Promise((r) => setTimeout(r, 80))
    })

    const afterFirstResume = await db.transactions.toArray()
    expect(afterFirstResume).toHaveLength(1)
    expect(afterFirstResume[0]!.id).toBe(initialTxs[0]!.id)

    // Second rapid resume burst still results in exactly one transaction
    await act(async () => {
      document.dispatchEvent(new Event('visibilitychange'))
      document.dispatchEvent(new Event('visibilitychange'))
      await new Promise((r) => setTimeout(r, 80))
    })

    const afterBurstResume = await db.transactions.toArray()
    expect(afterBurstResume).toHaveLength(1)
    expect(afterBurstResume[0]!.id).toBe(initialTxs[0]!.id)

    unmount()
  })

  it('cancels pending startup materialization on unmount', async () => {
    const materializeSpy = vi.spyOn(recurringRepo, 'materializeDueOccurrences')
    const { unmount } = render(<SchedulerHost />)
    unmount()

    await act(async () => {
      await new Promise((r) => setTimeout(r, 400))
    })
    expect(materializeSpy).not.toHaveBeenCalled()
  })
})
