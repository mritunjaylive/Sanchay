import { describe, it, expect } from 'vitest'
import type { Account, Transaction } from '@sanchay/shared'
import { getCreditCardSummary } from '../creditCards'

function makeCard(overrides: Partial<Account> = {}): Account {
  return {
    id: overrides.id ?? 'cc-1',
    userId: 'u-1',
    name: overrides.name ?? 'ICICI Card',
    kind: overrides.kind ?? 'credit_card',
    currency: 'INR',
    openingBalanceMinor: overrides.openingBalanceMinor ?? 0,
    openingBilledMinor: overrides.openingBilledMinor ?? 0,
    openingDate: overrides.openingDate ?? '2026-12-01',
    icon: null,
    color: null,
    sortOrder: 0,
    archivedAt: null,
    excludeFromNetWorth: false,
    creditLimitMinor: overrides.creditLimitMinor ?? 10_000_00, // ₹1,00,000
    statementDay: overrides.statementDay === undefined ? 15 : overrides.statementDay,
    dueDay: overrides.dueDay === undefined ? 5 : overrides.dueDay,
    note: null,
    createdAt: '2026-12-01T00:00:00Z',
    updatedAt: '2026-12-01T00:00:00Z',
    deletedAt: null,
    serverSeq: null,
    version: 1,
  }
}

function makeTx(overrides: Partial<Transaction>): Transaction {
  return {
    id: overrides.id ?? 'tx-1',
    userId: 'u-1',
    type: overrides.type ?? 'expense',
    accountId: overrides.accountId ?? 'cc-1',
    toAccountId: overrides.toAccountId ?? null,
    amountMinor: overrides.amountMinor ?? 0,
    toAmountMinor: overrides.toAmountMinor ?? null,
    baseAmountMinor: overrides.baseAmountMinor ?? overrides.amountMinor ?? 0,
    fxRate: '1',
    occurredOn: overrides.occurredOn ?? '2026-12-05',
    occurredTime: null,
    categoryId: null,
    payee: null,
    note: null,
    paymentMethod: null,
    recurringRuleId: null,
    recurringOccurrenceDate: null,
    adjustmentSign: overrides.adjustmentSign ?? null,
    source: 'manual',
    createdAt: '2026-12-05T00:00:00Z',
    updatedAt: '2026-12-05T00:00:00Z',
    deletedAt: overrides.deletedAt ?? null,
    serverSeq: null,
    version: 1,
  }
}

describe('getCreditCardSummary (Billed Payable vs Unbilled Outstanding)', () => {
  it('places new expenses in unbilledMinor when card opens before billing date with 0/0', () => {
    // statementDay 15, openingDate 2026-12-01 -> last statement was 2026-11-15 (< openingDate)
    const card = makeCard({ openingBalanceMinor: 0, openingBilledMinor: 0, openingDate: '2026-12-01' })
    const txs: Transaction[] = [
      makeTx({ id: 't1', type: 'expense', amountMinor: 2500_00, occurredOn: '2026-12-04' }),
    ]

    const summary = getCreditCardSummary(card, txs, '2026-12-06')
    expect(summary.payableMinor).toBe(0)
    expect(summary.unbilledMinor).toBe(2500_00)
    expect(summary.totalDebtMinor).toBe(2500_00)
  })

  it('keeps mid-cycle opening billed separate from unbilled spends before next statement', () => {
    const openingBilled = 5000_00 // ₹5,000
    const openingUnbilled = 2000_00 // ₹2,000
    const card = makeCard({
      openingBilledMinor: openingBilled,
      openingBalanceMinor: -(openingBilled + openingUnbilled),
      openingDate: '2026-12-01',
    })

    const summary = getCreditCardSummary(card, [], '2026-12-06')
    expect(summary.payableMinor).toBe(5000_00)
    expect(summary.unbilledMinor).toBe(2000_00)
    expect(summary.totalDebtMinor).toBe(7000_00)
  })

  it('reduces payableMinor first on partial/full payment, and overpayment reduces unbilledMinor', () => {
    const card = makeCard({
      openingBilledMinor: 5000_00,
      openingBalanceMinor: -7000_00,
      openingDate: '2026-12-01',
    })

    // Partial ₹2,000 payment -> payable drops to ₹3,000, unbilled stays ₹2,000
    const partial = makeTx({
      id: 'pay-1',
      type: 'transfer',
      accountId: 'bank-1',
      toAccountId: 'cc-1',
      amountMinor: 2000_00,
      toAmountMinor: 2000_00,
      occurredOn: '2026-12-03',
    })
    const afterPartial = getCreditCardSummary(card, [partial], '2026-12-06')
    expect(afterPartial.payableMinor).toBe(3000_00)
    expect(afterPartial.unbilledMinor).toBe(2000_00)
    expect(afterPartial.totalDebtMinor).toBe(5000_00)

    // Full ₹5,000 payment -> payable hits ₹0, unbilled stays ₹2,000
    const fullBilled = makeTx({ ...partial, id: 'pay-2', amountMinor: 5000_00, toAmountMinor: 5000_00 })
    const afterFull = getCreditCardSummary(card, [fullBilled], '2026-12-06')
    expect(afterFull.payableMinor).toBe(0)
    expect(afterFull.unbilledMinor).toBe(2000_00)

    // Overpayment ₹6,000 -> payable is ₹0, unbilled reduces to ₹1,000
    const overpay = makeTx({ ...partial, id: 'pay-3', amountMinor: 6000_00, toAmountMinor: 6000_00 })
    const afterOverpay = getCreditCardSummary(card, [overpay], '2026-12-06')
    expect(afterOverpay.payableMinor).toBe(0)
    expect(afterOverpay.unbilledMinor).toBe(1000_00)
    expect(afterOverpay.totalDebtMinor).toBe(1000_00)
  })

  it('rolls pre-statement opening + cycle expenses into payableMinor once statementDay passes', () => {
    const card = makeCard({
      openingBilledMinor: 5000_00,
      openingBalanceMinor: -7000_00,
      openingDate: '2026-12-01',
      statementDay: 15,
      dueDay: 5,
    })

    const preStatementSpend = makeTx({
      id: 'exp-before',
      type: 'expense',
      amountMinor: 1500_00,
      occurredOn: '2026-12-10',
    })
    const postStatementSpend = makeTx({
      id: 'exp-after',
      type: 'expense',
      amountMinor: 800_00,
      occurredOn: '2026-12-18',
    })

    // On Dec 20 (after statementDay Dec 15), 5000 + 2000 + 1500 = 8500 rolled into payable; 800 stays unbilled
    const summary = getCreditCardSummary(card, [preStatementSpend, postStatementSpend], '2026-12-20')
    expect(summary.lastStatementDate).toBe('2026-12-15')
    expect(summary.payableMinor).toBe(8500_00)
    expect(summary.unbilledMinor).toBe(800_00)
    expect(summary.totalDebtMinor).toBe(9300_00)
  })
})
