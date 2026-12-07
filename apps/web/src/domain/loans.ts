/**
 * domain/loans.ts — Loan amortization schedule.
 *
 * Spec section 10.6:
 *   Reducing-balance: EMI = P·r·(1+r)^n / ((1+r)^n − 1), r = annual_rate / 12
 *   Flat-rate: interest = P × rate × years, total ÷ n
 *   Final installment absorbs rounding drift.
 *
 * All arithmetic uses integer minor units (bigint-safe number range).
 */
import { roundHalfAwayFromZero } from '../lib/money'
import type { Account, LoanTerms, Transaction } from '@sanchay/shared'
import { accountBalance } from './balance'
import { addMonths, daysInMonth } from './dates'

export interface AmortizationRow {
  installmentNo: number
  installmentNumber: number
  dueDate: string
  principalMinor: number
  principalPartMinor: number
  interestMinor: number
  interestPartMinor: number
  totalMinor: number
  emiMinor: number
  outstandingMinor: number // balance after this payment
  outstandingAfterMinor: number
}

/**
 * Generate the full amortization schedule.
 *
 * @param terms The loan terms
 * @param prepaidPrincipalMinor Extra principal already paid (reduces remaining schedule)
 */
export function amortizationSchedule(
  terms: LoanTerms,
  prepaidPrincipalMinor = 0,
): AmortizationRow[] {
  const { principalMinor, annualRateBps, tenureMonths, startDate, emiMinor, paymentDay, rateType } = terms

  const rows: AmortizationRow[] = []
  const annualRate = annualRateBps / 10000 // e.g. 1200 bps = 12.00% = 0.12

  // Monthly rate
  const monthlyRate = annualRate / 12

  // Calculate EMI if not provided
  let computedEmi: number
  if (emiMinor !== null && emiMinor !== undefined) {
    computedEmi = emiMinor
  } else {
    computedEmi = computeEmi(principalMinor, monthlyRate, tenureMonths, rateType)
  }

  if (rateType === 'flat') {
    return flatSchedule(terms, computedEmi, prepaidPrincipalMinor)
  }

  // Reducing balance schedule
  let outstanding = principalMinor - prepaidPrincipalMinor
  let dueDate = firstDueDate(startDate, paymentDay ?? 1, terms.firstEmiDate)

  for (let i = 0; i < tenureMonths && outstanding > 0; i++) {
    const isLast = i === tenureMonths - 1

    const interestMinor = roundHalfAwayFromZero(outstanding * monthlyRate)
    let principalPart: number
    let totalPart: number

    if (isLast) {
      // Last installment absorbs rounding drift
      principalPart = outstanding
      totalPart = principalPart + interestMinor
    } else {
      totalPart = Math.min(computedEmi, outstanding + interestMinor)
      principalPart = totalPart - interestMinor
    }

    outstanding -= principalPart

    rows.push({
      installmentNo: i + 1,
      installmentNumber: i + 1,
      dueDate,
      principalMinor: principalPart,
      principalPartMinor: principalPart,
      interestMinor,
      interestPartMinor: interestMinor,
      totalMinor: totalPart,
      emiMinor: totalPart,
      outstandingMinor: Math.max(0, outstanding),
      outstandingAfterMinor: Math.max(0, outstanding),
    })

    dueDate = nextPaymentDate(dueDate, paymentDay ?? 1)
  }

  return rows
}

/** Compute the EMI for a reducing-balance loan. */
export function computeEmi(
  principalMinor: number,
  monthlyRate: number,
  tenureMonths: number,
  rateType: 'reducing' | 'flat',
): number {
  if (rateType === 'flat') {
    // flat: (P + P * r * years) / n
    const totalInterest = roundHalfAwayFromZero(principalMinor * monthlyRate * 12 * (tenureMonths / 12))
    return roundHalfAwayFromZero((principalMinor + totalInterest) / tenureMonths)
  }

  if (monthlyRate === 0) {
    // Interest-free
    return roundHalfAwayFromZero(principalMinor / tenureMonths)
  }

  // EMI = P * r * (1+r)^n / ((1+r)^n - 1)
  const r = monthlyRate
  const n = tenureMonths
  const pow = Math.pow(1 + r, n)
  return roundHalfAwayFromZero((principalMinor * r * pow) / (pow - 1))
}

