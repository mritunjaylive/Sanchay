/**
 * domain/splits.ts — Pure attribution helpers for split transactions.
 *
 * Ensures category reports and budgets attribute split amounts per split category
 * rather than double-counting the parent transaction.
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

export function splitBaseAmountMinor(tx: Transaction, split: TransactionSplit): number {
  const txBase = tx.baseAmountMinor ?? tx.amountMinor
  if (tx.amountMinor <= 0 || txBase === tx.amountMinor) {
    return split.amountMinor
  }
  return Math.round((split.amountMinor * txBase) / tx.amountMinor)
}

/**
 * Resolves the category-level contributions of a single transaction.
 * If active splits exist, returns one entry per split; otherwise returns the parent category entry.
 */
export function resolveCategoryAllocations(
  tx: Transaction,
  splitsByTx: Map<string, TransactionSplit[]>,
): Array<{ categoryId: string | null; amountMinor: number }> {
  const txSplits = splitsByTx.get(tx.id)
  if (txSplits && txSplits.length > 0) {
    return txSplits.map((s) => ({
      categoryId: s.categoryId,
      amountMinor: splitBaseAmountMinor(tx, s),
    }))
  }
  return [
    {
      categoryId: tx.categoryId,
      amountMinor: tx.baseAmountMinor ?? tx.amountMinor,
    },
  ]
}
