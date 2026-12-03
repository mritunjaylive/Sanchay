import { describe, it, expect } from 'vitest'
import { calculateCategoryBreakdown } from '../reports'
import { calculateBudgetStatus } from '../budgets'
import type { Budget, Category, Transaction, TransactionSplit } from '@sanchay/shared'

const USER_ID = '22222222-2222-7222-8222-222222222222'
const ACC_ID = '11111111-1111-7111-8111-111111111111'
const CAT_FOOD = '33333333-3333-7333-8333-333333333333'
const CAT_HOME = '44444444-4444-7444-8444-444444444444'

const now = '2026-10-01T00:00:00.000Z'

const categories: Category[] = [
  {
    id: CAT_FOOD,
    userId: USER_ID,
    name: 'Groceries',
    kind: 'expense',
    parentId: null,
    icon: 'shopping-cart',
    color: '#10b981',
    sortOrder: 0,
    systemKey: null,
    archivedAt: null,
    createdAt: now,
    updatedAt: now,
    deletedAt: null,
    serverSeq: 1,
    version: 1,
  },
  {
    id: CAT_HOME,
    userId: USER_ID,
    name: 'Household',
    kind: 'expense',
    parentId: null,
    icon: 'home',
    color: '#3b82f6',
    sortOrder: 1,
    systemKey: null,
    archivedAt: null,
    createdAt: now,
    updatedAt: now,
    deletedAt: null,
    serverSeq: 2,
    version: 1,
  },
]

const splitTx: Transaction = {
  id: '55555555-5555-7555-8555-555555555555',
  userId: USER_ID,
  type: 'expense',
  accountId: ACC_ID,
  amountMinor: 100_000, // Rs 1,000.00
  baseAmountMinor: 100_000,
  fxRate: null,
  occurredOn: '2026-10-10',
  occurredTime: null,
  categoryId: CAT_FOOD,
  toAccountId: null,
  toAmountMinor: null,
  payee: 'Supermarket',
  note: null,
  paymentMethod: null,
  recurringRuleId: null,
  recurringOccurrenceDate: null,
  source: 'manual',
  adjustmentSign: null,
  createdAt: now,
  updatedAt: now,
  deletedAt: null,
  serverSeq: 3,
  version: 1,
}

const splits: TransactionSplit[] = [
  {
    id: '66666666-6666-7666-8666-666666666661',
    userId: USER_ID,
    transactionId: splitTx.id,
    categoryId: CAT_FOOD,
    amountMinor: 60_000,
    note: 'Produce',
    createdAt: now,
    updatedAt: now,
    deletedAt: null,
    serverSeq: 4,
    version: 1,
  },
  {
    id: '66666666-6666-7666-8666-666666666662',
    userId: USER_ID,
    transactionId: splitTx.id,
    categoryId: CAT_HOME,
    amountMinor: 40_000,
    note: 'Cleaning supplies',
    createdAt: now,
    updatedAt: now,
    deletedAt: null,
    serverSeq: 5,
    version: 1,
  },
]

describe('Split transaction attribution (reports & budgets)', () => {
  it('attributes category breakdown to split categories without double counting parent', () => {
    const breakdown = calculateCategoryBreakdown(
      [splitTx],
      categories,
      '2026-10-01',
      '2026-10-31',
      'expense',
      splits,
    )

    const food = breakdown.find((c) => c.categoryId === CAT_FOOD)
    const home = breakdown.find((c) => c.categoryId === CAT_HOME)

    expect(food?.amountMinor).toBe(60_000)
    expect(home?.amountMinor).toBe(40_000)
    expect(breakdown.reduce((sum, item) => sum + item.amountMinor, 0)).toBe(100_000)
  })

  it('attributes category budget progress to split portions', () => {
    const foodBudget: Budget = {
      id: '77777777-7777-7777-8777-777777777771',
      userId: USER_ID,
      categoryId: CAT_FOOD,
      amountMinor: 100_000,
      effectiveFrom: '2026-10',
      rollover: false,
      alertThresholds: [80, 100],
      createdAt: now,
      updatedAt: now,
      deletedAt: null,
      serverSeq: 6,
      version: 1,
    }
    const homeBudget: Budget = {
      ...foodBudget,
      id: '77777777-7777-7777-8777-777777777772',
      categoryId: CAT_HOME,
      amountMinor: 50_000,
    }

    const foodStatus = calculateBudgetStatus(
      foodBudget,
      [foodBudget, homeBudget],
      [splitTx],
      '2026-10-01',
      1,
      '2026-10-15',
      categories,
      splits,
    )
    const homeStatus = calculateBudgetStatus(
      homeBudget,
      [foodBudget, homeBudget],
      [splitTx],
      '2026-10-01',
      1,
      '2026-10-15',
      categories,
      splits,
    )

    expect(foodStatus.spentMinor).toBe(60_000)
    expect(homeStatus.spentMinor).toBe(40_000)
  })
})