/**
 * Branded type for basis points (1 bp = 0.01%, 100 bps = 1.00%, 1200 bps = 12.00%).
 * Enforces compile-time safety so percentages and basis points cannot be mixed.
 */
export type Bps = number & { readonly __brand: unique symbol }

/** Convert a percentage input (e.g. 10.5 for 10.5%, 1 for 1%) to branded Bps. */
export function percentToBps(percent: number): Bps {
  return Math.round(percent * 100) as Bps
}

/** Cast or validate integer basis points to branded Bps. */
export function toBps(bps: number): Bps {
  return Math.round(bps) as Bps
}

export function computeReducingEmi(principalMinor: number, annualRateBps: Bps, tenureMonths: number): number {
  const rateFraction = annualRateBps / 10000
  const monthlyRate = rateFraction / 12
  return computeEmi(principalMinor, monthlyRate, tenureMonths, 'reducing')
}

export function computeFlatEmi(principalMinor: number, annualRateBps: Bps, tenureMonths: number): number {
  const rateFraction = annualRateBps / 10000
  const monthlyRate = rateFraction / 12
  return computeEmi(principalMinor, monthlyRate, tenureMonths, 'flat')
}

export interface RecordEmiParams {
  userId: string
  loanAccount: { id: string; name: string }
  payingAccountId: string
  terms: LoanTerms
  installmentNumber: number
  principalMinor: number
  interestMinor: number
  occurredOn: string
  now?: string
}

export function recordEmiTransactions(
  terms: LoanTerms,
  installmentNo: number,
): { principalMinor: number; interestMinor: number; totalMinor: number }

export function recordEmiTransactions(
  params: RecordEmiParams,
): { principalTx: Record<string, unknown>; interestTx: Record<string, unknown> }

export function recordEmiTransactions(
  paramsOrTerms: RecordEmiParams | LoanTerms,
  installmentNo?: number,
):
  | { principalTx: Record<string, unknown>; interestTx: Record<string, unknown> }
  | { principalMinor: number; interestMinor: number; totalMinor: number } {
  if (installmentNo !== undefined && 'annualRateBps' in paramsOrTerms) {
    const schedule = amortizationSchedule(paramsOrTerms as LoanTerms)
    const row = schedule[installmentNo - 1]
    // An installment outside the schedule has nothing to record (never fall back to installment 1).
    if (!row) return { principalMinor: 0, interestMinor: 0, totalMinor: 0 }
    return {
      principalMinor: row.principalMinor,
      interestMinor: row.interestMinor,
      totalMinor: row.totalMinor,
    }
  }

  const params = paramsOrTerms as RecordEmiParams
  const isLent = params.terms.direction === 'lent'
  const principalTx = {
    userId: params.userId,
    type: 'transfer' as const,
    accountId: isLent ? params.loanAccount.id : params.payingAccountId,
    toAccountId: isLent ? params.payingAccountId : params.loanAccount.id,
    amountMinor: params.principalMinor,
    toAmountMinor: params.principalMinor,
    baseAmountMinor: params.principalMinor,
    fxRate: '1',
    occurredOn: params.occurredOn,
    occurredTime: null,
    categoryId: null,
    payee: `Loan EMI #${params.installmentNumber} Principal`,
    note: `${isLent ? 'EMI receipt' : 'EMI payment'} for ${params.loanAccount.name}`,
    paymentMethod: null,
    adjustmentSign: null,
    recurringRuleId: null,
    recurringOccurrenceDate: null,
    source: 'loan_schedule' as const,
  }

  const interestTx = {
    userId: params.userId,
    type: (isLent ? 'income' : 'expense') as 'income' | 'expense',
    accountId: params.payingAccountId,
    toAccountId: null,
    amountMinor: params.interestMinor,
    toAmountMinor: null,
    baseAmountMinor: params.interestMinor,
    fxRate: '1',
    occurredOn: params.occurredOn,
    occurredTime: null,
    categoryId: params.terms.interestCategoryId ?? null,
    payee: `Loan EMI #${params.installmentNumber} Interest`,
    note: `Interest portion for ${params.loanAccount.name}`,
    paymentMethod: null,
    adjustmentSign: null,
    recurringRuleId: null,
    recurringOccurrenceDate: null,
    source: 'loan_schedule' as const,
  }

  return { principalTx, interestTx }
}

