/**
 * domain/monthlyRecap.ts — Pure monthly recap aggregation built on existing Stats helpers.
 *
 * Reuses `domain/reports.ts`, `domain/budgets.ts`, `domain/dates.ts`, and
 * `domain/recurrence.ts` so every number matches the Stats screens exactly.
 *
 * Default month rule:
 * - During days 1–7 of the user's billing month (respecting `monthStartDay`),
 *   default to the previous completed month.
 * - From day 8 onward, default to the current month (labelled "so far").
 *
 * Comparison rule:
 * - For an unfinished month, compare against the SAME number of days of the
 *   previous month (clamped to the previous month's length, e.g. Feb).
 * - For a completed month, compare against the full previous month.
 */

import type {
  Budget,
  Category,
  RecurringOverride,
  RecurringRule,
  Transaction,
  TransactionSplit,
} from '@sanchay/shared'
import {
  addDays,
  daysBetween,
  periodFor,
  periodForLabel,
  subtractOneMonth,
  type Period,
} from './dates'
import {
  calculateCategoryBreakdown,
  calculateDailyTotals,
  calculatePeriodSummary,
  calculateTopPayees,
  type CategoryBreakdownItem,
  type PayeeSummaryItem,
  type PeriodSummary,
} from './reports'
import { calculateBudgetStatus, getEffectiveBudget, type BudgetStatus } from './budgets'
import { occurrences } from './recurrence'

export interface DefaultRecapSelection {
  label: string // YYYY-MM (period start month)
  isInProgress: boolean
  daysElapsed: number
}

export interface BiggestExpenseItem {
  transactionId: string
  date: string
  payee: string | null
  categoryName: string | null
  amountMinor: number
}

export interface BiggestDayItem {
  date: string
  expenseMinor: number
  count: number
}

export interface CategoryChangeItem {
  categoryId: string
  name: string
  color: string | null
  currentMinor: number
  previousMinor: number
  deltaMinor: number
}

export interface RecapBudgetSummary {
  totalBudgets: number
  onTrackCount: number
  warningCount: number
  overCount: number
  items: Array<{
    budgetId: string
    categoryId: string | null
    categoryName: string
    status: BudgetStatus
  }>
}

export interface RecapBillsSummary {
  totalDue: number
  paidCount: number
  missedCount: number
}

export interface UpcomingDueItem {
  ruleId: string
  title: string
  dueDate: string
  amountMinor: number
  type: RecurringRule['type']
}

export interface MonthlyRecap {
  monthLabel: string
  period: Period
  effectiveEnd: string
  isInProgress: boolean
  isFuture: boolean
  daysElapsed: number
  totalDaysInPeriod: number
  comparisonLabel: string
  comparisonPeriod: Period
  comparisonEnd: string
  comparisonDays: number
  comparisonMode: 'same_days' | 'full_month'
  summary: PeriodSummary
  previousSummary: PeriodSummary
  incomeDeltaMinor: number
  incomeDeltaPercent: number | null
  expenseDeltaMinor: number
  expenseDeltaPercent: number | null
  netDeltaMinor: number
  topCategories: CategoryBreakdownItem[]
  biggestIncreaseCategory: CategoryChangeItem | null
  biggestDecreaseCategory: CategoryChangeItem | null
  topPayees: PayeeSummaryItem[]
  biggestDay: BiggestDayItem | null
  biggestExpense: BiggestExpenseItem | null
  budgetSummary: RecapBudgetSummary
  billsSummary: RecapBillsSummary
  upcomingDues: UpcomingDueItem[]
  hasAnyActivity: boolean
}

export interface MonthlyRecapInput {
  transactions: Transaction[]
  categories: Category[]
  budgets: Budget[]
  recurringRules: RecurringRule[]
  recurringOverrides: RecurringOverride[]
  splits?: TransactionSplit[]
  monthLabel: string
  monthStartDay?: number
  todayStr: string
}

/**
 * Determines which billing month the recap opens to by default:
 * - Days 1–7 of the user's billing month → previous completed month.
 * - Day 8+ of the user's billing month → current in-progress month ("so far").
 */
export function resolveDefaultRecapMonth(
  todayStr: string,
  monthStartDay = 1,
): DefaultRecapSelection {
  const safeStartDay = Math.max(1, Math.min(28, Math.trunc(monthStartDay || 1)))
  const current = periodFor(todayStr, safeStartDay)
  const daysElapsed = daysBetween(current.start, todayStr) + 1

  if (daysElapsed >= 1 && daysElapsed <= 7) {
    const prevLabel = subtractOneMonth(current.label)
    return {
      label: prevLabel,
      isInProgress: false,
      daysElapsed,
    }
  }

  return {
    label: current.label,
    isInProgress: true,
    daysElapsed,
  }
}

function percentChange(current: number, previous: number): number | null {
  if (previous <= 0) return null
  return Math.round(((current - previous) / previous) * 1000) / 10
}

