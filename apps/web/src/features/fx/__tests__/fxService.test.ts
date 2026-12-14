import { describe, it, expect, beforeEach, vi } from 'vitest'
import 'fake-indexeddb/auto'
import { db } from '../../../db/db'
import { CURRENCY_MIGRATION_KV_KEY, fxService } from '../services/fxService'

let mockSupabaseRows: Array<{ date: string; quote: string; rate_per_usd: number }> = []

interface MockQueryBuilder {
  select: () => MockQueryBuilder
  eq: (col: string, val: string) => MockQueryBuilder
  lte: (col: string, val: string) => MockQueryBuilder
  abortSignal: () => MockQueryBuilder
  order: (col?: string, opts?: { ascending?: boolean }) => MockQueryBuilder
  limit: (n?: number) => MockQueryBuilder
  then: <TResult1 = unknown, TResult2 = never>(
    resolve?: ((value: { data: typeof mockSupabaseRows }) => TResult1 | PromiseLike<TResult1>) | null,
    reject?: ((reason: unknown) => TResult2 | PromiseLike<TResult2>) | null,
  ) => Promise<TResult1 | TResult2>
}

vi.mock('../../../lib/supabase', () => ({
  supabase: {
    from: (_table: string) => {
      let quoteVal = ''
      let dateEqVal = ''
      let dateLteVal = ''
      let orderAsc = true
      let limitVal: number | null = null
      const builder: MockQueryBuilder = {
        select: () => builder,
        eq: (col: string, val: string) => {
          if (col === 'quote') quoteVal = val
          if (col === 'date') dateEqVal = val
          return builder
        },
        lte: (col: string, val: string) => {
          if (col === 'date') dateLteVal = val
          return builder
        },
        abortSignal: () => builder,
        order: (_col?: string, opts?: { ascending?: boolean }) => {
          if (opts && opts.ascending === false) orderAsc = false
          return builder
        },
        limit: (n?: number) => {
          if (typeof n === 'number') limitVal = n
          return builder
        },
        then: (resolve, reject) => {
          let matches = [...mockSupabaseRows]
          if (quoteVal) matches = matches.filter((r) => r.quote === quoteVal)
          if (dateEqVal) matches = matches.filter((r) => r.date === dateEqVal)
          if (dateLteVal) matches = matches.filter((r) => r.date <= dateLteVal)
          matches.sort((a, b) => (orderAsc ? a.date.localeCompare(b.date) : b.date.localeCompare(a.date)))
          if (limitVal !== null) matches = matches.slice(0, limitVal)
          return Promise.resolve({ data: matches }).then(resolve, reject)
        },
      }
      return builder
    },
  },
}))