function flatSchedule(
  terms: LoanTerms,
  emi: number,
  prepaidPrincipal: number,
): AmortizationRow[] {
  const rows: AmortizationRow[] = []
  const { principalMinor, annualRateBps, tenureMonths, startDate, paymentDay } = terms
  const annualRate = annualRateBps / 10000

  const totalInterest = roundHalfAwayFromZero(principalMinor * annualRate * (tenureMonths / 12))
  const interestPerInstallment = roundHalfAwayFromZero(totalInterest / tenureMonths)
  // Honour a user-supplied EMI: principal per installment = EMI - interest. Otherwise split evenly.
  const principalPerInstallment =
    terms.emiMinor !== null && terms.emiMinor !== undefined && emi - interestPerInstallment > 0
      ? emi - interestPerInstallment
      : roundHalfAwayFromZero(principalMinor / tenureMonths)

  let outstanding = principalMinor - prepaidPrincipal
  let dueDate = firstDueDate(startDate, paymentDay ?? 1, terms.firstEmiDate)

  for (let i = 0; i < tenureMonths && outstanding > 0; i++) {
    const isLast = i === tenureMonths - 1
    const principalPart = isLast ? outstanding : Math.min(principalPerInstallment, outstanding)
    // The final installment absorbs interest rounding drift so total interest equals `totalInterest`.
    const interestPart = isLast
      ? Math.max(0, totalInterest - interestPerInstallment * (tenureMonths - 1))
      : interestPerInstallment
    const total = principalPart + interestPart

    outstanding -= principalPart

    rows.push({
      installmentNo: i + 1,
      installmentNumber: i + 1,
      dueDate,
      principalMinor: principalPart,
      principalPartMinor: principalPart,
      interestMinor: interestPart,
      interestPartMinor: interestPart,
      totalMinor: total,
      emiMinor: total,
      outstandingMinor: Math.max(0, outstanding),
      outstandingAfterMinor: Math.max(0, outstanding),
    })

    dueDate = nextPaymentDate(dueDate, paymentDay ?? 1)
  }

  return rows
}

/** First payment date after the loan start date on the given payment day (or explicit firstEmiDate). */
function firstDueDate(
  startDate: string,
  paymentDay: number,
  explicitFirstEmiDate?: string | null,
): string {
  if (explicitFirstEmiDate && /^\d{4}-\d{2}-\d{2}$/.test(explicitFirstEmiDate)) {
    return explicitFirstEmiDate
  }
  const [y, m] = startDate.split('-').map(Number) as [number, number]
  // Try this month first
  const clampedDay = Math.min(paymentDay, daysInMonth(y, m))
  const thisMonthDate = `${y}-${String(m).padStart(2, '0')}-${String(clampedDay).padStart(2, '0')}`
  if (thisMonthDate > startDate) return thisMonthDate
  // Otherwise next month
  return nextPaymentDate(thisMonthDate, paymentDay)
}

/**
 * Computes loan payoff progress and remaining principal across all non-deleted EMIs,
 * including backdated principal transfers dated prior to account.openingDate.
 */
