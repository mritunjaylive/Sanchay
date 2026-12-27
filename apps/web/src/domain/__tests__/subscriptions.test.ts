import { describe, expect, it } from 'vitest'
import type {
  Account,
  Category,
  LoanTerms,
  RecurringRule,
  SubscriptionDecision,
  Transaction,
} from '@sanchay/shared'
import {
  buildSubscriptionFingerprint,
  detectSubscriptions,
} from '../subscriptions'

const USER_ID = '11111111-1111-4111-8111-111111111111'
const INR_ACC_ID = '22222222-2222-4222-8222-222222222222'
const USD_ACC_ID = '33333333-3333-4333-8333-333333333333'
const LOAN_ACC_ID = '44444444-4444-4444-8444-444444444444'
const CAT_ID = '55555555-5555-4555-8555-555555555555'

const BASE_TIME = '2026-01-01T00:00:00.000Z'

function makeAccount(overrides: Partial<Account> & { id: string; name: string }): Account {
  return {
    userId: USER_ID,
    kind: 'bank',
    currency: 'INR',
    openingBalanceMinor: 0,
    openingDate: '2024-01-01',
    icon: null,
    color: null,
    sortOrder: 0,
    archivedAt: null,
    excludeFromNetWorth: false,
    creditLimitMinor: null,
    statementDay: null,
    dueDay: null,
    note: null,
    createdAt: BASE_TIME,
    updatedAt: BASE_TIME,
    deletedAt: null,
    serverSeq: null,
    version: 1,
    ...overrides,
  }
}

function makeTx(
  overrides: Partial<Transaction> & { id: string; occurredOn: string; amountMinor: number },
): Transaction {
  return {
    userId: USER_ID,
    type: 'expense',
    accountId: INR_ACC_ID,
    toAccountId: null,
    toAmountMinor: null,
    baseAmountMinor: overrides.amountMinor,
    fxRate: '1',
    occurredTime: null,
    categoryId: CAT_ID,
    payee: 'Netflix',
    note: null,
    paymentMethod: null,
    adjustmentSign: null,
    recurringRuleId: null,
    recurringOccurrenceDate: null,
    source: 'manual',
    personId: null,
    iouDirection: null,
    createdAt: BASE_TIME,
    updatedAt: BASE_TIME,
    deletedAt: null,
    serverSeq: null,
    version: 1,
    ...overrides,
  }
}

function makeRule(overrides: Partial<RecurringRule> & { id: string; title: string }): RecurringRule {
  return {
    userId: USER_ID,
    type: 'expense',
    accountId: INR_ACC_ID,
    toAccountId: null,
    amountMinor: 64900,
    categoryId: CAT_ID,
    payee: overrides.title,
    note: null,
    freq: 'monthly',
    interval: 1,
    byWeekday: null,
    byMonthDay: null,
    startDate: '2026-01-15',
    endDate: null,
    maxCount: null,
    mode: 'remind_only',
    remindDaysBefore: 3,
    pausedAt: null,
    createdAt: BASE_TIME,
    updatedAt: BASE_TIME,
    deletedAt: null,
    serverSeq: null,
    version: 1,
    ...overrides,
  }
}

const accounts: Account[] = [
  makeAccount({ id: INR_ACC_ID, name: 'HDFC Savings', currency: 'INR' }),
  makeAccount({ id: USD_ACC_ID, name: 'USD Card', kind: 'credit_card', currency: 'USD' }),
  makeAccount({ id: LOAN_ACC_ID, name: 'Car Loan', kind: 'loan', currency: 'INR' }),
]

const categories: Category[] = [
  {
    id: CAT_ID,
    userId: USER_ID,
    name: 'Entertainment',
    kind: 'expense',
    parentId: null,
    icon: null,
    color: null,
    sortOrder: 0,
    archivedAt: null,
    systemKey: null,
    createdAt: BASE_TIME,
    updatedAt: BASE_TIME,
    deletedAt: null,
    serverSeq: null,
    version: 1,
  },
]

