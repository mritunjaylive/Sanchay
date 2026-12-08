/**
 * domain/splits.ts — Pure attribution helpers for split transactions.
 *
 * Ensures category reports and budgets attribute split amounts per split category
 * rather than double-counting the parent transaction.
 * Uses BigInt arithmetic + largest-remainder allocation so split base amounts
 * always sum identically to the transaction base amount without rounding drift.
 */

import type { Transaction, TransactionSplit } from '@sanchay/shared'

export function groupActiveSplitsByTransaction(
  splits?: TransactionSplit[],
): Map<string, TransactionSplit[]> {
  const map = new Map<string, TransactionSplit[]>()
  if (!splits || splits.length === 0) return map

  for (const s of splits) {
    if (s.deletedAt) continue
    const list = map.get(s.transactionId)
    if (list) {
      list.push(s)
    } else {
      map.set(s.transactionId, [s])
    }
  }
  return map
}

function roundHalfAwayBigInt(numerator: bigint, denominator: bigint): number {
  if (denominator <= 0n) return 0
  const half = denominator / 2n
  const q =
    numerator >= 0n
      ? (numerator + half) / denominator
      : (numerator - half) / denominator
  return Number(q)
}

export function splitBaseAmountMinor(tx: Transaction, split: TransactionSplit): number {
  const txBase = tx.baseAmountMinor ?? tx.amountMinor
  if (tx.amountMinor <= 0 || txBase === tx.amountMinor) {
    return split.amountMinor
  }
  return roundHalfAwayBigInt(BigInt(split.amountMinor) * BigInt(txBase), BigInt(tx.amountMinor))
}

/**
 * Distributes `tx`'s base amount across `txSplits` using BigInt largest-remainder
 * allocation so the sum of split base amounts matches the transaction's total base amount.
 */
function allocateSplitsBaseAmounts(
  tx: Transaction,
  txSplits: TransactionSplit[],
): Array<{ categoryId: string | null; amountMinor: number }> {
  const txBase = tx.baseAmountMinor ?? tx.amountMinor
  if (tx.amountMinor <= 0 || txBase === tx.amountMinor) {
    return txSplits.map((s) => ({
      categoryId: s.categoryId,
      amountMinor: s.amountMinor,
    }))
  }

  const totalTxAmount = BigInt(tx.amountMinor)
  const splitSum = txSplits.reduce((acc, s) => acc + BigInt(s.amountMinor), 0n)
  const targetTotal =
    splitSum === totalTxAmount
      ? txBase
      : roundHalfAwayBigInt(splitSum * BigInt(txBase), totalTxAmount)

  const sign = targetTotal < 0 ? -1 : 1
  const absTarget = BigInt(Math.abs(targetTotal))
  const absTxBase = BigInt(Math.abs(txBase))

  const items = txSplits.map((s, idx) => {
    const num = BigInt(Math.max(0, s.amountMinor)) * absTxBase
    const floored = Number(num / totalTxAmount)
    const remainder = num % totalTxAmount
    return { idx, categoryId: s.categoryId, amountMinor: floored, remainder }
  })

  const sumFloored = items.reduce((acc, item) => acc + BigInt(item.amountMinor), 0n)
  let remaining = Number(absTarget - sumFloored)

  if (remaining > 0) {
    const byRemainder = [...items].sort(
      (a, b) => (b.remainder > a.remainder ? 1 : b.remainder < a.remainder ? -1 : a.idx - b.idx),
    )
    for (let i = 0; i < remaining && i < byRemainder.length; i++) {
      byRemainder[i]!.amountMinor += 1
    }
  } else if (remaining < 0) {
    const bySmallestRemainder = [...items].sort(
      (a, b) => (a.remainder < b.remainder ? -1 : a.remainder > b.remainder ? 1 : b.idx - a.idx),
    )
    for (let i = 0; remaining < 0 && i < bySmallestRemainder.length; i++) {
      const target = bySmallestRemainder[i]!
      if (target.amountMinor > 0) {
        target.amountMinor -= 1
        remaining += 1
      }
    }
  }

  return items.map((item) => ({
    categoryId: item.categoryId,
    amountMinor: sign * item.amountMinor,
  }))
}

/**
 * Resolves the category-level contributions of a single transaction.
 * If active splits exist, returns one entry per split allocated via largest-remainder;
 * otherwise returns the parent category entry.
 */
export function resolveCategoryAllocations(
  tx: Transaction,
  splitsByTx: Map<string, TransactionSplit[]>,
): Array<{ categoryId: string | null; amountMinor: number }> {
  const txSplits = splitsByTx.get(tx.id)
  if (txSplits && txSplits.length > 0) {
    return allocateSplitsBaseAmounts(tx, txSplits)
  }
  return [
    {
      categoryId: tx.categoryId,
      amountMinor: tx.baseAmountMinor ?? tx.amountMinor,
    },
  ]
}
