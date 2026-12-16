import { beforeEach, describe, expect, it } from 'vitest'
import { db } from '../../../db/db'
import {
  clearHomeSummaryCache,
  readHomeSummaryCache,
  writeHomeSummaryCache,
  type HomeSummaryCache,
} from '../lib/homeSummaryCache'

function makeSummary(userId: string): HomeSummaryCache {
  return {
    userId,
    baseCurrency: 'INR',
    netWorthMinor: 250000,
    assetsMinor: 300000,
    liabilitiesMinor: 50000,
    incomeMinor: 90000,
    expenseMinor: 40000,
    netSavingsMinor: 50000,
    savingsRatePercent: 56,
    accounts: [
      { id: 'acc-1', name: 'Bank', kind: 'bank', currency: 'INR', balanceMinor: 250000 },
    ],
    updatedAt: '2026-12-16T00:00:00.000Z',
  }
}

describe('homeSummaryCache per-user isolation and cleanup', () => {
  beforeEach(() => {
    clearHomeSummaryCache()
  })

  it('persists summary scoped by userId and never leaks to another user', () => {
    writeHomeSummaryCache(makeSummary('user-A'))

    expect(readHomeSummaryCache('user-A')?.netWorthMinor).toBe(250000)
    expect(readHomeSummaryCache('user-B')).toBeNull()
    expect(readHomeSummaryCache(null)).toBeNull()
  })

  it('clears all cached summaries when db.wipeAll() runs', async () => {
    writeHomeSummaryCache(makeSummary('user-A'))
    writeHomeSummaryCache(makeSummary('user-B'))

    await db.wipeAll()

    expect(readHomeSummaryCache('user-A')).toBeNull()
    expect(readHomeSummaryCache('user-B')).toBeNull()
  })
})