export function buildMonthlyRecap(input: MonthlyRecapInput): MonthlyRecap {
  const {
    transactions,
    categories,
    budgets,
    recurringRules,
    recurringOverrides,
    splits,
    monthLabel,
    todayStr,
  } = input
  const monthStartDay = Math.max(1, Math.min(28, Math.trunc(input.monthStartDay ?? 1)))

  const period = periodForLabel(monthLabel, monthStartDay)
  const isFuture = todayStr < period.start
  const isInProgress = todayStr >= period.start && todayStr < period.end
  const totalDaysInPeriod = daysBetween(period.start, period.end) + 1
  const effectiveEnd = isInProgress ? todayStr : period.end
  const daysElapsed = isFuture ? 0 : Math.min(totalDaysInPeriod, daysBetween(period.start, effectiveEnd) + 1)

  const comparisonLabel = subtractOneMonth(monthLabel)
  const comparisonPeriod = periodForLabel(comparisonLabel, monthStartDay)
  const prevTotalDays = daysBetween(comparisonPeriod.start, comparisonPeriod.end) + 1

  // CRITICAL: For an unfinished month, compare against the SAME number of days
  // of the previous month (clamped to the previous month's length).
  const comparisonMode: 'same_days' | 'full_month' = isInProgress ? 'same_days' : 'full_month'
  const comparisonDays = isInProgress
    ? Math.max(1, Math.min(daysElapsed, prevTotalDays))
    : prevTotalDays
  const comparisonEnd = isInProgress
    ? addDays(comparisonPeriod.start, comparisonDays - 1)
    : comparisonPeriod.end

  // Reuse Stats calculations directly so totals match Stats 100%
  const summary = isFuture
    ? { incomeMinor: 0, expenseMinor: 0, netSavingsMinor: 0, savingsRatePercent: 0, transactionCount: 0 }
    : calculatePeriodSummary(transactions, period.start, effectiveEnd)
  const previousSummary = calculatePeriodSummary(
    transactions,
    comparisonPeriod.start,
    comparisonEnd,
  )

  const incomeDeltaMinor = summary.incomeMinor - previousSummary.incomeMinor
  const expenseDeltaMinor = summary.expenseMinor - previousSummary.expenseMinor
  const netDeltaMinor = summary.netSavingsMinor - previousSummary.netSavingsMinor

  const currentCategories = isFuture
    ? []
    : calculateCategoryBreakdown(transactions, categories, period.start, effectiveEnd, 'expense', splits)
  const prevCategories = calculateCategoryBreakdown(
    transactions,
    categories,
    comparisonPeriod.start,
    comparisonEnd,
    'expense',
    splits,
  )

  const topCategories = currentCategories.slice(0, 5)
  const topPayees = isFuture
    ? []
    : calculateTopPayees(transactions, period.start, effectiveEnd, 5)

  // Compute biggest category increase / decrease vs previous comparison window
  const prevByCat = new Map<string, CategoryBreakdownItem>()
  for (const item of prevCategories) prevByCat.set(item.categoryId, item)
  const currByCat = new Map<string, CategoryBreakdownItem>()
  for (const item of currentCategories) currByCat.set(item.categoryId, item)

  let biggestIncreaseCategory: CategoryChangeItem | null = null
  let biggestDecreaseCategory: CategoryChangeItem | null = null
  const allCatIds = new Set<string>([...currByCat.keys(), ...prevByCat.keys()])
  for (const categoryId of allCatIds) {
    const curr = currByCat.get(categoryId)
    const prev = prevByCat.get(categoryId)
    const currentMinor = curr?.amountMinor ?? 0
    const previousMinor = prev?.amountMinor ?? 0
    const deltaMinor = currentMinor - previousMinor
    if (deltaMinor === 0) continue

    const entry: CategoryChangeItem = {
      categoryId,
      name: curr?.name ?? prev?.name ?? 'Uncategorized',
      color: curr?.color ?? prev?.color ?? null,
      currentMinor,
      previousMinor,
      deltaMinor,
    }
    if (deltaMinor > 0 && (!biggestIncreaseCategory || deltaMinor > biggestIncreaseCategory.deltaMinor)) {
      biggestIncreaseCategory = entry
    }
    if (deltaMinor < 0 && (!biggestDecreaseCategory || deltaMinor < biggestDecreaseCategory.deltaMinor)) {
      biggestDecreaseCategory = entry
    }
  }

  // Biggest spending day (reuses calculateDailyTotals)
  let biggestDay: BiggestDayItem | null = null
  if (!isFuture) {
    const dailyTotals = calculateDailyTotals(transactions, period.start, effectiveEnd)
    for (const day of dailyTotals.values()) {
      if (day.expenseMinor <= 0) continue
      if (!biggestDay || day.expenseMinor > biggestDay.expenseMinor) {
        biggestDay = {
          date: day.date,
          expenseMinor: day.expenseMinor,
          count: day.count,
        }
      }
    }
  }

  // Biggest single expense transaction (excludes deleted, person/IOU, transfers, adjustments)
  const categoryNameMap = new Map<string, string>()
  for (const c of categories) categoryNameMap.set(c.id, c.name)

  let biggestExpense: BiggestExpenseItem | null = null
  if (!isFuture) {
    for (const tx of transactions) {
      if (tx.deletedAt) continue
      if (tx.personId || tx.iouDirection) continue
      if (tx.type !== 'expense') continue
      if (tx.occurredOn < period.start || tx.occurredOn > effectiveEnd) continue
      const amt = tx.baseAmountMinor ?? tx.amountMinor
      if (!biggestExpense || amt > biggestExpense.amountMinor) {
        biggestExpense = {
          transactionId: tx.id,
          date: tx.occurredOn,
          payee: tx.payee?.trim() || null,
          categoryName: tx.categoryId ? (categoryNameMap.get(tx.categoryId) ?? null) : null,
          amountMinor: amt,
        }
      }
    }
  }

  // Budgets summary (reuses calculateBudgetStatus / getEffectiveBudget)
  const activeBudgets = budgets.filter((b) => !b.deletedAt)
  const seenBudgetCategory = new Set<string>()
  const budgetItems: RecapBudgetSummary['items'] = []
  let onTrackCount = 0
  let warningCount = 0
  let overCount = 0

  for (const b of activeBudgets) {
    const key = b.categoryId ?? '__overall__'
    if (seenBudgetCategory.has(key)) continue
    const effective = getEffectiveBudget(activeBudgets, b.categoryId, monthLabel)
    if (!effective) continue
    seenBudgetCategory.add(key)

    const status = calculateBudgetStatus(
      effective,
      activeBudgets,
      transactions,
      `${monthLabel}-01`,
      monthStartDay,
      todayStr,
      categories,
      splits,
    )
    if (status.status === 'over') overCount++
    else if (status.status === 'warning') warningCount++
    else onTrackCount++

    budgetItems.push({
      budgetId: effective.id,
      categoryId: effective.categoryId,
      categoryName: effective.categoryId
        ? (categoryNameMap.get(effective.categoryId) ?? 'Category')
        : 'Overall',
      status,
    })
  }

  // Recurring bills paid vs missed during [period.start, effectiveEnd]
  const paidOccurrences = new Set<string>()
  for (const tx of transactions) {
    if (tx.deletedAt) continue
    if (tx.recurringRuleId && tx.recurringOccurrenceDate) {
      paidOccurrences.add(`${tx.recurringRuleId}|${tx.recurringOccurrenceDate}`)
    }
  }

  let totalDue = 0
  let paidCount = 0
  let missedCount = 0
  if (!isFuture) {
    for (const rule of recurringRules) {
      if (rule.deletedAt || rule.pausedAt) continue
      const ruleOverrides = recurringOverrides.filter(
        (o) => !o.deletedAt && o.ruleId === rule.id,
      )
      const dueDates = occurrences(rule, period.start, effectiveEnd, ruleOverrides)
      for (const occDate of dueDates) {
        totalDue++
        if (paidOccurrences.has(`${rule.id}|${occDate}`)) {
          paidCount++
        } else {
          missedCount++
        }
      }
    }
  }

  // Upcoming unpaid recurring dues for the next 30 days from today
  const upcomingWindowEnd = addDays(todayStr, 30)
  const upcomingDues: UpcomingDueItem[] = []
  for (const rule of recurringRules) {
    if (rule.deletedAt || rule.pausedAt) continue
    const ruleOverrides = recurringOverrides.filter(
      (o) => !o.deletedAt && o.ruleId === rule.id,
    )
    const futureDates = occurrences(rule, todayStr, upcomingWindowEnd, ruleOverrides)
    for (const occDate of futureDates) {
      if (paidOccurrences.has(`${rule.id}|${occDate}`)) continue
      upcomingDues.push({
        ruleId: rule.id,
        title: rule.title,
        dueDate: occDate,
        amountMinor: rule.amountMinor,
        type: rule.type,
      })
    }
  }
  upcomingDues.sort((a, b) => a.dueDate.localeCompare(b.dueDate) || a.title.localeCompare(b.title))

  return {
    monthLabel,
    period,
    effectiveEnd,
    isInProgress,
    isFuture,
    daysElapsed,
    totalDaysInPeriod,
    comparisonLabel,
    comparisonPeriod,
    comparisonEnd,
    comparisonDays,
    comparisonMode,
    summary,
    previousSummary,
    incomeDeltaMinor,
    incomeDeltaPercent: percentChange(summary.incomeMinor, previousSummary.incomeMinor),
    expenseDeltaMinor,
    expenseDeltaPercent: percentChange(summary.expenseMinor, previousSummary.expenseMinor),
    netDeltaMinor,
    topCategories,
    biggestIncreaseCategory,
    biggestDecreaseCategory,
    topPayees,
    biggestDay,
    biggestExpense,
    budgetSummary: {
      totalBudgets: budgetItems.length,
      onTrackCount,
      warningCount,
      overCount,
      items: budgetItems.sort((a, b) => b.status.percentUsed - a.status.percentUsed),
    },
    billsSummary: {
      totalDue,
      paidCount,
      missedCount,
    },
    upcomingDues,
    hasAnyActivity: summary.transactionCount > 0,
  }
}
