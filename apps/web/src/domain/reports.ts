/**
 * domain/reports.ts — Financial reporting aggregations, category breakdowns, and trends.
 *
 * All aggregations run in memory over local arrays; single pass, sub-100ms for 50k transactions.
 * Exclude `transfer` and `adjustment` from income/expense totals.
 * Use `base_amount_minor` (or fallback to amount_minor) for all report sums.
 *
 * @see Sanchay_spec.md section 10.9
 */

import type { Account, Transaction, TransactionSplit, Category } from '@sanchay/shared'
import { groupActiveSplitsByTransaction, resolveCategoryAllocations } from './splits'

export interface PeriodSummary {
  incomeMinor: number
  expenseMinor: number
  netSavingsMinor: number
  savingsRatePercent: number
  transactionCount: number
}

export interface CategoryBreakdownItem {
  categoryId: string
  name: string
  icon: string | null
  color: string | null
  amountMinor: number
  percentage: number
  transactionCount: number
  subcategories?: CategoryBreakdownItem[]
}

export interface DaySummary {
  date: string // YYYY-MM-DD
  incomeMinor: number
  expenseMinor: number
  netMinor: number
  count: number
}

export interface MonthlyTrendItem {
  month: string // YYYY-MM
  incomeMinor: number
  expenseMinor: number
  netMinor: number
}

export interface PayeeSummaryItem {
  payee: string
  amountMinor: number
  count: number
}

export interface WeekdaySpendItem {
  weekdayIndex: number // 0 (Sun) - 6 (Sat)
  label: string
  expenseMinor: number
  incomeMinor: number
  count: number
  avgExpenseMinor: number
}

export interface CumulativeCashflowPoint {
  date: string
  label: string
  dailyIncomeMinor: number
  dailyExpenseMinor: number
  cumulativeIncomeMinor: number
  cumulativeExpenseMinor: number
  cumulativeNetMinor: number
}

export interface DescriptionBreakdownItem {
  key: string
  label: string
  amountMinor: number
  count: number
  percentage: number
  transactionIds: string[]
}

/**
 * Calculates high-level income, expense, net savings, and savings rate for a date range.
 */
export function calculatePeriodSummary(
  transactions: Transaction[],
  startDate: string,
  endDate: string,
): PeriodSummary {
  let incomeMinor = 0
  let expenseMinor = 0
  let transactionCount = 0

  for (const tx of transactions) {
    if (tx.deletedAt) continue
    if (tx.personId || tx.iouDirection) continue
    if (tx.occurredOn < startDate || tx.occurredOn > endDate) continue

    const baseAmount = tx.baseAmountMinor ?? tx.amountMinor
    if (tx.type === 'income') {
      incomeMinor += baseAmount
      transactionCount++
    } else if (tx.type === 'expense') {
      expenseMinor += baseAmount
      transactionCount++
    } else if (tx.type === 'transfer' || tx.type === 'adjustment') {
      transactionCount++
    }
  }

  const netSavingsMinor = incomeMinor - expenseMinor
  const savingsRatePercent =
    incomeMinor > 0 ? Math.round(((incomeMinor - expenseMinor) / incomeMinor) * 1000) / 10 : 0

  return {
    incomeMinor,
    expenseMinor,
    netSavingsMinor,
    savingsRatePercent,
    transactionCount,
  }
}

/**
 * Generates category spending breakdown (donut chart / ranked list).
 * Parent categories aggregate their subcategories.
 */