describe('detectSubscriptions', () => {
  it('requires 3 occurrences for weekly/monthly/quarterly/84-day and 2 for yearly', () => {
    const txs: Transaction[] = [
      // Monthly with only 2 -> NOT detected
      makeTx({ id: 'm1', payee: 'TwoOnly', occurredOn: '2026-10-10', amountMinor: 19900 }),
      makeTx({ id: 'm2', payee: 'TwoOnly', occurredOn: '2026-11-10', amountMinor: 19900 }),
      // Monthly with 3 -> detected
      makeTx({ id: 'n1', payee: 'Netflix', occurredOn: '2026-09-10', amountMinor: 64900 }),
      makeTx({ id: 'n2', payee: 'Netflix', occurredOn: '2026-10-10', amountMinor: 64900 }),
      makeTx({ id: 'n3', payee: 'Netflix', occurredOn: '2026-11-10', amountMinor: 64900 }),
      // Weekly with only 2 -> NOT detected
      makeTx({ id: 'w1', payee: 'WeakWeekly', occurredOn: '2026-11-01', amountMinor: 9900 }),
      makeTx({ id: 'w2', payee: 'WeakWeekly', occurredOn: '2026-11-08', amountMinor: 9900 }),
      // Yearly with 2 -> DETECTED
      makeTx({ id: 'y1', payee: 'Domain Renewal', occurredOn: '2025-11-05', amountMinor: 120000 }),
      makeTx({ id: 'y2', payee: 'Domain Renewal', occurredOn: '2026-11-05', amountMinor: 120000 }),
    ]

    const result = detectSubscriptions({
      transactions: txs,
      accounts,
      categories,
      recurringRules: [],
      todayStr: '2026-12-01',
    })

    const names = result.map((r) => r.displayName).sort()
    expect(names).toEqual(['Domain Renewal', 'Netflix'])
    const yearly = result.find((r) => r.displayName === 'Domain Renewal')!
    expect(yearly.cadence).toBe('yearly')
    expect(yearly.suggestedFreq).toBe('yearly')
    expect(yearly.suggestedInterval).toBe(1)
    expect(yearly.occurrenceCount).toBe(2)
    expect(yearly.monthlyCostMinor).toBe(10000)
    expect(yearly.yearlyCostMinor).toBe(120000)
  })

  it('detects weekly, quarterly, and 84-day plans and maps them to RecurringRule frequencies', () => {
    const txs: Transaction[] = [
      // Weekly (3 occurrences)
      makeTx({ id: 'wk1', payee: 'Gym Pass', occurredOn: '2026-11-01', amountMinor: 30000 }),
      makeTx({ id: 'wk2', payee: 'Gym Pass', occurredOn: '2026-11-08', amountMinor: 30000 }),
      makeTx({ id: 'wk3', payee: 'Gym Pass', occurredOn: '2026-11-15', amountMinor: 30000 }),
      // 84-day recharge plan (3 occurrences, exact 84-day intervals)
      makeTx({ id: 'd1', payee: 'Jio Prepaid', occurredOn: '2026-05-15', amountMinor: 85900 }),
      makeTx({ id: 'd2', payee: 'Jio Prepaid', occurredOn: '2026-08-07', amountMinor: 85900 }),
      makeTx({ id: 'd3', payee: 'Jio Prepaid', occurredOn: '2026-10-30', amountMinor: 85900 }),
      // Quarterly (3 occurrences, ~91-92 days apart)
      makeTx({ id: 'q1', payee: 'Club Dues', occurredOn: '2026-04-01', amountMinor: 250000 }),
      makeTx({ id: 'q2', payee: 'Club Dues', occurredOn: '2026-07-01', amountMinor: 250000 }),
      makeTx({ id: 'q3', payee: 'Club Dues', occurredOn: '2026-10-01', amountMinor: 250000 }),
    ]

    const result = detectSubscriptions({
      transactions: txs,
      accounts,
      recurringRules: [],
      todayStr: '2026-11-20',
    })

    const weekly = result.find((r) => r.displayName === 'Gym Pass')!
    expect(weekly.cadence).toBe('weekly')
    expect(weekly.suggestedFreq).toBe('weekly')
    expect(weekly.suggestedInterval).toBe(1)

    const plan84 = result.find((r) => r.displayName === 'Jio Prepaid')!
    expect(plan84.cadence).toBe('84_day')
    expect(plan84.suggestedFreq).toBe('daily')
    expect(plan84.suggestedInterval).toBe(84)

    const quarterly = result.find((r) => r.displayName === 'Club Dues')!
    expect(quarterly.cadence).toBe('quarterly')
    expect(quarterly.suggestedFreq).toBe('monthly')
    expect(quarterly.suggestedInterval).toBe(3)
  })

  it('handles late/weekend charges and one missed cycle', () => {
    const txs: Transaction[] = [
      // Jan 1 -> Feb 4 (34d, late/weekend) -> Apr 6 (61d, 1 missed cycle in March) -> May 4 (28d)
      makeTx({ id: 'l1', payee: 'Spotify', occurredOn: '2026-01-01', amountMinor: 11900 }),
      makeTx({ id: 'l2', payee: 'Spotify', occurredOn: '2026-02-04', amountMinor: 11900 }),
      makeTx({ id: 'l3', payee: 'Spotify', occurredOn: '2026-04-06', amountMinor: 11900 }),
      makeTx({ id: 'l4', payee: 'Spotify', occurredOn: '2026-05-04', amountMinor: 11900 }),
    ]

    const result = detectSubscriptions({
      transactions: txs,
      accounts,
      recurringRules: [],
      todayStr: '2026-05-20',
    })

    expect(result).toHaveLength(1)
    expect(result[0]!.cadence).toBe('monthly')
    expect(result[0]!.missedCycleDetected).toBe(true)
    expect(result[0]!.occurrenceCount).toBe(4)
  })

  it('flags a +40% price increase instead of dropping the subscription under 15% tolerance', () => {
    const txs: Transaction[] = [
      // Single latest +40% hike: 100.00 -> 100.00 -> 140.00
      makeTx({ id: 'p1', payee: 'Cloud Storage', occurredOn: '2026-09-05', amountMinor: 10000 }),
      makeTx({ id: 'p2', payee: 'Cloud Storage', occurredOn: '2026-10-05', amountMinor: 10000 }),
      makeTx({ id: 'p3', payee: 'Cloud Storage', occurredOn: '2026-11-05', amountMinor: 14000 }),
      // Multi-charge step-up +40%: 500 -> 500 -> 700 -> 700
      makeTx({ id: 's1', payee: 'Broadband', occurredOn: '2026-08-01', amountMinor: 50000 }),
      makeTx({ id: 's2', payee: 'Broadband', occurredOn: '2026-09-01', amountMinor: 50000 }),
      makeTx({ id: 's3', payee: 'Broadband', occurredOn: '2026-10-01', amountMinor: 70000 }),
      makeTx({ id: 's4', payee: 'Broadband', occurredOn: '2026-11-01', amountMinor: 70000 }),
      // Yearly 2-occurrence +40% hike
      makeTx({ id: 'yh1', payee: 'Annual VPN', occurredOn: '2025-11-01', amountMinor: 300000 }),
      makeTx({ id: 'yh2', payee: 'Annual VPN', occurredOn: '2026-11-01', amountMinor: 420000 }),
    ]

    const result = detectSubscriptions({
      transactions: txs,
      accounts,
      recurringRules: [],
      todayStr: '2026-11-20',
    })

    const cloud = result.find((r) => r.displayName === 'Cloud Storage')!
    expect(cloud.priceIncrease).toEqual({
      previousMinor: 10000,
      latestMinor: 14000,
      deltaMinor: 4000,
      deltaPercent: 40,
    })

    const bb = result.find((r) => r.displayName === 'Broadband')!
    expect(bb.priceIncrease).toEqual({
      previousMinor: 50000,
      latestMinor: 70000,
      deltaMinor: 20000,
      deltaPercent: 40,
    })

    const vpn = result.find((r) => r.displayName === 'Annual VPN')!
    expect(vpn.priceIncrease).toEqual({
      previousMinor: 300000,
      latestMinor: 420000,
      deltaMinor: 120000,
      deltaPercent: 40,
    })
  })

  it('compares foreign-currency charges in original currency so FX drift does not trigger a false price hike', () => {
    const txs: Transaction[] = [
      // $10.00 every month, but baseAmountMinor in INR swings wildly due to FX
      makeTx({
        id: 'fx1',
        accountId: USD_ACC_ID,
        payee: 'Cursor Pro',
        occurredOn: '2026-09-12',
        amountMinor: 1000,
        baseAmountMinor: 82000,
        fxRate: '82',
      }),
      makeTx({
        id: 'fx2',
        accountId: USD_ACC_ID,
        payee: 'Cursor Pro',
        occurredOn: '2026-10-12',
        amountMinor: 1000,
        baseAmountMinor: 90000,
        fxRate: '90',
      }),
      makeTx({
        id: 'fx3',
        accountId: USD_ACC_ID,
        payee: 'Cursor Pro',
        occurredOn: '2026-11-12',
        amountMinor: 1000,
        baseAmountMinor: 118000,
        fxRate: '118',
      }),
    ]

    const result = detectSubscriptions({
      transactions: txs,
      accounts,
      recurringRules: [],
      todayStr: '2026-11-20',
    })

    expect(result).toHaveLength(1)
    expect(result[0]!.currency).toBe('USD')
    expect(result[0]!.latestAmountMinor).toBe(1000)
    expect(result[0]!.priceIncrease).toBeNull()
  })

  it('rejects wildly variable merchant spending', () => {
    const txs: Transaction[] = [
      makeTx({ id: 'v1', payee: 'Swiggy', occurredOn: '2026-09-10', amountMinor: 12000 }),
      makeTx({ id: 'v2', payee: 'Swiggy', occurredOn: '2026-10-10', amountMinor: 89000 }),
      makeTx({ id: 'v3', payee: 'Swiggy', occurredOn: '2026-11-10', amountMinor: 4500 }),
      makeTx({ id: 'v4', payee: 'Swiggy', occurredOn: '2026-12-10', amountMinor: 51000 }),
    ]

    const result = detectSubscriptions({
      transactions: txs,
      accounts,
      recurringRules: [],
      todayStr: '2026-12-15',
    })

    expect(result).toHaveLength(0)
  })

  it('excludes transfers, loan accounts, IOUs, existing rules, and bank-paid EMIs', () => {
    const loanTerms: LoanTerms[] = [
      {
        id: '66666666-6666-4666-8666-666666666666',
        userId: USER_ID,
        accountId: LOAN_ACC_ID,
        direction: 'borrowed',
        counterparty: 'Bajaj Finserv',
        principalMinor: 5000000,
        annualRateBps: 1100,
        tenureMonths: 36,
        startDate: '2025-01-01',
        emiMinor: 1650000,
        paymentDay: 5,
        interestCategoryId: null,
        rateType: 'reducing',
        createdAt: BASE_TIME,
        updatedAt: BASE_TIME,
        deletedAt: null,
        serverSeq: null,
        version: 1,
      },
    ]

    const rules: RecurringRule[] = [
      makeRule({ id: 'r1', title: 'Netflix', amountMinor: 64900 }),
    ]

    const txs: Transaction[] = [
      // Covered by existing recurring rule
      makeTx({ id: 'e1', payee: 'Netflix', occurredOn: '2026-09-10', amountMinor: 64900 }),
      makeTx({ id: 'e2', payee: 'Netflix', occurredOn: '2026-10-10', amountMinor: 64900 }),
      makeTx({ id: 'e3', payee: 'Netflix', occurredOn: '2026-11-10', amountMinor: 64900 }),
      // Bank-paid EMI matching keyword
      makeTx({ id: 'emi1', payee: 'HDFC Home Loan EMI', occurredOn: '2026-09-05', amountMinor: 2500000 }),
      makeTx({ id: 'emi2', payee: 'HDFC Home Loan EMI', occurredOn: '2026-10-05', amountMinor: 2500000 }),
      makeTx({ id: 'emi3', payee: 'HDFC Home Loan EMI', occurredOn: '2026-11-05', amountMinor: 2500000 }),
      // Bank-paid EMI matching loanTerms counterparty + emiMinor
      makeTx({ id: 'lt1', payee: 'Bajaj Finserv Auto', occurredOn: '2026-09-05', amountMinor: 1650000 }),
      makeTx({ id: 'lt2', payee: 'Bajaj Finserv Auto', occurredOn: '2026-10-05', amountMinor: 1650000 }),
      makeTx({ id: 'lt3', payee: 'Bajaj Finserv Auto', occurredOn: '2026-11-05', amountMinor: 1650000 }),
      // Loan account expense
      makeTx({ id: 'la1', accountId: LOAN_ACC_ID, payee: 'Installment', occurredOn: '2026-09-05', amountMinor: 50000 }),
      makeTx({ id: 'la2', accountId: LOAN_ACC_ID, payee: 'Installment', occurredOn: '2026-10-05', amountMinor: 50000 }),
      makeTx({ id: 'la3', accountId: LOAN_ACC_ID, payee: 'Installment', occurredOn: '2026-11-05', amountMinor: 50000 }),
      // Transfers & IOU entries
      makeTx({ id: 'tr1', type: 'transfer', toAccountId: USD_ACC_ID, payee: 'Savings Move', occurredOn: '2026-09-05', amountMinor: 50000 }),
      makeTx({ id: 'tr2', type: 'transfer', toAccountId: USD_ACC_ID, payee: 'Savings Move', occurredOn: '2026-10-05', amountMinor: 50000 }),
      makeTx({ id: 'tr3', type: 'transfer', toAccountId: USD_ACC_ID, payee: 'Savings Move', occurredOn: '2026-11-05', amountMinor: 50000 }),
      makeTx({ id: 'io1', personId: '77777777-7777-4777-8777-777777777777', iouDirection: 'lent', payee: 'Flatmate', occurredOn: '2026-09-05', amountMinor: 50000 }),
      makeTx({ id: 'io2', personId: '77777777-7777-4777-8777-777777777777', iouDirection: 'lent', payee: 'Flatmate', occurredOn: '2026-10-05', amountMinor: 50000 }),
      makeTx({ id: 'io3', personId: '77777777-7777-4777-8777-777777777777', iouDirection: 'lent', payee: 'Flatmate', occurredOn: '2026-11-05', amountMinor: 50000 }),
      // Already linked to a recurringRuleId
      makeTx({ id: 'rr1', recurringRuleId: 'r1', payee: 'Water Bill', occurredOn: '2026-09-05', amountMinor: 25000 }),
      makeTx({ id: 'rr2', recurringRuleId: 'r1', payee: 'Water Bill', occurredOn: '2026-10-05', amountMinor: 25000 }),
      makeTx({ id: 'rr3', recurringRuleId: 'r1', payee: 'Water Bill', occurredOn: '2026-11-05', amountMinor: 25000 }),
    ]

    const result = detectSubscriptions({
      transactions: txs,
      accounts,
      recurringRules: rules,
      loanTerms,
      todayStr: '2026-11-20',
    })

    expect(result).toHaveLength(0)
  })

  it('excludes refunded charges before counting occurrences', () => {
    const txs: Transaction[] = [
      // 3 charges for "TrialApp", 1 refunded -> only 2 remain -> NOT detected
      makeTx({ id: 'rf1', payee: 'TrialApp', occurredOn: '2026-09-05', amountMinor: 49900 }),
      makeTx({ id: 'rf2', payee: 'TrialApp', occurredOn: '2026-10-05', amountMinor: 49900 }),
      makeTx({ id: 'rf3', payee: 'TrialApp', occurredOn: '2026-11-05', amountMinor: 49900 }),
      makeTx({ id: 'rf_inc', type: 'income', payee: 'TrialApp', note: 'Refund', occurredOn: '2026-11-08', amountMinor: 49900 }),
      // 4 charges for "KeepApp", 1 refunded -> 3 remain -> DETECTED
      makeTx({ id: 'ka1', payee: 'KeepApp', occurredOn: '2026-08-05', amountMinor: 29900 }),
      makeTx({ id: 'ka2', payee: 'KeepApp', occurredOn: '2026-09-05', amountMinor: 29900 }),
      makeTx({ id: 'ka3', payee: 'KeepApp', occurredOn: '2026-10-05', amountMinor: 29900 }),
      makeTx({ id: 'ka4', payee: 'KeepApp', occurredOn: '2026-11-05', amountMinor: 29900 }),
      makeTx({ id: 'ka_inc', type: 'income', payee: 'App Store', note: 'Subscription reversal', occurredOn: '2026-09-10', amountMinor: 29900 }),
    ]

    const result = detectSubscriptions({
      transactions: txs,
      accounts,
      recurringRules: [],
      todayStr: '2026-11-20',
    })

    expect(result).toHaveLength(1)
    expect(result[0]!.displayName).toBe('KeepApp')
    expect(result[0]!.occurrenceCount).toBe(3)
    expect(result[0]!.refundedExcludedCount).toBe(1)
  })

  it('filters out ignored and not_subscription decisions while honoring deleted decisions', () => {
    const txs: Transaction[] = [
      makeTx({ id: 'a1', payee: 'IgnoredSub', occurredOn: '2026-09-01', amountMinor: 19900 }),
      makeTx({ id: 'a2', payee: 'IgnoredSub', occurredOn: '2026-10-01', amountMinor: 19900 }),
      makeTx({ id: 'a3', payee: 'IgnoredSub', occurredOn: '2026-11-01', amountMinor: 19900 }),
      makeTx({ id: 'b1', payee: 'NotSub', occurredOn: '2026-09-02', amountMinor: 29900 }),
      makeTx({ id: 'b2', payee: 'NotSub', occurredOn: '2026-10-02', amountMinor: 29900 }),
      makeTx({ id: 'b3', payee: 'NotSub', occurredOn: '2026-11-02', amountMinor: 29900 }),
      makeTx({ id: 'c1', payee: 'RestoredSub', occurredOn: '2026-09-03', amountMinor: 39900 }),
      makeTx({ id: 'c2', payee: 'RestoredSub', occurredOn: '2026-10-03', amountMinor: 39900 }),
      makeTx({ id: 'c3', payee: 'RestoredSub', occurredOn: '2026-11-03', amountMinor: 39900 }),
    ]

    const decisions: SubscriptionDecision[] = [
      {
        id: 'd1',
        userId: USER_ID,
        fingerprint: buildSubscriptionFingerprint('ignoredsub', 'INR'),
        payeeNorm: 'ignoredsub',
        decision: 'ignored',
        lastAmountMinor: 19900,
        currency: 'INR',
        createdAt: BASE_TIME,
        updatedAt: BASE_TIME,
        deletedAt: null,
        serverSeq: null,
        version: 1,
      },
      {
        id: 'd2',
        userId: USER_ID,
        fingerprint: buildSubscriptionFingerprint('notsub', 'INR'),
        payeeNorm: 'notsub',
        decision: 'not_subscription',
        lastAmountMinor: 29900,
        currency: 'INR',
        createdAt: BASE_TIME,
        updatedAt: BASE_TIME,
        deletedAt: null,
        serverSeq: null,
        version: 1,
      },
      {
        id: 'd3',
        userId: USER_ID,
        fingerprint: buildSubscriptionFingerprint('restoredsub', 'INR'),
        payeeNorm: 'restoredsub',
        decision: 'ignored',
        lastAmountMinor: 39900,
        currency: 'INR',
        createdAt: BASE_TIME,
        updatedAt: BASE_TIME,
        deletedAt: '2026-11-10T00:00:00.000Z',
        serverSeq: null,
        version: 2,
      },
    ]

    const result = detectSubscriptions({
      transactions: txs,
      accounts,
      recurringRules: [],
      decisions,
      todayStr: '2026-11-20',
    })

    expect(result.map((r) => r.displayName)).toEqual(['RestoredSub'])
  })

  it('runs fast on 6,500 transactions', () => {
    const txs: Transaction[] = []
    for (let i = 0; i < 6500; i++) {
      const month = String((i % 12) + 1).padStart(2, '0')
      const day = String((i % 28) + 1).padStart(2, '0')
      txs.push(
        makeTx({
          id: `perf-${i}`,
          payee: i % 50 === 0 ? `Sub-${i % 10}` : `Merchant-${i % 400}`,
          occurredOn: `2026-${month}-${day}`,
          amountMinor: 10000 + (i % 500) * 100,
        }),
      )
    }

    // Warm up once to avoid cold JIT overhead, then take the median of 5 runs
    // so single GC pauses or parallel Vitest CPU spikes do not cause flakes
    // while sustained algorithmic regressions still fail the budget.
    detectSubscriptions({
      transactions: txs,
      accounts,
      recurringRules: [],
      todayStr: '2026-12-27',
    })

    const samples: number[] = []
    for (let run = 0; run < 5; run++) {
      const start = performance.now()
      detectSubscriptions({
        transactions: txs,
        accounts,
        recurringRules: [],
        todayStr: '2026-12-27',
      })
      samples.push(performance.now() - start)
    }
    samples.sort((a, b) => a - b)
    const medianMs = samples[Math.floor(samples.length / 2)]!
    expect(medianMs).toBeLessThan(500)
  })

  it('always sets nextExpectedOn strictly in the future relative to todayStr', () => {
    const txs: Transaction[] = [
      // Monthly last charged 40 days before 2026-12-27 -> lastChargedOn = 2026-11-17
      // +1 month (2026-12-17) is in the past, so it must advance to 2027-01-17.
      makeTx({ id: 'fu-m1', payee: 'LateMonthly', occurredOn: '2026-09-17', amountMinor: 19900 }),
      makeTx({ id: 'fu-m2', payee: 'LateMonthly', occurredOn: '2026-10-17', amountMinor: 19900 }),
      makeTx({ id: 'fu-m3', payee: 'LateMonthly', occurredOn: '2026-11-17', amountMinor: 19900 }),
      // Weekly last charged 16 days before 2026-12-27 -> 2026-12-11
      // +7d (12-18) and +14d (12-25) are past, so it must advance to 2027-01-01.
      makeTx({ id: 'fu-w1', payee: 'LateWeekly', occurredOn: '2026-11-27', amountMinor: 9900 }),
      makeTx({ id: 'fu-w2', payee: 'LateWeekly', occurredOn: '2026-12-04', amountMinor: 9900 }),
      makeTx({ id: 'fu-w3', payee: 'LateWeekly', occurredOn: '2026-12-11', amountMinor: 9900 }),
      // Month-end anchor test: Jan 31 -> Feb 28 -> Mar 31 (todayStr = 2026-04-15 -> next must be 2026-04-30, NOT 2026-04-28)
      makeTx({ id: 'fu-me1', payee: 'EndOfMonth', occurredOn: '2025-11-30', amountMinor: 29900 }),
      makeTx({ id: 'fu-me2', payee: 'EndOfMonth', occurredOn: '2025-12-31', amountMinor: 29900 }),
      makeTx({ id: 'fu-me3', payee: 'EndOfMonth', occurredOn: '2026-01-31', amountMinor: 29900 }),
    ]

    const resDec = detectSubscriptions({
      transactions: txs,
      accounts,
      recurringRules: [],
      todayStr: '2026-12-27',
    })
    const lateMonthly = resDec.find((r) => r.displayName === 'LateMonthly')!
    expect(lateMonthly.nextExpectedOn).toBe('2027-01-17')
    expect(lateMonthly.nextExpectedOn > '2026-12-27').toBe(true)

    const lateWeekly = resDec.find((r) => r.displayName === 'LateWeekly')!
    expect(lateWeekly.nextExpectedOn).toBe('2027-01-01')
    expect(lateWeekly.nextExpectedOn > '2026-12-27').toBe(true)

    const resApr = detectSubscriptions({
      transactions: txs,
      accounts,
      recurringRules: [],
      todayStr: '2026-04-15',
    })
    const endOfMonth = resApr.find((r) => r.displayName === 'EndOfMonth')!
    expect(endOfMonth.nextExpectedOn).toBe('2026-04-30')
    expect(endOfMonth.nextExpectedOn > '2026-04-15').toBe(true)
  })
})
