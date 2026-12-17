import { describe, it, expect } from 'vitest'
import {
  getTimeOfDayBucket,
  suggestCategoryForTimeOfDay,
  rankQuickCategories,
  rankQuickAccounts,
} from '../suggestions'
import type { Account, Category, Transaction } from '@sanchay/shared'

function makeTx(overrides: Partial<Transaction>): Transaction {
  return {
    id: overrides.id ?? 'tx-1',
    userId: 'u-1',
    type: overrides.type ?? 'expense',
    accountId: overrides.accountId ?? 'acc-1',
    toAccountId: overrides.toAccountId ?? null,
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

function makeCat(id: string, kind: Category['kind'], sortOrder: number): Category {
  return {
    id,
    userId: 'u-1',
    name: id,
    kind,
    parentId: null,
    icon: null,
    color: null,
    sortOrder,
    systemKey: null,
    archivedAt: null,
    createdAt: '2026-01-01T00:00:00Z',
    updatedAt: '2026-01-01T00:00:00Z',
    deletedAt: null,
    serverSeq: null,
    version: 1,
  }
}

describe('rankQuickCategories', () => {
  it('ranks categories by 90-day weighted frequency + recency and falls back to sortOrder', () => {
    const cats: Category[] = [
      makeCat('cat-old', 'expense', 0),
      makeCat('cat-frequent', 'expense', 1),
      makeCat('cat-recent', 'expense', 2),
      makeCat('cat-never', 'expense', 3),
      makeCat('cat-income', 'income', 0),
    ]
    const txs: Transaction[] = [
      // Outside 90-day window (ignored relative to 2026-06-15)
      makeTx({ id: 'old1', categoryId: 'cat-old', occurredOn: '2026-01-01' }),
      makeTx({ id: 'old2', categoryId: 'cat-old', occurredOn: '2026-01-05' }),
      makeTx({ id: 'old3', categoryId: 'cat-old', occurredOn: '2026-01-10' }),
      // 3 uses ~30 days ago
      makeTx({ id: 'f1', categoryId: 'cat-frequent', occurredOn: '2026-05-15' }),
      makeTx({ id: 'f2', categoryId: 'cat-frequent', occurredOn: '2026-05-16' }),
      makeTx({ id: 'f3', categoryId: 'cat-frequent', occurredOn: '2026-05-17' }),
      // 1 use today (strong recency weight ~4, less than 3 * ~3 = ~9)
      makeTx({ id: 'r1', categoryId: 'cat-recent', occurredOn: '2026-06-15' }),
    ]

    const ranked = rankQuickCategories(txs, cats, 'expense', '2026-06-15', 8)
    expect(ranked.map((c) => c.id)).toEqual(['cat-frequent', 'cat-recent', 'cat-old', 'cat-never'])
  })

  it('respects limit and type filter when many categories exist', () => {
    const cats = Array.from({ length: 12 }, (_, i) => makeCat(`cat-${i}`, 'expense', i))
    const ranked = rankQuickCategories([], cats, 'expense', '2026-06-15', 6)
    expect(ranked).toHaveLength(6)
    expect(ranked.map((c) => c.id)).toEqual(['cat-0', 'cat-1', 'cat-2', 'cat-3', 'cat-4', 'cat-5'])
  })
})

function makeAcc(id: string, sortOrder: number, archivedAt: string | null = null): Account {
  return {
    id,
    userId: 'u-1',
    name: id,
    kind: 'bank',
    currency: 'INR',
    openingBalanceMinor: 0,
    openingDate: '2026-01-01',
    creditLimitMinor: null,
    statementDay: null,
    dueDay: null,
    note: null,
    excludeFromNetWorth: false,
    icon: null,
    color: null,
    sortOrder,
    archivedAt,
    createdAt: '2026-01-01T00:00:00Z',
    updatedAt: '2026-01-01T00:00:00Z',
    deletedAt: null,
    serverSeq: null,
    version: 1,
  }
}

describe('rankQuickAccounts', () => {
  it('ranks MRU accounts first, excludes archived accounts, and keeps includeAccountId visible', () => {
    const accs = [
      makeAcc('acc-0', 0),
      makeAcc('acc-1', 1),
      makeAcc('acc-2', 2),
      makeAcc('acc-3', 3),
      makeAcc('acc-4', 4),
      makeAcc('acc-archived', 5, '2026-05-01T00:00:00Z'),
    ]
    const txs: Transaction[] = [
      makeTx({ id: 't1', accountId: 'acc-3', occurredOn: '2026-06-15' }),
      makeTx({ id: 't2', accountId: 'acc-1', toAccountId: 'acc-4', type: 'transfer', occurredOn: '2026-06-14' }),
    ]

    const ranked = rankQuickAccounts(txs, accs, '2026-06-15', 3, 'acc-2')
    expect(ranked.map((a) => a.id)).toEqual(['acc-3', 'acc-1', 'acc-2'])
    expect(ranked.some((a) => a.id === 'acc-archived')).toBe(false)
  })
})
