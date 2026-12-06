import { describe, it, expect } from 'vitest'
import { getTimeOfDayBucket, suggestCategoryForTimeOfDay } from '../suggestions'
import type { Transaction } from '@sanchay/shared'

function makeTx(overrides: Partial<Transaction>): Transaction {
  return {
    id: overrides.id ?? 'tx-1',
    userId: 'u-1',
    type: overrides.type ?? 'expense',
    accountId: 'acc-1',
    toAccountId: null,
    amountMinor: 1000,
    toAmountMinor: null,
    baseAmountMinor: 1000,
    fxRate: '1',
    occurredOn: overrides.occurredOn ?? '2026-06-15',
    occurredTime: overrides.occurredTime ?? '08:30',
    categoryId: overrides.categoryId ?? 'cat-coffee',
    payee: null,
    note: null,
    paymentMethod: null,
    recurringRuleId: null,
    recurringOccurrenceDate: null,
    adjustmentSign: null,
    source: 'manual',
    createdAt: '2026-06-15T10:00:00Z',
    updatedAt: '2026-06-15T10:00:00Z',
    deletedAt: overrides.deletedAt ?? null,
    serverSeq: null,
    version: 1,
  }
}

describe('time-of-day category suggestions', () => {
  it('classifies hours into morning, afternoon, evening, and night buckets', () => {
    expect(getTimeOfDayBucket('08:15')).toBe('morning')
    expect(getTimeOfDayBucket('13:45')).toBe('afternoon')
    expect(getTimeOfDayBucket('19:30')).toBe('evening')
    expect(getTimeOfDayBucket('23:10')).toBe('night')
    expect(getTimeOfDayBucket('02:00')).toBe('night')
    expect(getTimeOfDayBucket(null)).toBeNull()
  })

  it('suggests the dominant category for the matching time bucket and breaks ties by recency', () => {
    const txs: Transaction[] = [
      makeTx({ id: '1', occurredTime: '08:00', categoryId: 'cat-breakfast', occurredOn: '2026-06-10' }),
      makeTx({ id: '2', occurredTime: '09:30', categoryId: 'cat-breakfast', occurredOn: '2026-06-11' }),
      makeTx({ id: '3', occurredTime: '19:15', categoryId: 'cat-dinner', occurredOn: '2026-06-12' }),
      makeTx({ id: '4', occurredTime: '20:00', categoryId: 'cat-groceries', occurredOn: '2026-06-14' }),
      makeTx({ id: '5', occurredTime: '09:00', categoryId: 'cat-salary', type: 'income', occurredOn: '2026-06-15' }),
    ]

    expect(suggestCategoryForTimeOfDay(txs, '08:45', undefined, 'expense')).toBe('cat-breakfast')
    // Tie between cat-dinner and cat-groceries in evening -> most recent wins
    expect(suggestCategoryForTimeOfDay(txs, '20:15', undefined, 'expense')).toBe('cat-groceries')
    // Respects validCategoryIds allow-list
    expect(suggestCategoryForTimeOfDay(txs, '20:15', new Set(['cat-dinner']), 'expense')).toBe('cat-dinner')
    // Separates income vs expense
    expect(suggestCategoryForTimeOfDay(txs, '09:05', undefined, 'income')).toBe('cat-salary')
  })
})
