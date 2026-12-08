/**
 * domain/forecast.ts — Short-term Cashflow Forecast & Safe-to-Spend computation.
 *
 * Computes liquid cash available (`cash`, `bank`, `wallet`) minus upcoming scheduled
 * obligations within a forecast horizon (credit card / PayLater statement dues,
 * unpaid recurring bills, and upcoming borrowed loan EMIs).
 *
 * Pure module: zero DOM, window, or clock side effects.
 */
import type { Account, LoanTerms, RecurringOverride, RecurringRule, Transaction } from '@sanchay/shared'
import { accountBalance } from './balance'
import { getCreditCardSummary } from './creditCards'
import { addDays } from './dates'
import { amortizationSchedule, calculateLoanPayoff } from './loans'
import { occurrences } from './recurrence'

export const LIQUID_ACCOUNT_KINDS = new Set<string>(['cash', 'bank', 'wallet'])

export type ForecastObligationKind = 'card_due' | 'recurring_bill' | 'loan_emi'

export interface ForecastObligationItem {
  id: string
  kind: ForecastObligationKind
  title: string
  dueDate: string
  amountMinor: number
  baseAmountMinor: number
  currency: string
  accountId?: string | undefined
  isOverdue: boolean
}

export interface ForecastTimelinePoint {
  date: string
  dayOffset: number
  projectedLiquidMinor: number
  outflowMinor: number
}

export interface SafeToSpendInput {
  accounts: Account[]
  transactions: Transaction[]
  recurringRules: RecurringRule[]
  recurringOverrides?: RecurringOverride[] | undefined
  loanTerms?: LoanTerms[] | undefined
  asOfDate: string
  horizonDays?: number | undefined
  getBaseAmount?: ((minor: number, currency: string) => number) | undefined
}

export interface SafeToSpendResult {
  liquidAssetsMinor: number
  upcomingObligationsMinor: number
  safeToSpendMinor: number
  obligations: ForecastObligationItem[]
  timeline: ForecastTimelinePoint[]
  asOfDate: string
  endDate: string
  horizonDays: number
}

function defaultBaseConverter(minor: number): number {
  return minor
}

/**
 * Computes Safe-to-Spend liquidity headroom and a day-by-day projected liquid balance
 * timeline over `[asOfDate, asOfDate + horizonDays]`.
 */