describe('fxService', () => {
  beforeEach(async () => {
    vi.restoreAllMocks()
    mockSupabaseRows = []
    await db.transaction('rw', [db.fxRates, db.accounts, db.transactions, db.kv, db.outbox], async () => {
      await db.fxRates.clear()
      await db.accounts.clear()
      await db.transactions.clear()
      await db.kv.clear()
      await db.outbox.clear()
    })
  })

  it('returns 1.0 for same currency conversion', async () => {
    const rate = await fxService.getRate('INR', 'INR')
    expect(rate).toBe(1.0)

    const res = await fxService.convert(10000, 'INR', 'INR')
    expect(res.baseAmountMinor).toBe(10000)
    expect(res.rate).toBe('1')
  })

  it('converts correctly using cached USD rates', async () => {
    // 1 USD = 83.50 INR, 1 USD = 0.92 EUR
    await db.fxRates.bulkPut([
      { date: '2026-03-01', quote: 'INR', ratePerUsd: 83.5 },
      { date: '2026-03-01', quote: 'EUR', ratePerUsd: 0.92 },
    ])

    // Convert 10 USD (1000 cents) to INR (paise)
    const resUsdToInr = await fxService.convert(1000, 'USD', 'INR', '2026-03-01')
    expect(resUsdToInr.baseAmountMinor).toBe(83500) // 835.00 INR

    // Cross-rate EUR to INR: (83.5 / 0.92) ~ 90.760869...
    const resEurToInr = await fxService.convert(1000, 'EUR', 'INR', '2026-03-01')
    expect(resEurToInr.baseAmountMinor).toBeGreaterThan(90000)
  })

  it('fetches rate from Supabase fx_rates when not in local Dexie cache, and caches it', async () => {
    mockSupabaseRows = [{ date: '2026-03-01', quote: 'AED', rate_per_usd: 3.67 }]

    // AED not in Dexie
    const cachedBefore = await db.fxRates.where('quote').equals('AED').first()
    expect(cachedBefore).toBeUndefined()

    const rate = await fxService.getRate('USD', 'AED', '2026-03-01')
    expect(rate).toBe(3.67)

    // Now it should be cached in Dexie
    const cachedAfter = await db.fxRates.where('quote').equals('AED').first()
    expect(cachedAfter?.ratePerUsd).toBe(3.67)
  })

  it('returns null rate and unavailable conversion status when rates are completely missing offline (BUG-02)', async () => {
    // No rates cached for JPY or GBP, and Supabase returns empty
    const rate = await fxService.getRate('GBP', 'JPY')
    expect(rate).toBeNull()

    const res = await fxService.convert(1000, 'GBP', 'JPY')
    expect(res).toEqual({
      status: 'unavailable',
      rate: null,
      baseAmountMinor: null,
    })
  })

  it('respects per-transaction manual exchange rate overrides', async () => {
    await db.fxRates.put({
      date: '2026-03-01',
      quote: 'EUR',
      ratePerUsd: 0.92,
    })

    // Manual rate override of 1.15
    const res = await fxService.convert(1000, 'USD', 'EUR', '2026-03-01', '1.15')
    expect(res.status).toBe('ok')
    expect(res.rate).toBe('1.15')
    expect(res.baseAmountMinor).toBe(1150) // 10.00 USD * 1.15 = 11.50 EUR (1150 minor)
  })

  it('constrains historical FX cache fallback to date <= dateStr without future fallback (BUG-01)', async () => {
    await db.fxRates.bulkPut([
      { date: '2026-01-10', quote: 'INR', ratePerUsd: 82.0 },
      { date: '2026-02-15', quote: 'INR', ratePerUsd: 84.0 },
      { date: '2026-04-20', quote: 'INR', ratePerUsd: 90.0 },
    ])

    // Exact miss on 2026-03-01 must pick 2026-02-15 (84.0), not future 2026-04-20 (90.0)
    const marchRate = await fxService.getRate('USD', 'INR', '2026-03-01')
    expect(marchRate).toBe(84.0)

    // Date earlier than all cached rows must NOT fall back to future cached rates
    const earliestRate = await fxService.getRate('USD', 'INR', '2025-12-01')
    expect(earliestRate).toBeNull()
    const earliestConversion = await fxService.convert(1000, 'USD', 'INR', '2025-12-01')
    expect(earliestConversion.status).toBe('unavailable')
  })

  it('queries Supabase for latest rate on or before dateStr on weekend/holiday misses (BUG-04)', async () => {
    mockSupabaseRows = [
      { date: '2026-03-06', quote: 'INR', rate_per_usd: 85.5 }, // Friday
      { date: '2026-03-09', quote: 'INR', rate_per_usd: 87.0 }, // Next Monday (future relative to Sunday)
    ]

    // Querying Sunday 2026-03-08 should select Friday 2026-03-06 (85.5) via <= dateStr descending limit 1
    const weekendRate = await fxService.getRate('USD', 'INR', '2026-03-08')
    expect(weekendRate).toBe(85.5)

    // Cached under the queried date or Friday rate
    const res = await fxService.convert(1000, 'USD', 'INR', '2026-03-08')
    expect(res.status).toBe('ok')
    expect(res.baseAmountMinor).toBe(85500)
  })

  it('recomputes historical FX rates on base currency migration instead of reusing old fxRate (S-01)', async () => {
    await db.fxRates.bulkPut([
      { date: '2026-03-01', quote: 'INR', ratePerUsd: 84.0 },
      { date: '2026-03-01', quote: 'EUR', ratePerUsd: 0.84 },
    ])
    await db.accounts.put({
      id: 'acc-usd',
      userId: 'u-1',
      name: 'USD Bank',
      kind: 'bank',
      currency: 'USD',
      openingBalanceMinor: 0,
      openingDate: '2026-01-01',
      icon: null,
      color: null,
      sortOrder: 0,
      archivedAt: null,
      excludeFromNetWorth: false,
      creditLimitMinor: null,
      statementDay: null,
      dueDay: null,
      note: null,
      createdAt: '2026-01-01T00:00:00Z',
      updatedAt: '2026-01-01T00:00:00Z',
      deletedAt: null,
      serverSeq: null,
      version: 1,
    })
    await db.transactions.put({
      id: 'tx-usd-1',
      userId: 'u-1',
      type: 'expense',
      accountId: 'acc-usd',
      toAccountId: null,
      amountMinor: 1000, // 10.00 USD
      toAmountMinor: null,
      baseAmountMinor: 84000, // old base INR (840.00 INR)
      fxRate: '84',
      occurredOn: '2026-03-01',
      occurredTime: null,
      categoryId: null,
      payee: 'Cloud',
      note: null,
      paymentMethod: null,
      recurringRuleId: null,
      recurringOccurrenceDate: null,
      adjustmentSign: null,
      source: 'manual',
      createdAt: '2026-03-01T00:00:00Z',
      updatedAt: '2026-03-01T00:00:00Z',
      deletedAt: null,
      serverSeq: null,
      version: 1,
    })

    const count = await fxService.recomputeAllBaseAmounts('EUR')
    expect(count).toBe(1)

    const updated = await db.transactions.get('tx-usd-1')
    expect(updated?.fxRate).toBe('0.84')
    expect(updated?.baseAmountMinor).toBe(840) // 10.00 USD * 0.84 = 8.40 EUR
  })

  it('persists durable 50-row migration checkpoints and resumes without double-converting (BUG-03, BUG-05)', async () => {
    await db.fxRates.bulkPut([
      { date: '2026-03-01', quote: 'INR', ratePerUsd: 84.0 },
      { date: '2026-03-01', quote: 'EUR', ratePerUsd: 0.84 },
    ])
    await db.accounts.put({
      id: 'acc-usd-batch',
      userId: 'u-1',
      name: 'USD Batch Account',
      kind: 'bank',
      currency: 'USD',
      openingBalanceMinor: 0,
      openingDate: '2026-01-01',
      icon: null,
      color: null,
      sortOrder: 0,
      archivedAt: null,
      excludeFromNetWorth: false,
      creditLimitMinor: null,
      statementDay: null,
      dueDay: null,
      note: null,
      createdAt: '2026-01-01T00:00:00Z',
      updatedAt: '2026-01-01T00:00:00Z',
      deletedAt: null,
      serverSeq: null,
      version: 1,
    })

    const rows = Array.from({ length: 55 }, (_, idx) => ({
      id: `tx-batch-${String(idx + 1).padStart(3, '0')}`,
      userId: 'u-1',
      type: 'expense' as const,
      accountId: 'acc-usd-batch',
      toAccountId: null,
      amountMinor: 1000,
      toAmountMinor: null,
      baseAmountMinor: 84000,
      fxRate: '84',
      occurredOn: '2026-03-01',
      occurredTime: null,
      categoryId: null,
      payee: `Merchant ${idx + 1}`,
      note: null,
      paymentMethod: null,
      recurringRuleId: null,
      recurringOccurrenceDate: null,
      adjustmentSign: null,
      source: 'manual' as const,
      createdAt: '2026-03-01T00:00:00Z',
      updatedAt: '2026-03-01T00:00:00Z',
      deletedAt: null,
      serverSeq: null,
      version: 1,
    }))
    await db.transactions.bulkPut(rows)

    const origConvert = fxService.convert.bind(fxService)
    let callCount = 0
    const spy = vi.spyOn(fxService, 'convert').mockImplementation(async (...args) => {
      callCount += 1
      if (callCount === 51) {
        throw new Error('Simulated mid-migration crash')
      }
      return origConvert(...args)
    })

    await expect(
      fxService.recomputeAllBaseAmounts('EUR', undefined, { fromCurrency: 'INR' }),
    ).rejects.toThrow('Simulated mid-migration crash')

    const checkpointEntry = await db.kv.get(CURRENCY_MIGRATION_KV_KEY)
    const checkpoint = checkpointEntry?.value as {
      status: string
      processedCount: number
      totalCount: number
      processedIds: string[]
    }
    expect(checkpoint?.status).toBe('failed')
    expect(checkpoint?.processedCount).toBe(50)
    expect(checkpoint?.totalCount).toBe(55)
    expect(checkpoint?.processedIds).toHaveLength(50)

    // Resume after transient crash; only the remaining 5 rows should be converted.
    spy.mockRestore()
    const resumeSpy = vi.spyOn(fxService, 'convert')
    const resumedTotal = await fxService.recomputeAllBaseAmounts('EUR')
    expect(resumedTotal).toBe(55)
    expect(resumeSpy).toHaveBeenCalledTimes(5)

    // Checkpoint is cleared once complete, and first 50 rows were not double-incremented.
    expect(await db.kv.get(CURRENCY_MIGRATION_KV_KEY)).toBeUndefined()
    const firstRow = await db.transactions.get('tx-batch-001')
    const lastRow = await db.transactions.get('tx-batch-055')
    expect(firstRow?.baseAmountMinor).toBe(840)
    expect(firstRow?.version).toBe(2)
    expect(lastRow?.baseAmountMinor).toBe(840)
    expect(lastRow?.version).toBe(2)
  })
})