export function calculateCategoryBreakdown(
  transactions: Transaction[],
  categories: Category[],
  startDate: string,
  endDate: string,
  kind: 'expense' | 'income' = 'expense',
  splits?: TransactionSplit[],
): CategoryBreakdownItem[] {
  const categoryMap = new Map<string, Category>()
  for (const c of categories) {
    categoryMap.set(c.id, c)
  }

  const splitsByTx = groupActiveSplitsByTransaction(splits)

  // Map categoryId -> amountMinor & count
  const directSums = new Map<string, { amount: number; count: number }>()

  let totalAmountMinor = 0
  for (const tx of transactions) {
    if (tx.deletedAt) continue
    if (tx.personId || tx.iouDirection) continue
    if (tx.type !== kind) continue
    if (tx.occurredOn < startDate || tx.occurredOn > endDate) continue

    const allocations = resolveCategoryAllocations(tx, splitsByTx)
    const seenCategoriesInTx = new Set<string>()
    for (const alloc of allocations) {
      if (!alloc.categoryId) continue
      totalAmountMinor += alloc.amountMinor

      const existing = directSums.get(alloc.categoryId) ?? { amount: 0, count: 0 }
      const countIncrement = seenCategoriesInTx.has(alloc.categoryId) ? 0 : 1
      seenCategoriesInTx.add(alloc.categoryId)
      directSums.set(alloc.categoryId, {
        amount: existing.amount + alloc.amountMinor,
        count: existing.count + countIncrement,
      })
    }
  }

  // Aggregate subcategories into parents
  const parentMap = new Map<
    string,
    {
      item: CategoryBreakdownItem
      subMap: Map<string, CategoryBreakdownItem>
    }
  >()

  // Initialize top-level categories
  for (const c of categories) {
    if (c.kind !== kind || c.parentId) continue
    parentMap.set(c.id, {
      item: {
        categoryId: c.id,
        name: c.name,
        icon: c.icon,
        color: c.color,
        amountMinor: 0,
        percentage: 0,
        transactionCount: 0,
      },
      subMap: new Map(),
    })
  }

  // Populate data
  for (const [catId, stats] of directSums.entries()) {
    const cat = categoryMap.get(catId)
    if (!cat) continue

    if (cat.parentId && parentMap.has(cat.parentId)) {
      // Subcategory
      const parentEntry = parentMap.get(cat.parentId)!
      parentEntry.item.amountMinor += stats.amount
      parentEntry.item.transactionCount += stats.count
      parentEntry.subMap.set(catId, {
        categoryId: cat.id,
        name: cat.name,
        icon: cat.icon,
        color: cat.color,
        amountMinor: stats.amount,
        percentage: 0,
        transactionCount: stats.count,
      })
    } else if (parentMap.has(catId)) {
      // Direct parent spending
      const parentEntry = parentMap.get(catId)!
      parentEntry.item.amountMinor += stats.amount
      parentEntry.item.transactionCount += stats.count
    } else {
      // Standalone top category not in list
      parentMap.set(catId, {
        item: {
          categoryId: cat.id,
          name: cat.name,
          icon: cat.icon,
          color: cat.color,
          amountMinor: stats.amount,
          percentage: 0,
          transactionCount: stats.count,
        },
        subMap: new Map(),
      })
    }
  }

  const result: CategoryBreakdownItem[] = []
  for (const { item, subMap } of parentMap.values()) {
    if (item.amountMinor === 0) continue

    item.percentage =
      totalAmountMinor > 0 ? Math.round((item.amountMinor / totalAmountMinor) * 1000) / 10 : 0

    if (subMap.size > 0) {
      item.subcategories = Array.from(subMap.values())
        .map((sub) => ({
          ...sub,
          percentage:
            totalAmountMinor > 0 ? Math.round((sub.amountMinor / totalAmountMinor) * 1000) / 10 : 0,
        }))
        .sort((a, b) => b.amountMinor - a.amountMinor)
    }

    result.push(item)
  }

  return result.sort((a, b) => b.amountMinor - a.amountMinor)
}

/**
 * Calculates daily income and expense totals for the calendar view.
 */