export function calculateSafeToSpend({
  accounts,
  transactions,
  recurringRules,
  recurringOverrides = [],
  loanTerms = [],
  asOfDate,
  horizonDays = 30,
  getBaseAmount = defaultBaseConverter,
}: SafeToSpendInput): SafeToSpendResult {
  const safeHorizon = Math.max(1, Math.round(horizonDays))
  const endDate = addDays(asOfDate, safeHorizon)
  const activeTransactions = transactions.filter((tx) => !tx.deletedAt)
  const activeAccounts = accounts.filter((a) => !a.deletedAt && !a.archivedAt)
  const accountById = new Map<string, Account>(activeAccounts.map((a) => [a.id, a]))

  // 1. Liquid balances across cash, bank, wallet (excluding accounts marked excludeFromNetWorth?
  // Cashflow includes operational liquid accounts even if excluded? Usually respects non-archived active liquid accounts.)
  let liquidAssetsMinor = 0
  for (const acc of activeAccounts) {
    if (!LIQUID_ACCOUNT_KINDS.has(acc.kind)) continue
    if (acc.excludeFromNetWorth) continue
    const bal = accountBalance(acc, activeTransactions)
    liquidAssetsMinor += getBaseAmount(bal, acc.currency)
  }

  const obligations: ForecastObligationItem[] = []

  // 2. Credit card / PayLater billed statement payables due up to endDate
  for (const acc of activeAccounts) {
    if (acc.kind !== 'credit_card' && acc.kind !== 'pay_later') continue
    const summary = getCreditCardSummary(acc, activeTransactions, asOfDate)
    if (summary.payableMinor <= 0) continue

    const dueDate = summary.paymentDueDate ?? asOfDate
    if (dueDate <= endDate) {
      obligations.push({
        id: `card:${acc.id}:${dueDate}`,
        kind: 'card_due',
        title: acc.name,
        dueDate,
        amountMinor: summary.payableMinor,
        baseAmountMinor: getBaseAmount(summary.payableMinor, acc.currency),
        currency: acc.currency,
        accountId: acc.id,
        isOverdue: dueDate < asOfDate,
      })
    }
  }

  // 3. Unpaid recurring expense / transfer bills due up to endDate
  // Look back up to 30 days for overdue unpaid occurrences as well
  const lookbackStart = addDays(asOfDate, -30)
  for (const rule of recurringRules) {
    if (rule.deletedAt || rule.pausedAt) continue
    if (rule.type === 'income') continue

    const ruleAccount = accountById.get(rule.accountId)
    const currency = ruleAccount?.currency ?? 'INR'
    const ruleOverrides = recurringOverrides.filter((o) => !o.deletedAt && o.ruleId === rule.id)
    const occFrom = rule.startDate > lookbackStart ? rule.startDate : lookbackStart
    const dates = occurrences(rule, occFrom, endDate, ruleOverrides)

    for (const occDate of dates) {
      const override = ruleOverrides.find((o) => o.occurrenceDate === occDate)
      if (override?.action === 'skip') continue

      const alreadyRecorded = activeTransactions.some(
        (tx) => tx.recurringRuleId === rule.id && tx.recurringOccurrenceDate === occDate,
      )
      if (alreadyRecorded) continue

      const amtMinor =
        override?.action === 'amount_changed' && override.newAmountMinor
          ? override.newAmountMinor
          : rule.amountMinor

      obligations.push({
        id: `bill:${rule.id}:${occDate}`,
        kind: 'recurring_bill',
        title: rule.title,
        dueDate: occDate,
        amountMinor: amtMinor,
        baseAmountMinor: getBaseAmount(amtMinor, currency),
        currency,
        accountId: rule.accountId,
        isOverdue: occDate < asOfDate,
      })
    }
  }

  // 4. Upcoming borrowed loan EMIs within [asOfDate, endDate]
  for (const terms of loanTerms) {
    if (terms.deletedAt) continue
    if (terms.direction === 'lent') continue

    const loanAcc = accountById.get(terms.accountId)
    if (!loanAcc) continue

    const payoff = calculateLoanPayoff(loanAcc, terms, activeTransactions)
    if (payoff.remainingMinor <= 0) continue

    const schedule = amortizationSchedule(terms)
    let remainingToSchedule = payoff.remainingMinor

    for (const row of schedule) {
      if (row.dueDate > endDate) break
      if (row.dueDate < asOfDate) continue

      const alreadyRecorded = activeTransactions.some((tx) => {
        if (tx.source !== 'loan_schedule') return false
        if (tx.toAccountId !== loanAcc.id && tx.accountId !== loanAcc.id) return false
        if (tx.payee?.includes(`#${row.installmentNo} `)) return true
        return tx.occurredOn === row.dueDate
      })
      if (alreadyRecorded) continue

      const emiDueMinor = Math.min(row.totalMinor, remainingToSchedule)
      if (emiDueMinor <= 0) break
      remainingToSchedule = Math.max(0, remainingToSchedule - row.principalMinor)

      obligations.push({
        id: `loan:${loanAcc.id}:${row.installmentNo}`,
        kind: 'loan_emi',
        title: `${loanAcc.name} EMI #${row.installmentNo}`,
        dueDate: row.dueDate,
        amountMinor: emiDueMinor,
        baseAmountMinor: getBaseAmount(emiDueMinor, loanAcc.currency),
        currency: loanAcc.currency,
        accountId: loanAcc.id,
        isOverdue: false,
      })
    }
  }

  obligations.sort((a, b) => a.dueDate.localeCompare(b.dueDate) || b.baseAmountMinor - a.baseAmountMinor)

  const upcomingObligationsMinor = obligations.reduce((sum, item) => sum + item.baseAmountMinor, 0)
  const safeToSpendMinor = liquidAssetsMinor - upcomingObligationsMinor

  // 5. Build day-by-day projected balance timeline from asOfDate to endDate
  // Overdue items (dueDate < asOfDate) are deducted immediately on day 0 (asOfDate)
  const outflowsByDate = new Map<string, number>()
  for (const item of obligations) {
    const bucketDate = item.dueDate < asOfDate ? asOfDate : item.dueDate
    outflowsByDate.set(bucketDate, (outflowsByDate.get(bucketDate) ?? 0) + item.baseAmountMinor)
  }

  const timeline: ForecastTimelinePoint[] = []
  let runningLiquid = liquidAssetsMinor
  for (let i = 0; i <= safeHorizon; i++) {
    const date = i === 0 ? asOfDate : addDays(asOfDate, i)
    const dayOutflow = outflowsByDate.get(date) ?? 0
    runningLiquid -= dayOutflow
    timeline.push({
      date,
      dayOffset: i,
      projectedLiquidMinor: runningLiquid,
      outflowMinor: dayOutflow,
    })
  }

  return {
    liquidAssetsMinor,
    upcomingObligationsMinor,
    safeToSpendMinor,
    obligations,
    timeline,
    asOfDate,
    endDate,
    horizonDays: safeHorizon,
  }
}