export function calculateLoanPayoff(
  loanAccount: Account,
  terms: LoanTerms,
  transactions: Transaction[],
): {
  originalPrincipal: number
  paidPrincipal: number
  remainingMinor: number
  percentPaid: number
} {
  const rawBalanceMinor = accountBalance(loanAccount, transactions)
  const baseRemainingMinor =
    terms.direction === 'borrowed'
      ? Math.max(0, -rawBalanceMinor)
      : Math.max(0, rawBalanceMinor)
  // `accountBalance` already counts `loan_schedule` transfers before openingDate; only add non-schedule pre-opening transfers here.
  const preOpeningPrincipalPaid = transactions
    .filter(
      (tx) =>
        !tx.deletedAt &&
        tx.type === 'transfer' &&
        tx.source !== 'loan_schedule' &&
        tx.occurredOn < loanAccount.openingDate &&
        (terms.direction === 'borrowed'
          ? tx.toAccountId === loanAccount.id
          : tx.accountId === loanAccount.id),
    )
    .reduce((sum, tx) => sum + (tx.toAmountMinor ?? tx.amountMinor), 0)

  const remainingMinor = Math.max(0, baseRemainingMinor - preOpeningPrincipalPaid)
  const originalPrincipal = terms.principalMinor
  const paidPrincipal = Math.max(0, originalPrincipal - remainingMinor)
  const percentPaid =
    originalPrincipal > 0
      ? Math.min(100, Math.round((paidPrincipal / originalPrincipal) * 100))
      : 0

  return {
    originalPrincipal,
    paidPrincipal,
    remainingMinor,
    percentPaid,
  }
}

function nextPaymentDate(fromDate: string, paymentDay: number): string {
  const nextMonthDate = addMonths(fromDate, 1)
  const [y, m] = nextMonthDate.split('-').map(Number) as [number, number]
  const day = Math.min(paymentDay, daysInMonth(y, m))
  return `${y}-${String(m).padStart(2, '0')}-${String(day).padStart(2, '0')}`
}

/** Calculate outstanding principal from the schedule on or after a given date. */
export function outstandingAsOf(schedule: AmortizationRow[], asOfDate: string): number {
  // Find the last row whose due date has passed
  for (let i = schedule.length - 1; i >= 0; i--) {
    const row = schedule[i]!
    if (row.dueDate <= asOfDate) {
      return row.outstandingMinor
    }
  }
  // No installment is due yet: the whole principal is still outstanding.
  const first = schedule[0]
  return first ? first.outstandingMinor + first.principalMinor : 0
}

export interface DebtAccountInput {
  id: string
  name: string
  balanceMinor: number
  annualRateBps: number
  minPaymentMinor: number
}

export type PayoffStrategy = 'snowball' | 'avalanche'

export interface DebtPayoffOrderEntry {
  id: string
  name: string
  payoffMonth: number
  payoffDate: string
  totalInterestMinor: number
}

export interface DebtPayoffSimulation {
  strategy: PayoffStrategy
  monthsToPayoff: number
  payoffDate: string
  totalInterestMinor: number
  totalPaidMinor: number
  interestSavedMinor: number
  monthsSaved: number
  payoffOrder: DebtPayoffOrderEntry[]
}

