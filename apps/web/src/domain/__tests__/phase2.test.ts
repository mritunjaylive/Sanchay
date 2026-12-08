import { describe, expect, it } from 'vitest'
import type { Account, Category, LoanTerms, RecurringRule, Transaction } from '@sanchay/shared'
import { getInvestmentValuation, netWorth } from '../balance'
import { calculateSafeToSpend } from '../forecast'
import { calculateCashbackRoi } from '../reports'

function makeAccount(overrides: Partial<Account> = {}): Account {
  return {
    id: 'acc-1',
    userId: 'user-1',
    name: 'HDFC Bank',
    kind: 'bank',
    currency: 'INR',
    openingBalanceMinor: 100_000, // ₹1,000
    openingBilledMinor: 0,
    openingDate: '2026-01-01',
    icon: null,
    color: null,
    sortOrder: 0,
    archivedAt: null,
    excludeFromNetWorth: false,
    creditLimitMinor: null,
    statementDay: null,
    dueDay: null,
    currentValueMinor: null,
    valuedAt: null,
    note: null,
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
    deletedAt: null,
    serverSeq: null,
    version: 1,
    ...overrides,
  }
}

function makeTx(overrides: Partial<Transaction> = {}): Transaction {
  return {
    id: 'tx-1',
    userId: 'user-1',
    type: 'expense',
    accountId: 'acc-1',
    toAccountId: null,
    amountMinor: 10_000,
    toAmountMinor: null,
    baseAmountMinor: 10_000,
    fxRate: '1',
    occurredOn: '2026-04-10',
    occurredTime: null,
    categoryId: null,
    payee: null,
    note: null,
    paymentMethod: null,
    adjustmentSign: null,
    recurringRuleId: null,
    recurringOccurrenceDate: null,
    source: 'manual',
    createdAt: '2026-04-10T10:00:00.000Z',
    updatedAt: '2026-04-10T10:00:00.000Z',
    deletedAt: null,
    serverSeq: null,
    version: 1,
    ...overrides,
  }
}

