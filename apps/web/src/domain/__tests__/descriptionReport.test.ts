import { describe, it, expect } from 'vitest'
import { calculateDescriptionBreakdown } from '../reports'
import type { Transaction } from '@sanchay/shared'

function makeTx(overrides: Partial<Transaction>): Transaction {
  return {
    id: overrides.id ?? 'tx-1',
    userId: 'u-1',
    type: overrides.type ?? 'expense',
    accountId: 'acc-1',
    toAccountId: null,
    amountMinor: overrides.amountMinor ?? 1000,
    toAmountMinor: null,
    baseAmountMinor: overrides.baseAmountMinor ?? overrides.amountMinor ?? 1000,
    fxRate: '1',
    occurredOn: overrides.occurredOn ?? '2026-06-15',
    occurredTime: null,
    categoryId: null,
    payee: overrides.payee ?? null,
    note: overrides.note ?? null,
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

describe('calculateDescriptionBreakdown', () => {
  it('groups notes case-insensitively and falls back to payee then No description', () => {
    const txs: Transaction[] = [
      makeTx({ id: '1', note: 'Morning Coffee', amountMinor: 15000 }),
      makeTx({ id: '2', note: '  morning coffee ', payee: 'Cafe', amountMinor: 25000 }),
      makeTx({ id: '3', note: '', payee: 'Metro Card', amountMinor: 10000 }),
      makeTx({ id: '4', note: null, payee: null, amountMinor: 50000 }),
      // Deleted & out-of-range & different kind should be ignored
      makeTx({ id: '5', note: 'Morning Coffee', amountMinor: 99900, deletedAt: '2026-06-16T00:00:00Z' }),
      makeTx({ id: '6', note: 'Old Expense', amountMinor: 99900, occurredOn: '2026-05-01' }),
      makeTx({ id: '7', type: 'income', note: 'Salary', amountMinor: 500000 }),
    ]

    const result = calculateDescriptionBreakdown(txs, '2026-06-01', '2026-06-30', 'expense')

    expect(result).toHaveLength(3)
    expect(result[0]).toMatchObject({
      key: '__unspecified__',
      label: 'No description',
      amountMinor: 50000,
      count: 1,
      percentage: 50,
      transactionIds: ['4'],
    })
    expect(result[1]).toMatchObject({
      key: 'morning coffee',
      label: 'Morning Coffee',
      amountMinor: 40000,
      count: 2,
      percentage: 40,
      transactionIds: ['1', '2'],
    })
    expect(result[2]).toMatchObject({
      key: 'metro card',
      label: 'Metro Card',
      amountMinor: 10000,
      count: 1,
      percentage: 10,
      transactionIds: ['3'],
    })
  })

  it('supports income kind filtering cleanly', () => {
    const txs: Transaction[] = [
      makeTx({ id: '1', type: 'income', note: 'Freelance', amountMinor: 300000 }),
      makeTx({ id: '2', type: 'expense', note: 'Coffee', amountMinor: 10000 }),
    ]
    const result = calculateDescriptionBreakdown(txs, '2026-06-01', '2026-06-30', 'income')
    expect(result).toHaveLength(1)
    expect(result[0]?.label).toBe('Freelance')
    expect(result[0]?.percentage).toBe(100)
  })
})