function simulateSingleStrategy(
  debts: DebtAccountInput[],
  extraMonthlyMinor: number,
  strategy: PayoffStrategy,
  startDateStr: string,
): Omit<DebtPayoffSimulation, 'interestSavedMinor' | 'monthsSaved'> {
  const active = debts
    .filter((d) => d.balanceMinor > 0 && d.minPaymentMinor > 0)
    .map((d) => ({
      ...d,
      remaining: d.balanceMinor,
      interestPaid: 0,
      paidOffMonth: 0,
    }))

  if (active.length === 0) {
    return {
      strategy,
      monthsToPayoff: 0,
      payoffDate: startDateStr.substring(0, 7),
      totalInterestMinor: 0,
      totalPaidMinor: 0,
      payoffOrder: [],
    }
  }

  active.sort((a, b) =>
    strategy === 'snowball'
      ? a.remaining - b.remaining || b.annualRateBps - a.annualRateBps
      : b.annualRateBps - a.annualRateBps || a.remaining - b.remaining,
  )

  const maxMonths = 600
  let month = 0
  let totalInterestMinor = 0
  let totalPaidMinor = 0

  while (month < maxMonths && active.some((d) => d.remaining > 0)) {
    month++

    for (const d of active) {
      if (d.remaining <= 0) continue
      const monthlyRate = d.annualRateBps / 10000 / 12
      const interest = roundHalfAwayFromZero(d.remaining * monthlyRate)
      d.remaining += interest
      d.interestPaid += interest
      totalInterestMinor += interest
    }

    let extraPool = extraMonthlyMinor
    for (const d of active) {
      if (d.remaining <= 0) {
        extraPool += d.minPaymentMinor
        continue
      }
      const pay = Math.min(d.remaining, d.minPaymentMinor)
      d.remaining -= pay
      totalPaidMinor += pay
      if (pay < d.minPaymentMinor) {
        extraPool += d.minPaymentMinor - pay
      }
      if (d.remaining === 0 && d.paidOffMonth === 0) {
        d.paidOffMonth = month
      }
    }

    const prioritized = active
      .filter((d) => d.remaining > 0)
      .sort((a, b) =>
        strategy === 'snowball'
          ? a.remaining - b.remaining || b.annualRateBps - a.annualRateBps
          : b.annualRateBps - a.annualRateBps || a.remaining - b.remaining,
      )

    for (const d of prioritized) {
      if (extraPool <= 0) break
      const extraPay = Math.min(d.remaining, extraPool)
      d.remaining -= extraPay
      extraPool -= extraPay
      totalPaidMinor += extraPay
      if (d.remaining === 0 && d.paidOffMonth === 0) {
        d.paidOffMonth = month
      }
    }
  }

  const payoffOrder: DebtPayoffOrderEntry[] = [...active]
    .sort((a, b) => (a.paidOffMonth || maxMonths) - (b.paidOffMonth || maxMonths))
    .map((d) => {
      const m = d.paidOffMonth || month
      return {
        id: d.id,
        name: d.name,
        payoffMonth: m,
        payoffDate: addMonths(startDateStr, m).substring(0, 7),
        totalInterestMinor: d.interestPaid,
      }
    })

  return {
    strategy,
    monthsToPayoff: month,
    payoffDate: addMonths(startDateStr, month).substring(0, 7),
    totalInterestMinor,
    totalPaidMinor,
    payoffOrder,
  }
}

/**
 * Compares Debt Snowball vs. Debt Avalanche against minimum-payments-only baseline.
 */
export function comparePayoffStrategies(
  debts: DebtAccountInput[],
  extraMonthlyMinor: number,
  startDateStr: string,
): {
  baseline: Omit<DebtPayoffSimulation, 'interestSavedMinor' | 'monthsSaved'>
  snowball: DebtPayoffSimulation
  avalanche: DebtPayoffSimulation
} {
  const baseline = simulateSingleStrategy(debts, 0, 'snowball', startDateStr)
  const rawSnowball = simulateSingleStrategy(debts, extraMonthlyMinor, 'snowball', startDateStr)
  const rawAvalanche = simulateSingleStrategy(debts, extraMonthlyMinor, 'avalanche', startDateStr)

  return {
    baseline,
    snowball: {
      ...rawSnowball,
      interestSavedMinor: Math.max(0, baseline.totalInterestMinor - rawSnowball.totalInterestMinor),
      monthsSaved: Math.max(0, baseline.monthsToPayoff - rawSnowball.monthsToPayoff),
    },
    avalanche: {
      ...rawAvalanche,
      interestSavedMinor: Math.max(0, baseline.totalInterestMinor - rawAvalanche.totalInterestMinor),
      monthsSaved: Math.max(0, baseline.monthsToPayoff - rawAvalanche.monthsToPayoff),
    },
  }
}