describe('Phase 2.1 — calculateSafeToSpend (Cashflow Forecast)', () => {
  it('subtracts card payable, unpaid recurring bills, and upcoming loan EMI from liquid cash', () => {
    const bank = makeAccount({ id: 'bank-1', kind: 'bank', openingBalanceMinor: 500_000 }) // ₹5,000
    const cash = makeAccount({ id: 'cash-1', kind: 'cash', openingBalanceMinor: 50_000 }) // ₹500
    const investment = makeAccount({ id: 'inv-1', kind: 'investment', openingBalanceMinor: 900_000 }) // excluded from liquid

    const card = makeAccount({
      id: 'cc-1',
      name: 'Millennia',
      kind: 'credit_card',
      openingBalanceMinor: -120_000,
      openingBilledMinor: 80_000, // ₹800 payable
      openingDate: '2026-04-06',
      statementDay: 5,
      dueDay: 20,
    })

    const loanAcc = makeAccount({
      id: 'loan-1',
      name: 'Home Loan',
      kind: 'loan',
      openingBalanceMinor: -1_000_000,
      openingDate: '2026-01-01',
    })

    const loanTerms: LoanTerms = {
      id: 'lt-1',
      userId: 'user-1',
      accountId: 'loan-1',
      direction: 'borrowed',
      counterparty: 'SBI',
      principalMinor: 1_000_000,
      annualRateBps: 0,
      tenureMonths: 10,
      rateType: 'reducing',
      emiMinor: 100_000, // ₹1,000 EMI
      startDate: '2026-04-01',
      firstEmiDate: '2026-04-15',
      paymentDay: 15,
      interestCategoryId: null,
      createdAt: '2026-01-01T00:00:00.000Z',
      updatedAt: '2026-01-01T00:00:00.000Z',
      deletedAt: null,
      serverSeq: null,
      version: 1,
    }

    const bill: RecurringRule = {
      id: 'rule-1',
      userId: 'user-1',
      title: 'Fiber Internet',
      type: 'expense',
      accountId: 'bank-1',
      toAccountId: null,
      categoryId: null,
      amountMinor: 50_000, // ₹500
      payee: 'JioFiber',
      note: null,
      freq: 'monthly',
      interval: 1,
      byWeekday: null,
      byMonthDay: 18,
      startDate: '2026-04-18',
      endDate: null,
      maxCount: null,
      mode: 'remind_only',
      remindDaysBefore: 1,
      pausedAt: null,
      createdAt: '2026-01-01T00:00:00.000Z',
      updatedAt: '2026-01-01T00:00:00.000Z',
      deletedAt: null,
      serverSeq: null,
      version: 1,
    }

    const result = calculateSafeToSpend({
      accounts: [bank, cash, investment, card, loanAcc],
      transactions: [],
      recurringRules: [bill],
      loanTerms: [loanTerms],
      asOfDate: '2026-04-10',
      horizonDays: 30,
    })

    // Liquid = ₹5,000 + ₹500 = 550_000
    expect(result.liquidAssetsMinor).toBe(550_000)
    // Obligations = Card ₹800 (due Apr 20) + Loan EMI #1 ₹1,000 (Apr 15) + Bill ₹500 (Apr 18) = 230_000
    expect(result.upcomingObligationsMinor).toBe(230_000)
    expect(result.safeToSpendMinor).toBe(320_000)
    expect(result.obligations.map((o) => o.kind)).toEqual(['loan_emi', 'recurring_bill', 'card_due'])
    expect(result.timeline.length).toBe(31) // 0..30 inclusive
    expect(result.timeline[result.timeline.length - 1]?.projectedLiquidMinor).toBe(320_000)
  })

  it('does not double-count recurring bills or loan EMIs already recorded', () => {
    const bank = makeAccount({ id: 'bank-1', kind: 'bank', openingBalanceMinor: 300_000 })
    const loanAcc = makeAccount({ id: 'loan-1', name: 'Bike Loan', kind: 'loan', openingBalanceMinor: -200_000 })
    const terms: LoanTerms = {
      id: 'lt-1',
      userId: 'user-1',
      accountId: 'loan-1',
      direction: 'borrowed',
      counterparty: 'HDFC',
      principalMinor: 200_000,
      annualRateBps: 0,
      tenureMonths: 2,
      rateType: 'reducing',
      emiMinor: 100_000,
      startDate: '2026-04-01',
      firstEmiDate: '2026-04-12',
      paymentDay: 12,
      interestCategoryId: null,
      createdAt: '2026-04-01T00:00:00.000Z',
      updatedAt: '2026-04-01T00:00:00.000Z',
      deletedAt: null,
      serverSeq: null,
      version: 1,
    }

    const paidEmi = makeTx({
      id: 'tx-emi-1',
      type: 'transfer',
      accountId: 'bank-1',
      toAccountId: 'loan-1',
      amountMinor: 100_000,
      toAmountMinor: 100_000,
      occurredOn: '2026-04-12',
      payee: 'Loan EMI #1 Principal',
      source: 'loan_schedule',
    })

    const res = calculateSafeToSpend({
      accounts: [bank, loanAcc],
      transactions: [paidEmi],
      recurringRules: [],
      loanTerms: [terms],
      asOfDate: '2026-04-10',
      horizonDays: 10,
    })

    expect(res.liquidAssetsMinor).toBe(200_000)
    expect(res.upcomingObligationsMinor).toBe(0)
    expect(res.safeToSpendMinor).toBe(200_000)
  })
})

