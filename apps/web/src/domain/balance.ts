/**
 * domain/balance.ts — Account balance calculations.
 *
 * Pure functions, no side effects. The UI calls these with data from Dexie.
 *
 * @see Sanchay_spec.md section 10.1
 */
import { LIABILITY_KINDS, type Account, type Transaction } from '@sanchay/shared'

/**
 * Calculate the current balance of an account.
 *
 * balance = opening_balance + income + incoming transfers (to_amount_minor)
 *           + adjustments(+) - expense - outgoing transfers - adjustments(-)
 *
 * Only non-deleted transactions with occurred_on >= opening_date are included.
 */
export function accountBalance(account: Account, transactions: Transaction[]): number {
  let balance = account.openingBalanceMinor

  for (const tx of transactions) {
    // Skip deleted and pre-opening-date transactions, except backdated loan EMI principal transfers
    if (tx.deletedAt) continue
    const allowPreOpeningLoanEmi =
      account.kind === 'loan' && tx.source === 'loan_schedule' && tx.type === 'transfer'
    if (tx.occurredOn < account.openingDate && !allowPreOpeningLoanEmi) continue

    if (tx.accountId === account.id) {
      switch (tx.type) {
        case 'income':
          balance += tx.amountMinor
          break
        case 'expense':
          balance -= tx.amountMinor
          break
        case 'transfer':
          balance -= tx.amountMinor // money leaves this account
          break
        case 'adjustment':
          if (tx.adjustmentSign === '+') balance += tx.amountMinor
          else balance -= tx.amountMinor
          break
        default: {
          // exhaustive check
          const _never: never = tx.type
          console.error('Unknown transaction type:', _never)
        }
      }
    } else if (tx.type === 'transfer' && tx.toAccountId === account.id) {
      // Money arrives at this account
      balance += tx.toAmountMinor ?? tx.amountMinor
    }
  }

  return balance
}

/**
 * Calculate the balance of an account as of a specific date (inclusive).
 * Used for balance history charts.
 */
export function balanceOn(account: Account, transactions: Transaction[], asOfDate: string): number {
  // The account did not exist yet: its opening balance must not appear in earlier history.
  if (asOfDate < account.openingDate) return 0
  const filtered = transactions.filter((tx) => tx.occurredOn <= asOfDate)
  return accountBalance(account, filtered)
}

export interface InvestmentValuation {
  investedMinor: number
  currentValueMinor: number
  hasMarketValue: boolean
  valuedAt: string | null
  gainLossMinor: number
  gainLossPercent: number | null
}

/**
 * Computes invested cost basis (ledger balance), market valuation (or fallback to invested),
 * and unrealized gain/loss metrics for investment accounts.
 */
export function getInvestmentValuation(
  account: Account,
  transactions: Transaction[],
): InvestmentValuation {
  const investedMinor = accountBalance(account, transactions)
  const hasMarketValue =
    account.kind === 'investment' &&
    typeof account.currentValueMinor === 'number' &&
    Number.isFinite(account.currentValueMinor)
  const currentValueMinor = hasMarketValue
    ? (account.currentValueMinor as number)
    : investedMinor
  const gainLossMinor = currentValueMinor - investedMinor
  const gainLossPercent =
    investedMinor > 0
      ? Math.round((gainLossMinor / investedMinor) * 1000) / 10
      : null

  return {
    investedMinor,
    currentValueMinor,
    hasMarketValue,
    valuedAt: account.valuedAt ?? null,
    gainLossMinor,
    gainLossPercent,
  }
}

/**
 * Calculate net worth: sum of all non-archived, non-excluded account balances
 * converted to base currency using the provided rate function.
 * When `useMarketValue` is true and no historical `asOfDate` is given,
 * investment accounts use `currentValueMinor` when recorded.
 *
 * Returns { assets, liabilities, netWorth } all in base currency minor units.
 */
export function netWorth(
  accounts: Account[],
  allTransactions: Transaction[],
  getBaseAmount: (minor: number, currency: string) => number,
  asOfDate?: string,
  useMarketValue = true,
): { assets: number; liabilities: number; netWorth: number } {
  const liabilityKindSet = new Set<string>(LIABILITY_KINDS)
  let assets = 0
  let liabilities = 0

  for (const account of accounts) {
    if (account.deletedAt) continue
    if (account.archivedAt) continue
    if (account.excludeFromNetWorth) continue

    const txs = allTransactions.filter(
      (tx) => tx.accountId === account.id || tx.toAccountId === account.id,
    )
    const balance = asOfDate
      ? balanceOn(account, txs, asOfDate)
      : useMarketValue &&
          account.kind === 'investment' &&
          typeof account.currentValueMinor === 'number'
        ? account.currentValueMinor
        : accountBalance(account, txs)
    const baseBalance = getBaseAmount(balance, account.currency)

    if (liabilityKindSet.has(account.kind)) {
      if (baseBalance < 0) {
        liabilities += -baseBalance
      } else {
        // Overpayment on a credit card / liability acts as an asset credit
        assets += baseBalance
      }
    } else {
      assets += baseBalance
    }
  }

  return { assets, liabilities, netWorth: assets - liabilities }
}