export function calculateDailyTotals(
  transactions: Transaction[],
  startDate: string,
  endDate: string,
): Map<string, DaySummary> {
  const map = new Map<string, DaySummary>()

  for (const tx of transactions) {
    if (tx.deletedAt) continue
    if (tx.personId || tx.iouDirection) continue
    if (tx.occurredOn < startDate || tx.occurredOn > endDate) continue
    if (tx.type !== 'income' && tx.type !== 'expense') continue

    let entry = map.get(tx.occurredOn)
    if (!entry) {
      entry = {
        date: tx.occurredOn,
        incomeMinor: 0,
        expenseMinor: 0,
        netMinor: 0,
        count: 0,
      }
      map.set(tx.occurredOn, entry)
    }

    const amount = tx.baseAmountMinor ?? tx.amountMinor
    if (tx.type === 'income') entry.incomeMinor += amount
    else entry.expenseMinor += amount
    entry.netMinor = entry.incomeMinor - entry.expenseMinor
    entry.count += 1
  }

  return map
}

/**
 * Aggregates monthly income vs expense for trend charts.
 */
export function calculateMonthlyTrends(
  transactions: Transaction[],
  months: string[], // array of YYYY-MM in order
): MonthlyTrendItem[] {
  const monthMap = new Map<string, { incomeMinor: number; expenseMinor: number }>()
  for (const m of months) {
    monthMap.set(m, { incomeMinor: 0, expenseMinor: 0 })
  }

  for (const tx of transactions) {
    if (tx.deletedAt) continue
    if (tx.personId || tx.iouDirection) continue
    if (tx.type !== 'income' && tx.type !== 'expense') continue

    const monthKey = tx.occurredOn.substring(0, 7)
    const entry = monthMap.get(monthKey)
    if (!entry) continue

    const amount = tx.baseAmountMinor ?? tx.amountMinor
    if (tx.type === 'income') entry.incomeMinor += amount
    else entry.expenseMinor += amount
  }

  return months.map((m) => {
    const val = monthMap.get(m)!
    return {
      month: m,
      incomeMinor: val.incomeMinor,
      expenseMinor: val.expenseMinor,
      netMinor: val.incomeMinor - val.expenseMinor,
    }
  })
}

/**
 * Finds top payees ranked by total expense amount.
 */
export function calculateTopPayees(
  transactions: Transaction[],
  startDate: string,
  endDate: string,
  limit = 10,
): PayeeSummaryItem[] {
  // Group case-insensitively ("Swiggy" and "swiggy" are the same payee), keep first-seen casing.
  const map = new Map<string, { payee: string; amountMinor: number; count: number }>()

  for (const tx of transactions) {
    if (tx.deletedAt) continue
    if (tx.personId || tx.iouDirection) continue
    if (tx.type !== 'expense') continue
    if (!tx.payee) continue
    if (tx.occurredOn < startDate || tx.occurredOn > endDate) continue

    const payeeName = tx.payee.trim()
    if (!payeeName) continue

    const key = payeeName.toLowerCase()
    const amount = tx.baseAmountMinor ?? tx.amountMinor
    const existing = map.get(key) ?? { payee: payeeName, amountMinor: 0, count: 0 }
    map.set(key, {
      payee: existing.payee,
      amountMinor: existing.amountMinor + amount,
      count: existing.count + 1,
    })
  }

  return Array.from(map.values())
    .map((stats) => ({
      payee: stats.payee,
      amountMinor: stats.amountMinor,
      count: stats.count,
    }))
    .sort((a, b) => b.amountMinor - a.amountMinor)
    .slice(0, limit)
}

const WEEKDAY_LABELS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'] as const

/**
 * Aggregates spending and income by day of week over the given date window.
 */