describe('Phase 2.2 — Investment Valuation & Net Worth', () => {
  it('uses currentValueMinor for investment accounts when useMarketValue is true, and cost basis when false', () => {
    const bank = makeAccount({ id: 'bank-1', kind: 'bank', openingBalanceMinor: 100_000 })
    const mf = makeAccount({
      id: 'inv-1',
      name: 'Nifty 50 Index',
      kind: 'investment',
      openingBalanceMinor: 200_000,
      currentValueMinor: 250_000,
      valuedAt: '2026-04-10',
    })

    const valuation = getInvestmentValuation(mf, [])
    expect(valuation.investedMinor).toBe(200_000)
    expect(valuation.currentValueMinor).toBe(250_000)
    expect(valuation.gainLossMinor).toBe(50_000)
    expect(valuation.gainLossPercent).toBe(25)

    const nwMarket = netWorth([bank, mf], [], (m) => m, undefined, true)
    expect(nwMarket.assets).toBe(350_000)
    expect(nwMarket.netWorth).toBe(350_000)

    const nwCostBasis = netWorth([bank, mf], [], (m) => m, undefined, false)
    expect(nwCostBasis.assets).toBe(300_000)
    expect(nwCostBasis.netWorth).toBe(300_000)
  })
})

describe('Phase 2.3 — calculateCashbackRoi', () => {
  it('ranks credit cards and wallets by cashback ROI % descending', () => {
    const cardA = makeAccount({ id: 'cc-a', name: 'Axis Ace', kind: 'credit_card', openingBalanceMinor: 0 })
    const cardB = makeAccount({ id: 'cc-b', name: 'Amazon Pay', kind: 'credit_card', openingBalanceMinor: 0 })
    const wallet = makeAccount({ id: 'wal-1', name: 'Paytm', kind: 'wallet', openingBalanceMinor: 50_000 })
    const bank = makeAccount({ id: 'bank-1', name: 'HDFC', kind: 'bank', openingBalanceMinor: 50_000 })

    const cashbackCat: Category = {
      id: 'cat-cb',
      userId: 'user-1',
      name: 'Cashback & Rewards',
      kind: 'income',
      parentId: null,
      icon: null,
      color: null,
      sortOrder: 0,
      archivedAt: null,
      systemKey: null,
      createdAt: '2026-01-01T00:00:00.000Z',
      updatedAt: '2026-01-01T00:00:00.000Z',
      deletedAt: null,
      serverSeq: null,
      version: 1,
    }

    const txs: Transaction[] = [
      // Card A: spend 1000, cashback 50 -> 5%
      makeTx({ id: 't1', type: 'expense', accountId: 'cc-a', amountMinor: 100_000, baseAmountMinor: 100_000, occurredOn: '2026-04-05' }),
      makeTx({ id: 't2', type: 'income', accountId: 'cc-a', categoryId: 'cat-cb', amountMinor: 5_000, baseAmountMinor: 5_000, occurredOn: '2026-04-06' }),
      // Card B: spend 2000, cashback 40 (matched via note) -> 2%
      makeTx({ id: 't3', type: 'expense', accountId: 'cc-b', amountMinor: 200_000, baseAmountMinor: 200_000, occurredOn: '2026-04-07' }),
      makeTx({ id: 't4', type: 'income', accountId: 'cc-b', note: 'Monthly statement cashback', amountMinor: 4_000, baseAmountMinor: 4_000, occurredOn: '2026-04-08' }),
      // Wallet: spend 500, no cashback -> 0%
      makeTx({ id: 't5', type: 'expense', accountId: 'wal-1', amountMinor: 50_000, baseAmountMinor: 50_000, occurredOn: '2026-04-09' }),
      // Bank: excluded from card/wallet ROI
      makeTx({ id: 't6', type: 'expense', accountId: 'bank-1', amountMinor: 50_000, baseAmountMinor: 50_000, occurredOn: '2026-04-09' }),
    ]

    const roi = calculateCashbackRoi([cardA, cardB, wallet, bank], txs, [cashbackCat], '2026-04-01', '2026-04-30')
    expect(roi).toHaveLength(3)
    expect(roi[0]?.accountId).toBe('cc-a')
    expect(roi[0]?.roiPercent).toBe(5)
    expect(roi[1]?.accountId).toBe('cc-b')
    expect(roi[1]?.roiPercent).toBe(2)
    expect(roi[2]?.accountId).toBe('wal-1')
    expect(roi[2]?.roiPercent).toBe(0)
  })
})
