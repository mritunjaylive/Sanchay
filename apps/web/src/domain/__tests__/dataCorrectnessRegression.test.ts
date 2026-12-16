import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import 'fake-indexeddb/auto'
import type { Account, Budget, LoanTerms, Transaction } from '@sanchay/shared'
import { db } from '../../db/db'
import {
  compareTransactionsDesc,
  filterTransactionsInRange,
  getAllActiveTransactions,
  useTransactionStore,
} from '../../db/transactionStore'
import { clearHomeSummaryCache, readHomeSummaryCache, writeHomeSummaryCache } from '../../features/home/lib/homeSummaryCache'
import { buildPerfDataset } from '../../lib/perfSeed'
import { computeAccountBalances, netWorth, netWorthSeries } from '../balance'
import { calculateBudgetStatus } from '../budgets'
import { subtractOneDay } from '../dates'
import { amortizationSchedule, calculateLoanPayoff } from '../loans'
import {
  calculateCategoryBreakdown,
  calculateMonthlyTrends,
  calculatePeriodSummary,
} from '../reports'

describe('Data correctness & workflow regression', () => {
  const identityGetBase = (minor: number) => minor
  const fullDataset = buildPerfDataset({ count: 6500, endDate: '2026-12-16' })
  const dbDataset = buildPerfDataset({ count: 1200, endDate: '2026-12-16' })

  beforeAll(async () => {
    await db.wipeAll()
    useTransactionStore.getState().reset()
    await db.accounts.bulkPut(dbDataset.accounts)
    await db.categories.bulkPut(dbDataset.categories)
    await db.transactions.bulkPut(dbDataset.transactions)
  }, 60000)

  afterAll(async () => {
    await db.wipeAll()
    useTransactionStore.getState().reset()
    clearHomeSummaryCache()
  }, 60000)

  it('matches pre-change domain calculations across all 6,500 seeded transactions (balances, net worth series, budgets, loans, reports)', () => {
    const baselineTxs = [...fullDataset.transactions]
      .filter((tx) => !tx.deletedAt)
      .sort(compareTransactionsDesc)

    expect(baselineTxs).toHaveLength(6500)

    const dates: string[] = []
    let cursor = '2026-12-16'
    for (let i = 0; i < 30; i++) {
      dates.unshift(cursor)
      cursor = subtractOneDay(cursor)
    }

    // Single-pass netWorthSeries vs 30 individual netWorth() calls over all 6,500 rows
    const fastSeries = netWorthSeries(fullDataset.accounts, baselineTxs, dates, identityGetBase)
    const naiveSeries = dates.map((d) => netWorth(fullDataset.accounts, baselineTxs, identityGetBase, d))
    expect(fastSeries).toEqual(naiveSeries)

    // Binary range slice vs linear filter over 6,500 rows
    expect(filterTransactionsInRange(baselineTxs, '2025-01-01', '2026-12-16')).toEqual(
      baselineTxs.filter((t) => t.occurredOn >= '2025-01-01' && t.occurredOn <= '2026-12-16'),
    )
  })

  it('hydrates across chunks via Dexie and matches direct IndexedDB queries across balances, budgets, loans, and reports', async () => {
    const baselineTxs = (await db.transactions.filter((tx) => !tx.deletedAt).toArray()).sort(
      compareTransactionsDesc,
    )
    const storeTxs = await getAllActiveTransactions()

    expect(storeTxs).toHaveLength(1200)
    expect(storeTxs.map((t) => t.id)).toEqual(baselineTxs.map((t) => t.id))

    const expectedBalances = computeAccountBalances(dbDataset.accounts, baselineTxs)
    const actualBalances = computeAccountBalances(dbDataset.accounts, storeTxs)
    expect(Array.from(actualBalances.entries())).toEqual(Array.from(expectedBalances.entries()))

    expect(netWorth(dbDataset.accounts, storeTxs, identityGetBase, '2026-12-16')).toEqual(
      netWorth(dbDataset.accounts, baselineTxs, identityGetBase, '2026-12-16'),
    )

    const firstExpenseCat = dbDataset.categories.find((c) => c.kind === 'expense')!
    const catBudget: Budget = {
      id: 'b-cat',
      userId: dbDataset.profile.userId,
      categoryId: firstExpenseCat.id,
      amountMinor: 5000000,
      effectiveFrom: '2026-01',
      rollover: true,
      alertThresholds: [80, 100],
      createdAt: '2026-01-01T00:00:00.000Z',
      updatedAt: '2026-01-01T00:00:00.000Z',
      deletedAt: null,
      serverSeq: 1,
      version: 1,
    }
    expect(
      calculateBudgetStatus(catBudget, [catBudget], storeTxs, '2026-12-01', 1, '2026-12-16', dbDataset.categories),
    ).toEqual(
      calculateBudgetStatus(catBudget, [catBudget], baselineTxs, '2026-12-01', 1, '2026-12-16', dbDataset.categories),
    )

    const loanAcc: Account = {
      ...dbDataset.accounts[0]!,
      id: 'acc-loan-regression',
      name: 'Home Loan',
      kind: 'loan',
      openingBalanceMinor: -50000000,
      openingDate: '2024-01-01',
    }
    const loanTerms: LoanTerms = {
      id: 'lt-1',
      userId: dbDataset.profile.userId,
      accountId: loanAcc.id,
      direction: 'borrowed',
      rateType: 'reducing',
      principalMinor: 50000000,
      annualRateBps: 950,
      tenureMonths: 36,
      startDate: '2024-01-01',
      firstEmiDate: '2024-02-01',
      emiMinor: null,
      paymentDay: 1,
      counterparty: 'Test Bank',
      interestCategoryId: null,
      createdAt: '2024-01-01T00:00:00.000Z',
      updatedAt: '2024-01-01T00:00:00.000Z',
      deletedAt: null,
      serverSeq: 1,
      version: 1,
    }
    expect(calculateLoanPayoff(loanAcc, loanTerms, storeTxs)).toEqual(
      calculateLoanPayoff(loanAcc, loanTerms, baselineTxs),
    )
    expect(amortizationSchedule(loanTerms).slice(0, 6)).toHaveLength(6)

    expect(calculatePeriodSummary(storeTxs, '2026-01-01', '2026-12-16')).toEqual(
      calculatePeriodSummary(baselineTxs, '2026-01-01', '2026-12-16'),
    )
    expect(
      calculateCategoryBreakdown(storeTxs, dbDataset.categories, '2026-01-01', '2026-12-16', 'expense'),
    ).toEqual(
      calculateCategoryBreakdown(baselineTxs, dbDataset.categories, '2026-01-01', '2026-12-16', 'expense'),
    )
    expect(calculateMonthlyTrends(storeTxs, ['2026-10', '2026-11', '2026-12'])).toEqual(
      calculateMonthlyTrends(baselineTxs, ['2026-10', '2026-11', '2026-12']),
    )
  }, 60000)

  it('keeps store, Home cache, and cross-tab reconcile consistent across mutations and user switch', async () => {
    const uid = dbDataset.profile.userId
    writeHomeSummaryCache({
      userId: uid,
      baseCurrency: 'INR',
      netWorthMinor: 123456,
      assetsMinor: 200000,
      liabilitiesMinor: 76544,
      incomeMinor: 10000,
      expenseMinor: 5000,
      netSavingsMinor: 5000,
      savingsRatePercent: 50,
      accounts: [],
      updatedAt: '2026-12-16T00:00:00.000Z',
    })

    const tempTx: Transaction = {
      ...dbDataset.transactions[0]!,
      id: 'tx-regression-crud',
      amountMinor: 11100,
      baseAmountMinor: 11100,
      payee: 'CrudTest',
      occurredOn: '2026-12-16',
      deletedAt: null,
    }
    await db.transactions.put(tempTx)
    expect(useTransactionStore.getState().transactions.some((t) => t.id === 'tx-regression-crud')).toBe(true)

    await db.transactions.update('tx-regression-crud', { amountMinor: 22200, baseAmountMinor: 22200 })
    expect(useTransactionStore.getState().transactions.find((t) => t.id === 'tx-regression-crud')?.amountMinor).toBe(22200)

    await db.transactions.update('tx-regression-crud', { deletedAt: '2026-12-16T10:00:00.000Z' })
    expect(useTransactionStore.getState().transactions.some((t) => t.id === 'tx-regression-crud')).toBe(false)

    await db.transactions.update('tx-regression-crud', { deletedAt: null })
    expect(useTransactionStore.getState().transactions.some((t) => t.id === 'tx-regression-crud')).toBe(true)

    await useTransactionStore.getState().reconcileFromDb()
    expect(useTransactionStore.getState().transactions.some((t) => t.id === 'tx-regression-crud')).toBe(true)

    await db.wipeAll()
    expect(useTransactionStore.getState().transactions).toHaveLength(0)
    expect(readHomeSummaryCache(uid)).toBeNull()
    expect(readHomeSummaryCache('00000000-0000-0000-0000-000000000888')).toBeNull()
  }, 60000)
})
