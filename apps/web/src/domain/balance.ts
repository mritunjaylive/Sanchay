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
 * Computes balances for all provided accounts in a single O(accounts + transactions) pass
 * instead of O(accounts × transactions). Optionally caps transactions at `asOfDate` (inclusive).
 */
export function computeAccountBalances(
  accounts: Account[],
  allTransactions: Transaction[],
  asOfDate?: string,
): Map<string, number> {
  const balances = new Map<string, number>()
  const accountById = new Map<string, Account>()

  for (const acc of accounts) {
    if (acc.deletedAt) continue
    accountById.set(acc.id, acc)
    balances.set(acc.id, asOfDate && asOfDate < acc.openingDate ? 0 : acc.openingBalanceMinor)
  }

  for (const tx of allTransactions) {
    if (tx.deletedAt) continue
    if (asOfDate && tx.occurredOn > asOfDate) continue

    const src = accountById.get(tx.accountId)
    if (src) {
      const skipForAsOf = Boolean(asOfDate && asOfDate < src.openingDate)
      const allowPreOpeningLoanEmi =
        src.kind === 'loan' && tx.source === 'loan_schedule' && tx.type === 'transfer'
      if (!skipForAsOf && (tx.occurredOn >= src.openingDate || allowPreOpeningLoanEmi)) {
        const prev = balances.get(src.id) ?? 0
        switch (tx.type) {
          case 'income':
            balances.set(src.id, prev + tx.amountMinor)
            break
          case 'expense':
          case 'transfer':
            balances.set(src.id, prev - tx.amountMinor)
            break
          case 'adjustment':
            balances.set(
              src.id,
              tx.adjustmentSign === '+' ? prev + tx.amountMinor : prev - tx.amountMinor,
            )
            break
        }
      }
    }

    if (tx.type === 'transfer' && tx.toAccountId) {
      const dest = accountById.get(tx.toAccountId)
      if (dest) {
        const skipForAsOf = Boolean(asOfDate && asOfDate < dest.openingDate)
        const allowPreOpeningLoanEmi =
          dest.kind === 'loan' && tx.source === 'loan_schedule' && tx.type === 'transfer'
        if (!skipForAsOf && (tx.occurredOn >= dest.openingDate || allowPreOpeningLoanEmi)) {
          const prev = balances.get(dest.id) ?? 0
          balances.set(dest.id, prev + (tx.toAmountMinor ?? tx.amountMinor))
        }
      }
    }
  }

  return balances
}

/**
 * Calculate net worth: sum of all non-archived, non-excluded account balances
 * converted to base currency using the provided rate function.
 * When `useMarketValue` is true and no historical `asOfDate` is given,
 * investment accounts use `currentValueMinor` when recorded.
 *
 * Runs in O(accounts + transactions) single pass.
 */
