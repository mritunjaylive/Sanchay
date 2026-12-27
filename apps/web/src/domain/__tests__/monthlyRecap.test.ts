import { describe, it, expect } from 'vitest'
import type { Budget, Category, RecurringRule, Transaction } from '@sanchay/shared'
import { buildMonthlyRecap, resolveDefaultRecapMonth } from '../monthlyRecap'
import { calculatePeriodSummary } from '../reports'

const USER = '11111111-1111-4111-8111-111111111111'
const ACC = '22222222-2222-4222-8222-222222222222'
const CAT_FOOD = '33333333-3333-4333-8333-333333333333'
const CAT_RENT = '44444444-4444-4444-8444-444444444444'
const NOW = '2026-12-27T10:00:00.000Z'

function makeCategory(id: string, name: string, color = '#10b981'): Category {
  return {
    id,
    userId: USER,
    name,
    kind: 'expense',
    parentId: null,
    icon: 'utensils',
    color,
    sortOrder: 0,
    archivedAt: null,
    systemKey: null,
    createdAt: NOW,
    updatedAt: NOW,
    deletedAt: null,
    serverSeq: 1,
    version: 1,
  }
}

function makeTx(
  id: string,
  overrides: Partial<Transaction> = {},
): Transaction {
  return {
    id,
    userId: USER,
    type: 'expense',
    accountId: ACC,
    amountMinor: 10000,
    occurredOn: '2026-12-10',
    occurredTime: null,
    categoryId: CAT_FOOD,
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
    createdAt: NOW,
    updatedAt: NOW,
    deletedAt: null,
    serverSeq: 1,
    version: 1,
    ...overrides,
  }
}