export function calculateWeekdaySpendPattern(
  transactions: Transaction[],
  startDate: string,
  endDate: string,
): WeekdaySpendItem[] {
  const buckets = WEEKDAY_LABELS.map((label, weekdayIndex) => ({
    weekdayIndex,
    label,
    expenseMinor: 0,
    incomeMinor: 0,
    count: 0,
    activeDates: new Set<string>(),
  }))

  for (const tx of transactions) {
    if (tx.deletedAt) continue
    if (tx.personId || tx.iouDirection) continue
    if (tx.type !== 'expense' && tx.type !== 'income') continue
    if (tx.occurredOn < startDate || tx.occurredOn > endDate) continue

    const parts = tx.occurredOn.split('-').map(Number)
    const dt = new Date(parts[0] ?? 2026, (parts[1] ?? 1) - 1, parts[2] ?? 1)
    const dow = dt.getDay()
    const bucket = buckets[dow]
    if (!bucket) continue

    const amt = tx.baseAmountMinor ?? tx.amountMinor
    if (tx.type === 'expense') {
      bucket.expenseMinor += amt
      bucket.count += 1
      bucket.activeDates.add(tx.occurredOn)
    } else {
      bucket.incomeMinor += amt
    }
  }

  return buckets.map((b) => ({
    weekdayIndex: b.weekdayIndex,
    label: b.label,
    expenseMinor: b.expenseMinor,
    incomeMinor: b.incomeMinor,
    count: b.count,
    avgExpenseMinor: b.activeDates.size > 0 ? Math.round(b.expenseMinor / b.activeDates.size) : 0,
  }))
}

/**
 * Builds chronological cumulative income, expense, and net savings series across active days
 * in the selected date window (capped/sampled cleanly when spanning many days).
 */
export function calculateCumulativeCashflowSeries(
  transactions: Transaction[],
  startDate: string,
  endDate: string,
): CumulativeCashflowPoint[] {
  const dailyMap = calculateDailyTotals(transactions, startDate, endDate)
  const sortedDates = Array.from(dailyMap.keys()).sort()
  if (sortedDates.length === 0) return []

  let cumIncome = 0
  let cumExpense = 0
  const fullSeries: CumulativeCashflowPoint[] = sortedDates.map((date) => {
    const day = dailyMap.get(date)!
    cumIncome += day.incomeMinor
    cumExpense += day.expenseMinor
    return {
      date,
      label: date.length >= 10 ? `${date.substring(5, 7)}/${date.substring(8, 10)}` : date,
      dailyIncomeMinor: day.incomeMinor,
      dailyExpenseMinor: day.expenseMinor,
      cumulativeIncomeMinor: cumIncome,
      cumulativeExpenseMinor: cumExpense,
      cumulativeNetMinor: cumIncome - cumExpense,
    }
  })

  if (fullSeries.length <= 90) return fullSeries
  const step = Math.ceil(fullSeries.length / 90)
  return fullSeries.filter((_, idx) => idx % step === 0 || idx === fullSeries.length - 1)
}

/**
 * Groups transactions within [startDate, endDate] by normalized note / payee description text
 * (trimmed & case-insensitive), returning total amount, count, percentage share, and matching IDs.
 */
export function calculateDescriptionBreakdown(
  transactions: Transaction[],
  startDate: string,
  endDate: string,
  kind: 'expense' | 'income' = 'expense',
): DescriptionBreakdownItem[] {
  const groups = new Map<
    string,
    { label: string; amountMinor: number; count: number; transactionIds: string[] }
  >()
  let totalMinor = 0

  for (const tx of transactions) {
    if (tx.deletedAt) continue
    if (tx.personId || tx.iouDirection) continue
    if (tx.type !== kind) continue
    if (tx.occurredOn < startDate || tx.occurredOn > endDate) continue

    const rawText = (tx.note ?? '').trim() || (tx.payee ?? '').trim()
    const normKey = rawText.toLowerCase() || '__unspecified__'
    const displayLabel = rawText || 'No description'
    const amt = tx.baseAmountMinor ?? tx.amountMinor

    totalMinor += amt

    const existing = groups.get(normKey)
    if (existing) {
      existing.amountMinor += amt
      existing.count += 1
      existing.transactionIds.push(tx.id)
    } else {
      groups.set(normKey, {
        label: displayLabel,
        amountMinor: amt,
        count: 1,
        transactionIds: [tx.id],
      })
    }
  }

  return Array.from(groups.entries())
    .map(([key, g]) => ({
      key,
      label: g.label,
      amountMinor: g.amountMinor,
      count: g.count,
      percentage: totalMinor > 0 ? Math.round((g.amountMinor / totalMinor) * 1000) / 10 : 0,
      transactionIds: g.transactionIds,
    }))
    .sort((a, b) => b.amountMinor - a.amountMinor)
}

