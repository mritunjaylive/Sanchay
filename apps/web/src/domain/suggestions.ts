/**
 * domain/suggestions.ts — Local rule-based payee autocomplete and category suggestion.
 *
 * Pure functions, no side effects, no network calls.
 *
 * @see Sanchay_spec.md section 10.10
 */

import type { Transaction } from '@sanchay/shared'

export interface CategorySuggestion {
  categoryId: string
  frequency: number
}

/**
 * Suggests payees matching a typed query prefix (case-insensitive).
 * Returns ranked unique payee names sorted by recent frequency.
 */
export function suggestPayees(
  transactions: Transaction[],
  query: string,
  limit = 5,
): string[] {
  const normalizedQuery = query.trim().toLowerCase()
  if (!normalizedQuery) return []

  const frequencyMap = new Map<string, number>()
  const originalCasingMap = new Map<string, string>()
  const lastSeenMap = new Map<string, string>()

  for (const tx of transactions) {
    if (tx.deletedAt || !tx.payee) continue

    const trimmed = tx.payee.trim()
    const lower = trimmed.toLowerCase()

    if (lower.includes(normalizedQuery)) {
      frequencyMap.set(lower, (frequencyMap.get(lower) ?? 0) + 1)
      if (!originalCasingMap.has(lower)) {
        originalCasingMap.set(lower, trimmed)
      }
      if (tx.occurredOn > (lastSeenMap.get(lower) ?? '')) {
        lastSeenMap.set(lower, tx.occurredOn)
      }
    }
  }

  // Rank: prefix matches first, then by frequency, then by most recent use.
  return Array.from(frequencyMap.entries())
    .sort((a, b) => {
      const prefixA = a[0].startsWith(normalizedQuery) ? 1 : 0
      const prefixB = b[0].startsWith(normalizedQuery) ? 1 : 0
      if (prefixA !== prefixB) return prefixB - prefixA
      if (a[1] !== b[1]) return b[1] - a[1]
      return (lastSeenMap.get(b[0]) ?? '').localeCompare(lastSeenMap.get(a[0]) ?? '')
    })
    .slice(0, limit)
    .map(([lower]) => originalCasingMap.get(lower)!)
}

/**
 * Suggests the most likely category for a given payee name based on past transactions.
 * Matches case-insensitively, ranks categories by frequency.
 */
export function suggestCategoryForPayee(
  transactions: Transaction[],
  payee: string,
  limit = 3,
): CategorySuggestion[] {
  const normalizedPayee = payee.trim().toLowerCase()
  if (!normalizedPayee) return []

  const categoryFrequency = new Map<string, number>()

  for (const tx of transactions) {
    if (tx.deletedAt || !tx.payee || !tx.categoryId) continue

    if (tx.payee.trim().toLowerCase() === normalizedPayee) {
      categoryFrequency.set(tx.categoryId, (categoryFrequency.get(tx.categoryId) ?? 0) + 1)
    }
  }

  return Array.from(categoryFrequency.entries())
    .sort((a, b) => b[1] - a[1])
    .slice(0, limit)
    .map(([categoryId, frequency]) => ({ categoryId, frequency }))
}

export type TimeOfDayBucket = 'morning' | 'afternoon' | 'evening' | 'night'

export function getTimeOfDayBucket(occurredTime?: string | null): TimeOfDayBucket | null {
  if (!occurredTime) return null
  const match = occurredTime.trim().match(/^(\d{1,2}):(\d{2})/)
  if (!match) return null
  const hour = Number(match[1])
  if (!Number.isFinite(hour) || hour < 0 || hour > 23) return null
  if (hour >= 5 && hour < 12) return 'morning'
  if (hour >= 12 && hour < 17) return 'afternoon'
  if (hour >= 17 && hour < 22) return 'evening'
  return 'night'
}

/**
 * Suggests the most frequently used category for the current time-of-day window
 * (e.g. breakfast/coffee in the morning, lunch in afternoon, dinner/groceries in evening).
 */
export function suggestCategoryForTimeOfDay(
  transactions: Transaction[],
  occurredTime: string | null | undefined,
  validCategoryIds?: Set<string>,
  kind: 'expense' | 'income' | 'transfer' = 'expense',
): string | null {
  const targetBucket = getTimeOfDayBucket(occurredTime)
  if (!targetBucket) return null

  const counts = new Map<string, { freq: number; latest: string }>()
  for (const tx of transactions) {
    if (tx.deletedAt || tx.type !== kind || !tx.categoryId) continue
    if (validCategoryIds && !validCategoryIds.has(tx.categoryId)) continue
    const bucket = getTimeOfDayBucket(tx.occurredTime)
    if (bucket !== targetBucket) continue

    const prev = counts.get(tx.categoryId)
    const freq = (prev?.freq ?? 0) + 1
    const latest = !prev || tx.occurredOn > prev.latest ? tx.occurredOn : prev.latest
    counts.set(tx.categoryId, { freq, latest })
  }

  let bestId: string | null = null
  let bestFreq = 0
  let bestLatest = ''
  for (const [catId, stats] of counts.entries()) {
    if (stats.freq > bestFreq || (stats.freq === bestFreq && stats.latest > bestLatest)) {
      bestId = catId
      bestFreq = stats.freq
      bestLatest = stats.latest
    }
  }
  return bestId
}