export function netWorth(
  accounts: Account[],
  allTransactions: Transaction[],
  getBaseAmount: (minor: number, currency: string) => number,
  asOfDate?: string,
  useMarketValue = true,
): { assets: number; liabilities: number; netWorth: number } {
  const liabilityKindSet = new Set<string>(LIABILITY_KINDS)
  const balanceMap = computeAccountBalances(accounts, allTransactions, asOfDate)
  let assets = 0
  let liabilities = 0

  for (const account of accounts) {
    if (account.deletedAt) continue
    if (account.archivedAt) continue
    if (account.excludeFromNetWorth) continue

    const ledgerBalance = balanceMap.get(account.id) ?? 0
    const balance =
      !asOfDate &&
      useMarketValue &&
      account.kind === 'investment' &&
      typeof account.currentValueMinor === 'number'
        ? account.currentValueMinor
        : ledgerBalance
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

export interface NetWorthPoint {
  assets: number
  liabilities: number
  netWorth: number
}

/**
 * Computes net worth across multiple dates in a single O(accounts + transactions + dates * log(dates)) pass,
 * producing identical values to calling `netWorth(..., date)` for each date individually.
 */
export function netWorthSeries(
  accounts: Account[],
  allTransactions: Transaction[],
  dates: readonly string[],
  getBaseAmount: (minor: number, currency: string) => number,
): NetWorthPoint[] {
  if (dates.length === 0) return []

  const indexedDates = dates
    .map((date, originalIdx) => ({ date, originalIdx }))
    .sort((a, b) => a.date.localeCompare(b.date))
  const D = indexedDates.length
  const maxDate = indexedDates[D - 1]!.date

  const eligibleAccounts: Account[] = []
  const accountIdxById = new Map<string, number>()
  for (const acc of accounts) {
    if (acc.deletedAt || acc.archivedAt || acc.excludeFromNetWorth) continue
    accountIdxById.set(acc.id, eligibleAccounts.length)
    eligibleAccounts.push(acc)
  }

  const A = eligibleAccounts.length
  const results: NetWorthPoint[] = new Array(D)
  if (A === 0) {
    for (let i = 0; i < D; i++) {
      results[i] = { assets: 0, liabilities: 0, netWorth: 0 }
    }
    return results
  }

  const findSlot = (targetDate: string): number => {
    let lo = 0
    let hi = D
    while (lo < hi) {
      const mid = (lo + hi) >>> 1
      if (indexedDates[mid]!.date < targetDate) lo = mid + 1
      else hi = mid
    }
    return lo
  }

  const deltas: Array<Map<number, number> | null> = new Array(D).fill(null)
  const addDelta = (slot: number, accIdx: number, amount: number) => {
    if (slot >= D || amount === 0) return
    let bucket = deltas[slot]
    if (!bucket) {
      bucket = new Map<number, number>()
      deltas[slot] = bucket
    }
    bucket.set(accIdx, (bucket.get(accIdx) ?? 0) + amount)
  }

  for (let accIdx = 0; accIdx < A; accIdx++) {
    const acc = eligibleAccounts[accIdx]!
    if (acc.openingDate <= maxDate && acc.openingBalanceMinor !== 0) {
      addDelta(findSlot(acc.openingDate), accIdx, acc.openingBalanceMinor)
    }
  }

  for (const tx of allTransactions) {
    if (tx.deletedAt) continue
    if (tx.occurredOn > maxDate) continue

    const srcIdx = accountIdxById.get(tx.accountId)
    if (srcIdx !== undefined) {
      const src = eligibleAccounts[srcIdx]!
      const allowPreOpeningLoanEmi =
        src.kind === 'loan' && tx.source === 'loan_schedule' && tx.type === 'transfer'
      if (tx.occurredOn >= src.openingDate || allowPreOpeningLoanEmi) {
        const effectiveDate = tx.occurredOn < src.openingDate ? src.openingDate : tx.occurredOn
        if (effectiveDate <= maxDate) {
          const slot = findSlot(effectiveDate)
          switch (tx.type) {
            case 'income':
              addDelta(slot, srcIdx, tx.amountMinor)
              break
            case 'expense':
            case 'transfer':
              addDelta(slot, srcIdx, -tx.amountMinor)
              break
            case 'adjustment':
              addDelta(slot, srcIdx, tx.adjustmentSign === '+' ? tx.amountMinor : -tx.amountMinor)
              break
          }
        }
      }
    }

    if (tx.type === 'transfer' && tx.toAccountId) {
      const destIdx = accountIdxById.get(tx.toAccountId)
      if (destIdx !== undefined) {
        const dest = eligibleAccounts[destIdx]!
        const allowPreOpeningLoanEmi =
          dest.kind === 'loan' && tx.source === 'loan_schedule' && tx.type === 'transfer'
        if (tx.occurredOn >= dest.openingDate || allowPreOpeningLoanEmi) {
          const effectiveDate = tx.occurredOn < dest.openingDate ? dest.openingDate : tx.occurredOn
          if (effectiveDate <= maxDate) {
            addDelta(findSlot(effectiveDate), destIdx, tx.toAmountMinor ?? tx.amountMinor)
          }
        }
      }
    }
  }

  const liabilityKindSet = new Set<string>(LIABILITY_KINDS)
  const runningBalances = new Array<number>(A).fill(0)

  for (let k = 0; k < D; k++) {
    const bucket = deltas[k]
    if (bucket) {
      for (const [accIdx, delta] of bucket.entries()) {
        runningBalances[accIdx] = runningBalances[accIdx]! + delta
      }
    }

    let assets = 0
    let liabilities = 0
    for (let accIdx = 0; accIdx < A; accIdx++) {
      const acc = eligibleAccounts[accIdx]!
      const baseBalance = getBaseAmount(runningBalances[accIdx]!, acc.currency)
      if (liabilityKindSet.has(acc.kind)) {
        if (baseBalance < 0) liabilities += -baseBalance
        else assets += baseBalance
      } else {
        assets += baseBalance
      }
    }

    results[indexedDates[k]!.originalIdx] = {
      assets,
      liabilities,
      netWorth: assets - liabilities,
    }
  }

  return results
}