export interface CashbackRoiItem {
  accountId: string
  accountName: string
  accountKind: Account['kind']
  currency: string
  spendMinor: number
  rewardsMinor: number
  netOutflowMinor: number
  roiPercent: number
  rewardTxCount: number
  spendTxCount: number
}

const CASHBACK_KEYWORD_RE = /\b(cashback|cash back|reward|rewards|rebate|points credit)\b/i

function isCashbackRewardTx(tx: Transaction, categoryMap: Map<string, Category>): boolean {
  if (tx.type !== 'income') return false
  const cat = tx.categoryId ? categoryMap.get(tx.categoryId) : undefined
  if (cat && CASHBACK_KEYWORD_RE.test(cat.name)) return true
  if (tx.payee && CASHBACK_KEYWORD_RE.test(tx.payee)) return true
  if (tx.note && CASHBACK_KEYWORD_RE.test(tx.note)) return true
  return false
}

/**
 * Ranks credit cards, PayLater accounts, and wallets by cashback / rewards yield
 * relative to total spend in `[startDate, endDate]`. All monetary amounts are returned
 * in base currency using `getBaseAmount` (or transaction `baseAmountMinor`).
 */
export function calculateCashbackRoi(
  accounts: Account[],
  transactions: Transaction[],
  categories: Category[],
  startDate: string,
  endDate: string,
  getBaseAmount?: (minor: number, currency: string) => number,
): CashbackRoiItem[] {
  const categoryMap = new Map<string, Category>(categories.map((c) => [c.id, c]))
  const eligibleKinds = new Set<string>(['credit_card', 'pay_later', 'wallet'])

  const statsMap = new Map<
    string,
    {
      account: Account
      spendMinor: number
      rewardsMinor: number
      spendTxCount: number
      rewardTxCount: number
    }
  >()

  for (const acc of accounts) {
    if (acc.deletedAt || acc.archivedAt) continue
    if (!eligibleKinds.has(acc.kind)) continue
    statsMap.set(acc.id, {
      account: acc,
      spendMinor: 0,
      rewardsMinor: 0,
      spendTxCount: 0,
      rewardTxCount: 0,
    })
  }

  for (const tx of transactions) {
    if (tx.deletedAt) continue
    if (tx.occurredOn < startDate || tx.occurredOn > endDate) continue

    const entry = statsMap.get(tx.accountId)
    if (!entry) continue

    const amt = getBaseAmount
      ? getBaseAmount(tx.amountMinor, entry.account.currency)
      : (tx.baseAmountMinor ?? tx.amountMinor)

    if (tx.type === 'expense') {
      entry.spendMinor += amt
      entry.spendTxCount += 1
    } else if (isCashbackRewardTx(tx, categoryMap)) {
      entry.rewardsMinor += amt
      entry.rewardTxCount += 1
    }
  }

  const items: CashbackRoiItem[] = []
  for (const entry of statsMap.values()) {
    if (entry.spendMinor === 0 && entry.rewardsMinor === 0) continue
    const roiPercent =
      entry.spendMinor > 0
        ? Math.round((entry.rewardsMinor / entry.spendMinor) * 10000) / 100
        : 0

    items.push({
      accountId: entry.account.id,
      accountName: entry.account.name,
      accountKind: entry.account.kind,
      currency: entry.account.currency,
      spendMinor: entry.spendMinor,
      rewardsMinor: entry.rewardsMinor,
      netOutflowMinor: entry.spendMinor - entry.rewardsMinor,
      roiPercent,
      rewardTxCount: entry.rewardTxCount,
      spendTxCount: entry.spendTxCount,
    })
  }

  return items.sort(
    (a, b) =>
      b.roiPercent - a.roiPercent ||
      b.rewardsMinor - a.rewardsMinor ||
      b.spendMinor - a.spendMinor,
  )
}
