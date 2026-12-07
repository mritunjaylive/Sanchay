/**
 * domain/creditCards.ts — Credit card & PayLater statement, due date, utilization,
 * and Balance Payable (billed) vs Outstanding (unbilled) logic.
 *
 * Pure functions, no side effects.
 *
 * @see Sanchay_spec.md section 10.7
 */

import type { Account, Transaction } from '@sanchay/shared'
import { accountBalance, balanceOn } from './balance'
import { todayLocal } from './dates'

export const UNBILLED_OPENING_NOTE = 'Unbilled balance prior to setup'

export interface CreditCardSummary {
  account: Account
  creditLimitMinor: number | null
  currentBalanceMinor: number // negative if owed
  totalDebtMinor: number // absolute total debt (payable + unbilled)
  owedMinor: number // alias for totalDebtMinor
  payableMinor: number // billed dues awaiting payment
  unbilledMinor: number // current-cycle unbilled spends
  availableCreditMinor: number | null
  utilizationPercent: number | null
  lastStatementDate: string | null
  paymentDueDate: string | null
  statementAmountDueMinor: number // alias for payableMinor
}

/**
 * Computes statement date and payment due date for a credit card / pay_later account.
 * Given a reference date (defaults to today), determines the most recent statement date
 * and the corresponding due date.
 */
export function getCardStatementDates(
  account: Account,
  todayStr = todayLocal(),
): { lastStatementDate: string; paymentDueDate: string } | null {
  if (!account.statementDay || !account.dueDay) {
    return null
  }

  const parts = todayStr.split('-').map(Number)
  const currentYear = parts[0] ?? 2026
  const currentMonth = parts[1] ?? 10
  const currentDay = parts[2] ?? 1

  let statementYear = currentYear
  let statementMonth = currentMonth

  // If today is before statementDay, the last statement was last month
  if (currentDay < account.statementDay) {
    statementMonth -= 1
    if (statementMonth === 0) {
      statementMonth = 12
      statementYear -= 1
    }
  }

  // Days in statement month
  const daysInStatementMonth = new Date(statementYear, statementMonth, 0).getDate()
  const clampedStatementDay = Math.min(account.statementDay, daysInStatementMonth)
  const lastStatementDate = `${statementYear}-${String(statementMonth).padStart(2, '0')}-${String(clampedStatementDay).padStart(2, '0')}`

  // Payment is due on dueDay. If dueDay falls after the statement day it is in the SAME month
  // (statement 5th -> due 25th); otherwise it is in the following month (statement 25th -> due 10th).
  let dueYear = statementYear
  let dueMonth = statementMonth
  if (account.dueDay <= account.statementDay) {
    dueMonth += 1
    if (dueMonth === 13) {
      dueMonth = 1
      dueYear += 1
    }
  }

  const daysInDueMonth = new Date(dueYear, dueMonth, 0).getDate()
  const clampedDueDay = Math.min(account.dueDay, daysInDueMonth)
  const paymentDueDate = `${dueYear}-${String(dueMonth).padStart(2, '0')}-${String(clampedDueDay).padStart(2, '0')}`

  return { lastStatementDate, paymentDueDate }
}

function isRepaymentTx(tx: Transaction, accountId: string): number {
  if (tx.type === 'transfer' && tx.toAccountId === accountId) {
    return tx.toAmountMinor ?? tx.amountMinor
  }
  if (tx.accountId === accountId && tx.type === 'adjustment' && tx.adjustmentSign === '+') {
    return tx.amountMinor
  }
  return 0
}

/**
 * Calculates complete credit card / PayLater summary:
 * - `payableMinor`: only billed statement dues awaiting payment
 * - `unbilledMinor`: only current-cycle unbilled spends (totalDebtMinor - payableMinor)
 * - `totalDebtMinor` (`owedMinor`): full debt used for Net Worth and Credit Limit utilization
 */
export function getCreditCardSummary(
  account: Account,
  transactions: Transaction[],
  todayStr = todayLocal(),
): CreditCardSummary {
  const currentBalanceMinor = accountBalance(account, transactions)
  const totalDebtMinor = currentBalanceMinor < 0 ? Math.abs(currentBalanceMinor) : 0

  const creditLimitMinor = account.creditLimitMinor ?? null
  let availableCreditMinor: number | null = null
  let utilizationPercent: number | null = null

  if (creditLimitMinor && creditLimitMinor > 0) {
    availableCreditMinor = Math.max(0, creditLimitMinor - totalDebtMinor)
    utilizationPercent = Math.min(100, Math.round((totalDebtMinor / creditLimitMinor) * 1000) / 10)
  }

  const isOpeningUnbilledTx = (tx: Transaction) =>
    tx.type === 'adjustment' &&
    tx.adjustmentSign === '-' &&
    tx.note === UNBILLED_OPENING_NOTE

  const dates = getCardStatementDates(account, todayStr)
  const hasExplicitOpeningBilled = typeof account.openingBilledMinor === 'number'
  const hasLegacyOpeningUnbilledTx = transactions.some(
    (tx) => !tx.deletedAt && isOpeningUnbilledTx(tx),
  )

  // Case B runs once a statement cycle has closed on/after openingDate (unless user just set up explicit billed/unbilled split on the statement day itself).
  const hasRolledStatementCycle = Boolean(
    dates &&
      (hasExplicitOpeningBilled
        ? dates.lastStatementDate > account.openingDate
        : dates.lastStatementDate >= account.openingDate),
  )

  let payableMinor = 0

  if (dates && hasRolledStatementCycle) {
    // Case B: Compute balance as of the most recent statement date, excluding legacy opening-unbilled markers if any
    const eligibleUpToStatement = hasLegacyOpeningUnbilledTx
      ? transactions.filter((tx) => !tx.deletedAt && !isOpeningUnbilledTx(tx))
      : transactions
    const balanceAtStatement = balanceOn(account, eligibleUpToStatement, dates.lastStatementDate)
    const statementOwed = balanceAtStatement < 0 ? Math.abs(balanceAtStatement) : 0

    const paymentsAfterStatement = transactions
      .filter((tx) => !tx.deletedAt && tx.occurredOn > dates.lastStatementDate)
      .reduce((sum, tx) => sum + isRepaymentTx(tx, account.id), 0)

    payableMinor = Math.min(totalDebtMinor, Math.max(0, statementOwed - paymentsAfterStatement))
  } else {
    // Case A: No billing date has passed since setup
    const initialBilledOwed = hasExplicitOpeningBilled
      ? Math.max(0, account.openingBilledMinor ?? 0)
      : account.openingBalanceMinor < 0
        ? Math.abs(account.openingBalanceMinor)
        : 0

    const paymentsSinceOpening = transactions
      .filter((tx) => !tx.deletedAt && tx.occurredOn >= account.openingDate)
      .reduce((sum, tx) => sum + isRepaymentTx(tx, account.id), 0)

    payableMinor = Math.min(totalDebtMinor, Math.max(0, initialBilledOwed - paymentsSinceOpening))
  }

  const unbilledMinor = Math.max(0, totalDebtMinor - payableMinor)

  return {
    account,
    creditLimitMinor,
    currentBalanceMinor,
    totalDebtMinor,
    owedMinor: totalDebtMinor,
    payableMinor,
    unbilledMinor,
    availableCreditMinor,
    utilizationPercent,
    lastStatementDate: dates?.lastStatementDate ?? null,
    paymentDueDate: dates?.paymentDueDate ?? null,
    statementAmountDueMinor: payableMinor,
  }
}
