/**
 * domain/suggestions.ts — Local rule-based payee autocomplete and category suggestion.
 *
 * Pure functions, no side effects, no network calls.
 *
 * @see Sanchay_spec.md section 10.10
 */

import type { Account, Category, Transaction, TransactionType } from '@sanchay/shared'
import { todayLocal } from './dates'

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

function parseYmdUtcMs(ymd: string): number {
  const parts = ymd.split('-')
  if (parts.length !== 3) return Number.NaN
  return Date.UTC(Number(parts[0]), Number(parts[1]) - 1, Number(parts[2]))
}

/**
 * Ranks categories of a given transaction type by recent frequency & recency
 * over a 90-day lookback window using in-memory transactions (zero extra DB queries).
 * Falls back smoothly to category `sortOrder` when no history exists.
 */
export function rankQuickCategories(
  transactions: Transaction[],
  categories: Category[],
  kind: TransactionType,
  referenceDateStr: string = todayLocal(),
  limit = 8,
): Category[] {
  const filtered = categories.filter((c) => !c.deletedAt && c.kind === kind)
  if (filtered.length <= limit) {
    // Still prefer weighted ranking when >= 2 categories have history so most frequent is first
    if (filtered.length <= 1) return filtered
  }

  const refMs = parseYmdUtcMs(referenceDateStr)
  const WINDOW_DAYS = 90
  const DAY_MS = 86_400_000

  const stats = new Map<string, { score: number; latestOn: string }>()
  for (const tx of transactions) {
    if (tx.deletedAt || tx.type !== kind || !tx.categoryId) continue
    const txMs = parseYmdUtcMs(tx.occurredOn)
    if (!Number.isFinite(txMs) || !Number.isFinite(refMs)) continue
    const ageDays = Math.floor((refMs - txMs) / DAY_MS)
    if (ageDays > WINDOW_DAYS) continue
    const clampedAge = Math.max(0, ageDays)
    const weight = 1 + Math.max(0, WINDOW_DAYS - clampedAge) / 30
    const prev = stats.get(tx.categoryId)
    stats.set(tx.categoryId, {
      score: (prev?.score ?? 0) + weight,
      latestOn: !prev || tx.occurredOn > prev.latestOn ? tx.occurredOn : prev.latestOn,
    })
  }

  return [...filtered]
    .sort((a, b) => {
      const sa = stats.get(a.id)
      const sb = stats.get(b.id)
      const scoreDiff = (sb?.score ?? 0) - (sa?.score ?? 0)
      if (Math.abs(scoreDiff) > 1e-6) return scoreDiff
      const latestDiff = (sb?.latestOn ?? '').localeCompare(sa?.latestOn ?? '')
      if (latestDiff !== 0) return latestDiff
      return (a.sortOrder ?? 0) - (b.sortOrder ?? 0)
    })
    .slice(0, limit)
}

/**
 * Ranks active non-archived accounts by most-recent usage & frequency
 * over a 90-day lookback window (counting both source and transfer destination),
 * falling back smoothly to `sortOrder`. Always ensures `includeAccountId` stays visible.
 */
export function rankQuickAccounts(
  transactions: Transaction[],
  accounts: Account[],
  referenceDateStr: string = todayLocal(),
  limit = 4,
  includeAccountId?: string,
): Account[] {
  const active = accounts.filter((a) => !a.deletedAt && !a.archivedAt)
  if (active.length === 0) return []

  const refMs = parseYmdUtcMs(referenceDateStr)
  const WINDOW_DAYS = 90
  const DAY_MS = 86_400_000

  const stats = new Map<string, { score: number; latestOn: string }>()
  for (const tx of transactions) {
    if (tx.deletedAt) continue
    const txMs = parseYmdUtcMs(tx.occurredOn)
    if (!Number.isFinite(txMs) || !Number.isFinite(refMs)) continue
    const ageDays = Math.floor((refMs - txMs) / DAY_MS)
    if (ageDays > WINDOW_DAYS) continue
    const clampedAge = Math.max(0, ageDays)
    const weight = 1 + Math.max(0, WINDOW_DAYS - clampedAge) / 30

    for (const accId of [tx.accountId, tx.toAccountId]) {
      if (!accId) continue
      const prev = stats.get(accId)
      stats.set(accId, {
        score: (prev?.score ?? 0) + weight,
        latestOn: !prev || tx.occurredOn > prev.latestOn ? tx.occurredOn : prev.latestOn,
      })
    }
  }

  const sorted = [...active].sort((a, b) => {
    const sa = stats.get(a.id)
    const sb = stats.get(b.id)
    const latestDiff = (sb?.latestOn ?? '').localeCompare(sa?.latestOn ?? '')
    if (latestDiff !== 0) return latestDiff
    const scoreDiff = (sb?.score ?? 0) - (sa?.score ?? 0)
    if (Math.abs(scoreDiff) > 1e-6) return scoreDiff
    return (a.sortOrder ?? 0) - (b.sortOrder ?? 0)
  })

  const slice = sorted.slice(0, limit)
  if (includeAccountId && !slice.some((a) => a.id === includeAccountId)) {
    const selected = active.find((a) => a.id === includeAccountId)
    if (selected) {
      return slice.length >= limit ? [...slice.slice(0, Math.max(0, limit - 1)), selected] : [...slice, selected]
    }
  }
  return slice
}
