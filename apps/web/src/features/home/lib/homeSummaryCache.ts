export interface CachedHomeAccount {
  id: string
  name: string
  kind: string
  currency: string
  balanceMinor: number
}

export interface HomeSummaryCache {
  userId: string
  baseCurrency: string
  netWorthMinor: number
  assetsMinor: number
  liabilitiesMinor: number
  incomeMinor: number
  expenseMinor: number
  netSavingsMinor: number
  savingsRatePercent: number
  accounts: CachedHomeAccount[]
  updatedAt: string
}

const HOME_CACHE_PREFIX = 'sanchay_home_cache_'

export function homeSummaryCacheKey(userId: string): string {
  return `${HOME_CACHE_PREFIX}${userId}`
}

export function readHomeSummaryCache(userId: string | null | undefined): HomeSummaryCache | null {
  if (!userId || typeof localStorage === 'undefined') return null
  try {
    const raw = localStorage.getItem(homeSummaryCacheKey(userId))
    if (!raw) return null
    const parsed = JSON.parse(raw) as Partial<HomeSummaryCache>
    if (
      !parsed ||
      parsed.userId !== userId ||
      typeof parsed.baseCurrency !== 'string' ||
      typeof parsed.netWorthMinor !== 'number' ||
      typeof parsed.assetsMinor !== 'number' ||
      typeof parsed.liabilitiesMinor !== 'number' ||
      typeof parsed.incomeMinor !== 'number' ||
      typeof parsed.expenseMinor !== 'number' ||
      typeof parsed.netSavingsMinor !== 'number' ||
      typeof parsed.savingsRatePercent !== 'number' ||
      !Array.isArray(parsed.accounts)
    ) {
      return null
    }
    return parsed as HomeSummaryCache
  } catch {
    return null
  }
}

export function writeHomeSummaryCache(summary: HomeSummaryCache): void {
  if (!summary.userId || typeof localStorage === 'undefined') return
  try {
    localStorage.setItem(homeSummaryCacheKey(summary.userId), JSON.stringify(summary))
  } catch {
    // Quota or private browsing mode
  }
}

export function clearHomeSummaryCache(userId?: string | null): void {
  if (typeof localStorage === 'undefined') return
  try {
    if (userId) {
      localStorage.removeItem(homeSummaryCacheKey(userId))
      return
    }
    const keysToDelete: string[] = []
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i)
      if (k && k.startsWith(HOME_CACHE_PREFIX)) keysToDelete.push(k)
    }
    for (const k of keysToDelete) {
      localStorage.removeItem(k)
    }
  } catch {
    // Ignore storage errors
  }
}
