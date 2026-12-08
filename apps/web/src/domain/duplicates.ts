/**
 * domain/duplicates.ts — Pure duplicate transaction candidate detector.
 * Zero DOM/window dependencies.
 */

import type { Transaction } from '@sanchay/shared'

export type DuplicateConfidence = 'high' | 'medium'

export interface DuplicateCandidate {
  key: string
  left: Transaction
  right: Transaction
  dayDiff: number
  confidence: DuplicateConfidence
  reason: string
}

export function buildDuplicatePairKey(idA: string, idB: string): string {
  return idA < idB ? `${idA}::${idB}` : `${idB}::${idA}`
}

function parseIsoDayUtcMs(isoDate: string): number {
  const parts = isoDate.split('-')
  if (parts.length !== 3) return NaN
  const y = Number(parts[0])
  const m = Number(parts[1])
  const d = Number(parts[2])
  if (!Number.isFinite(y) || !Number.isFinite(m) || !Number.isFinite(d)) return NaN
  return Date.UTC(y, m - 1, d)
}

export function calendarDayDiff(dateA: string, dateB: string): number {
  const msA = parseIsoDayUtcMs(dateA)
  const msB = parseIsoDayUtcMs(dateB)
  if (Number.isNaN(msA) || Number.isNaN(msB)) return Infinity
  return Math.round(Math.abs(msA - msB) / 86_400_000)
}

function normalizePayee(payee: string | null | undefined): string {
  return (payee ?? '').trim().toLowerCase().replace(/\s+/g, ' ')
}

/**
 * Scans non-deleted transactions and groups candidates with the same `type`, `accountId`,
 * and `amountMinor` occurring within +/- 1 calendar day.
 */
export function findDuplicateCandidates(
  transactions: Transaction[],
  ignoredPairs?: Set<string> | ReadonlyArray<string>,
): DuplicateCandidate[] {
  const ignoredSet =
    ignoredPairs instanceof Set ? ignoredPairs : new Set(ignoredPairs ?? [])

  const buckets = new Map<string, Transaction[]>()
  for (const tx of transactions) {
    if (tx.deletedAt) continue
    const groupKey = `${tx.type}|${tx.accountId}|${tx.amountMinor}`
    const bucket = buckets.get(groupKey)
    if (bucket) bucket.push(tx)
    else buckets.set(groupKey, [tx])
  }

  const candidates: DuplicateCandidate[] = []
  const seenPairs = new Set<string>()

  for (const bucket of buckets.values()) {
    if (bucket.length < 2) continue
    const sorted = [...bucket].sort((a, b) =>
      b.occurredOn.localeCompare(a.occurredOn) || b.createdAt.localeCompare(a.createdAt),
    )

    for (let i = 0; i < sorted.length; i++) {
      const left = sorted[i]!
      for (let j = i + 1; j < sorted.length; j++) {
        const right = sorted[j]!
        const dayDiff = calendarDayDiff(left.occurredOn, right.occurredOn)
        if (dayDiff > 1) continue

        const key = buildDuplicatePairKey(left.id, right.id)
        if (ignoredSet.has(key) || seenPairs.has(key)) continue
        seenPairs.add(key)

        const payeeL = normalizePayee(left.payee)
        const payeeR = normalizePayee(right.payee)
        const payeeMatches = Boolean(payeeL && payeeR && payeeL === payeeR)
        const sameDayAndCat =
          dayDiff === 0 &&
          left.categoryId !== null &&
          left.categoryId === right.categoryId

        const confidence: DuplicateConfidence =
          payeeMatches || sameDayAndCat ? 'high' : 'medium'

        const reason = payeeMatches
          ? dayDiff === 0
            ? 'Same day, amount, account & payee'
            : 'Within 1 day, same amount, account & payee'
          : dayDiff === 0
            ? 'Same day, type, account & amount'
            : 'Within 1 day, same type, account & amount'

        candidates.push({
          key,
          left,
          right,
          dayDiff,
          confidence,
          reason,
        })
      }
    }
  }

  return candidates.sort((a, b) => {
    if (a.confidence !== b.confidence) {
      return a.confidence === 'high' ? -1 : 1
    }
    return b.left.occurredOn.localeCompare(a.left.occurredOn)
  })
}
