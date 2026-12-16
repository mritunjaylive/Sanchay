import { describe, expect, it } from 'vitest'
import fc from 'fast-check'
import type { Account, Transaction } from '@sanchay/shared'
import { netWorth, netWorthSeries } from '../balance'

const dateArb = fc
  .tuple(
    fc.integer({ min: 2023, max: 2026 }),
    fc.integer({ min: 1, max: 12 }),
    fc.integer({ min: 1, max: 28 }),
  )
  .map(([y, m, d]) => `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`)

const accountArb = (idx: number): fc.Arbitrary<Account> =>
  fc.record({
    id: fc.constant(`acc-${idx}`),
    userId: fc.constant('user-1'),
    name: fc.constant(`Account ${idx}`),
    kind: fc.constantFrom('cash', 'bank', 'credit_card', 'loan', 'investment', 'other'),
    currency: fc.constantFrom('INR', 'USD'),
    openingBalanceMinor: fc.integer({ min: -500000, max: 1000000 }),
    openingDate: dateArb,
    creditLimitMinor: fc.constant(null),
    statementDay: fc.constant(null),
    dueDay: fc.constant(null),
    note: fc.constant(null),
    excludeFromNetWorth: fc.boolean(),
    icon: fc.constant('Landmark'),
    color: fc.constant('#10b981'),
    sortOrder: fc.constant(idx),
    archivedAt: fc.option(fc.constant('2026-01-01T00:00:00.000Z'), { nil: null }),
    currentValueMinor: fc.option(fc.integer({ min: 0, max: 2000000 }), { nil: null }),
    valuedAt: fc.constant(null),
    createdAt: fc.constant('2023-01-01T00:00:00.000Z'),
    updatedAt: fc.constant('2023-01-01T00:00:00.000Z'),
    deletedAt: fc.option(fc.constant('2026-02-01T00:00:00.000Z'), { nil: null }),
    serverSeq: fc.constant(1),
    version: fc.constant(1),
  }) as fc.Arbitrary<Account>

describe('netWorthSeries single-pass equivalence', () => {
  it('matches per-date netWorth(asOfDate) identically across random multi-currency portfolios and transfers', () => {
    const accountsArb = fc.tuple(accountArb(0), accountArb(1), accountArb(2), accountArb(3), accountArb(4))

    const txArb = fc
      .record({
        idx: fc.integer({ min: 1, max: 999999 }),
        type: fc.constantFrom('income', 'expense', 'transfer', 'adjustment'),
        accountIdx: fc.integer({ min: 0, max: 4 }),
        toAccountIdx: fc.integer({ min: 0, max: 4 }),
        amountMinor: fc.integer({ min: 0, max: 500000 }),
        toAmountMinor: fc.option(fc.integer({ min: 0, max: 500000 }), { nil: null }),
        occurredOn: dateArb,
        source: fc.constantFrom('manual', 'loan_schedule'),
        adjustmentSign: fc.constantFrom('+', '-'),
        deletedAt: fc.option(fc.constant('2026-05-01T00:00:00.000Z'), { nil: null }),
      })
      .map(
        (r): Transaction => ({
          id: `tx-${r.idx}`,
          userId: 'user-1',
          type: r.type,
          accountId: `acc-${r.accountIdx}`,
          toAccountId: r.type === 'transfer' ? `acc-${r.toAccountIdx}` : null,
          amountMinor: r.amountMinor,
          toAmountMinor: r.type === 'transfer' ? r.toAmountMinor : null,
          baseAmountMinor: r.amountMinor,
          fxRate: '1',
          occurredOn: r.occurredOn,
          occurredTime: null,
          categoryId: null,
          payee: null,
          note: null,
          paymentMethod: null,
          source: r.source,
          recurringRuleId: null,
          recurringOccurrenceDate: null,
          personId: null,
          iouDirection: null,
          adjustmentSign: r.type === 'adjustment' ? r.adjustmentSign : null,
          createdAt: '2023-01-01T00:00:00.000Z',
          updatedAt: '2023-01-01T00:00:00.000Z',
          deletedAt: r.deletedAt,
          serverSeq: 1,
          version: 1,
        }),
      )

    const getBaseAmount = (minor: number, currency: string) =>
      currency === 'USD' ? Math.round(minor * 84) : minor

    fc.assert(
      fc.property(
        accountsArb,
        fc.array(txArb, { minLength: 0, maxLength: 60 }),
        fc.array(dateArb, { minLength: 1, maxLength: 31 }),
        (accounts, txs, dates) => {
          const actual = netWorthSeries([...accounts], txs, dates, getBaseAmount)
          const expected = dates.map((d) => netWorth([...accounts], txs, getBaseAmount, d))
          expect(actual).toEqual(expected)
        },
      ),
      { numRuns: 150 },
    )
  })
})