describe('monthlyRecap domain', () => {
  it('defaults to the previous month during days 1-7 of the user month and respects monthStartDay', () => {
    // Standard calendar month (monthStartDay = 1)
    expect(resolveDefaultRecapMonth('2026-12-01', 1)).toEqual({
      label: '2026-11',
      isInProgress: false,
      daysElapsed: 1,
    })
    expect(resolveDefaultRecapMonth('2026-12-07', 1)).toEqual({
      label: '2026-11',
      isInProgress: false,
      daysElapsed: 7,
    })
    expect(resolveDefaultRecapMonth('2026-12-08', 1)).toEqual({
      label: '2026-12',
      isInProgress: true,
      daysElapsed: 8,
    })

    // Custom salary cycle (monthStartDay = 15)
    // Cycle "2026-12" runs 2026-12-15 -> 2027-01-14
    expect(resolveDefaultRecapMonth('2026-12-15', 15)).toEqual({
      label: '2026-11',
      isInProgress: false,
      daysElapsed: 1,
    })
    expect(resolveDefaultRecapMonth('2026-12-21', 15)).toEqual({
      label: '2026-11',
      isInProgress: false,
      daysElapsed: 7,
    })
    expect(resolveDefaultRecapMonth('2026-12-22', 15)).toEqual({
      label: '2026-12',
      isInProgress: true,
      daysElapsed: 8,
    })
    // Year rollover on day 3 of January (cycle "2026-12" still active)
    expect(resolveDefaultRecapMonth('2027-01-03', 1)).toEqual({
      label: '2026-12',
      isInProgress: false,
      daysElapsed: 3,
    })
  })

  it('compares an unfinished month against the SAME number of days of the previous month (not full month)', () => {
    const categories = [makeCategory(CAT_FOOD, 'Food'), makeCategory(CAT_RENT, 'Rent')]
    const transactions = [
      // Current unfinished month: Dec 1–12 (12 days elapsed)
      makeTx('c1', { occurredOn: '2026-12-02', amountMinor: 50000, baseAmountMinor: 50000, type: 'income', categoryId: null }),
      makeTx('c2', { occurredOn: '2026-12-05', amountMinor: 12000, baseAmountMinor: 12000, categoryId: CAT_FOOD }),
      makeTx('c3', { occurredOn: '2026-12-12', amountMinor: 8000, baseAmountMinor: 8000, categoryId: CAT_FOOD }),
      // Previous month days 1–12 (SHOULD be included in comparison)
      makeTx('p1', { occurredOn: '2026-11-04', amountMinor: 10000, baseAmountMinor: 10000, categoryId: CAT_FOOD }),
      makeTx('p2', { occurredOn: '2026-11-12', amountMinor: 5000, baseAmountMinor: 5000, categoryId: CAT_FOOD }),
      // Previous month days 13–30 (MUST BE EXCLUDED from same-days comparison!)
      makeTx('p3', { occurredOn: '2026-11-13', amountMinor: 90000, baseAmountMinor: 90000, categoryId: CAT_RENT }),
      makeTx('p4', { occurredOn: '2026-11-28', amountMinor: 40000, baseAmountMinor: 40000, categoryId: CAT_FOOD }),
    ]

    const recap = buildMonthlyRecap({
      transactions,
      categories,
      budgets: [],
      recurringRules: [],
      recurringOverrides: [],
      monthLabel: '2026-12',
      monthStartDay: 1,
      todayStr: '2026-12-12',
    })

    expect(recap.isInProgress).toBe(true)
    expect(recap.comparisonMode).toBe('same_days')
    expect(recap.daysElapsed).toBe(12)
    expect(recap.comparisonDays).toBe(12)
    expect(recap.effectiveEnd).toBe('2026-12-12')
    expect(recap.comparisonEnd).toBe('2026-11-12')

    // Previous comparison MUST equal Nov 1–12 (15,000), NOT full Nov (145,000)!
    expect(recap.summary.expenseMinor).toBe(20000)
    expect(recap.previousSummary.expenseMinor).toBe(15000)
    expect(recap.expenseDeltaMinor).toBe(5000)
    expect(recap.expenseDeltaPercent).toBe(33.3)
    expect(recap.biggestIncreaseCategory?.name).toBe('Food')
    expect(recap.biggestIncreaseCategory?.deltaMinor).toBe(5000)
    expect(recap.biggestDecreaseCategory).toBeNull()

    // Numbers match Stats domain calculation exactly
    const statsSummary = calculatePeriodSummary(transactions, '2026-12-01', '2026-12-12')
    expect(recap.summary).toEqual(statsSummary)
  })

  it('clamps same-days comparison cleanly when the previous month is shorter (March vs Feb)', () => {
    const recap = buildMonthlyRecap({
      transactions: [],
      categories: [],
      budgets: [],
      recurringRules: [],
      recurringOverrides: [],
      monthLabel: '2026-03',
      monthStartDay: 1,
      todayStr: '2026-03-30',
    })

    expect(recap.isInProgress).toBe(true)
    expect(recap.comparisonMode).toBe('same_days')
    expect(recap.daysElapsed).toBe(30)
    // 2026 is not a leap year → Feb has 28 days
    expect(recap.comparisonDays).toBe(28)
    expect(recap.comparisonEnd).toBe('2026-02-28')
  })

  it('computes completed month recap with full-month comparison, budgets, bills, biggest day, and biggest expense', () => {
    const categories = [makeCategory(CAT_FOOD, 'Food'), makeCategory(CAT_RENT, 'Rent', '#ef4444')]
    const ruleId = '55555555-5555-4555-8555-555555555555'
    const budgets: Budget[] = [
      {
        id: '66666666-6666-4666-8666-666666666666',
        userId: USER,
        categoryId: CAT_FOOD,
        amountMinor: 15000,
        effectiveFrom: '2026-11',
        rollover: false,
        alertThresholds: [80],
        createdAt: NOW,
        updatedAt: NOW,
        deletedAt: null,
        serverSeq: 1,
        version: 1,
      },
    ]
    const recurringRules: RecurringRule[] = [
      {
        id: ruleId,
        userId: USER,
        title: 'Rent',
        type: 'expense',
        accountId: ACC,
        toAccountId: null,
        amountMinor: 30000,
        categoryId: CAT_RENT,
        payee: 'Landlord',
        note: null,
        freq: 'monthly',
        interval: 1,
        byWeekday: null,
        byMonthDay: 5,
        startDate: '2026-10-05',
        endDate: null,
        maxCount: null,
        mode: 'auto_post',
        remindDaysBefore: 2,
        pausedAt: null,
        createdAt: NOW,
        updatedAt: NOW,
        deletedAt: null,
        serverSeq: 1,
        version: 1,
      },
    ]
    const transactions = [
      makeTx('n1', { occurredOn: '2026-11-01', type: 'income', amountMinor: 100000, baseAmountMinor: 100000, categoryId: null, payee: 'Employer' }),
      makeTx('n2', { occurredOn: '2026-11-05', amountMinor: 30000, baseAmountMinor: 30000, categoryId: CAT_RENT, payee: 'Landlord', recurringRuleId: ruleId, recurringOccurrenceDate: '2026-11-05' }),
      makeTx('n3', { occurredOn: '2026-11-10', amountMinor: 12000, baseAmountMinor: 12000, categoryId: CAT_FOOD, payee: 'Swiggy' }),
      makeTx('n4', { occurredOn: '2026-11-10', amountMinor: 8000, baseAmountMinor: 8000, categoryId: CAT_FOOD, payee: 'Zomato' }),
      // Excluded transfer and person entry must not affect totals or biggest expense
      makeTx('n5', { occurredOn: '2026-11-12', type: 'transfer', amountMinor: 999999, baseAmountMinor: 999999, categoryId: null }),
      makeTx('n6', { occurredOn: '2026-11-14', type: 'expense', amountMinor: 888888, baseAmountMinor: 888888, personId: '77777777-7777-4777-8777-777777777777', iouDirection: 'lent' }),
      // Full previous month (Oct)
      makeTx('o1', { occurredOn: '2026-10-20', amountMinor: 40000, baseAmountMinor: 40000, categoryId: CAT_RENT }),
    ]

    const recap = buildMonthlyRecap({
      transactions,
      categories,
      budgets,
      recurringRules,
      recurringOverrides: [],
      monthLabel: '2026-11',
      monthStartDay: 1,
      todayStr: '2026-12-03',
    })

    expect(recap.isInProgress).toBe(false)
    expect(recap.comparisonMode).toBe('full_month')
    expect(recap.comparisonEnd).toBe('2026-10-31')
    expect(recap.summary.incomeMinor).toBe(100000)
    expect(recap.summary.expenseMinor).toBe(50000)
    expect(recap.summary.netSavingsMinor).toBe(50000)
    expect(recap.previousSummary.expenseMinor).toBe(40000)
    expect(recap.biggestDay).toEqual({ date: '2026-11-05', expenseMinor: 30000, count: 1 })
    expect(recap.biggestExpense?.transactionId).toBe('n2')
    expect(recap.budgetSummary.totalBudgets).toBe(1)
    expect(recap.budgetSummary.overCount).toBe(1)
    expect(recap.billsSummary).toEqual({ totalDue: 1, paidCount: 1, missedCount: 0 })
  })

  it('lists unpaid upcoming dues for the next 30 days sorted by date, excluding paid, paused, and out-of-window rules', () => {
    const baseRule: Omit<RecurringRule, 'id' | 'title' | 'byMonthDay' | 'startDate' | 'amountMinor' | 'pausedAt' | 'deletedAt'> = {
      userId: USER,
      type: 'expense',
      accountId: ACC,
      toAccountId: null,
      categoryId: CAT_RENT,
      payee: 'Provider',
      note: null,
      freq: 'monthly',
      interval: 1,
      byWeekday: null,
      endDate: null,
      maxCount: null,
      mode: 'remind_only',
      remindDaysBefore: 2,
      createdAt: NOW,
      updatedAt: NOW,
      serverSeq: 1,
      version: 1,
    }
    const rules: RecurringRule[] = [
      { ...baseRule, id: '55555555-0000-4000-8000-000000000001', title: 'Internet', byMonthDay: 29, startDate: '2026-10-29', amountMinor: 99900, pausedAt: null, deletedAt: null },
      { ...baseRule, id: '55555555-0000-4000-8000-000000000002', title: 'Rent', byMonthDay: 5, startDate: '2026-10-05', amountMinor: 2500000, pausedAt: null, deletedAt: null },
      { ...baseRule, id: '55555555-0000-4000-8000-000000000003', title: 'Already Paid', byMonthDay: 28, startDate: '2026-10-28', amountMinor: 50000, pausedAt: null, deletedAt: null },
      { ...baseRule, id: '55555555-0000-4000-8000-000000000004', title: 'Paused Gym', byMonthDay: 30, startDate: '2026-10-30', amountMinor: 150000, pausedAt: NOW, deletedAt: null },
      { ...baseRule, id: '55555555-0000-4000-8000-000000000005', title: 'Yearly Later', freq: 'yearly', byMonthDay: 15, startDate: '2026-06-15', amountMinor: 500000, pausedAt: null, deletedAt: null },
    ]
    const transactions: Transaction[] = [
      makeTx('paid-occ', {
        occurredOn: '2026-12-28',
        recurringRuleId: '55555555-0000-4000-8000-000000000003',
        recurringOccurrenceDate: '2026-12-28',
        amountMinor: 50000,
        baseAmountMinor: 50000,
      }),
    ]

    const recap = buildMonthlyRecap({
      transactions,
      categories: [],
      budgets: [],
      recurringRules: rules,
      recurringOverrides: [],
      monthLabel: '2026-12',
      monthStartDay: 1,
      todayStr: '2026-12-27',
    })

    expect(recap.upcomingDues).toEqual([
      {
        ruleId: '55555555-0000-4000-8000-000000000001',
        title: 'Internet',
        dueDate: '2026-12-29',
        amountMinor: 99900,
        type: 'expense',
      },
      {
        ruleId: '55555555-0000-4000-8000-000000000002',
        title: 'Rent',
        dueDate: '2027-01-05',
        amountMinor: 2500000,
        type: 'expense',
      },
    ])
  })
})
