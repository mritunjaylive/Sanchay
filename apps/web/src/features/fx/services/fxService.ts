/**
 * features/fx/services/fxService.ts — Foreign exchange rate service and conversion engine.
 *
 * Rate sourcing (spec section 8.5, 11.2):
 *   1. Per-transaction manual override (highest priority)
 *   2. Local Dexie `fxRates` cache on or before `dateStr` (seeded by `fx-refresh`)
 *   3. Supabase `fx_rates` table on or before `dateStr` (no third-party browser calls)
 *   4. Explicit `unavailable` status when no valid rate exists (never silently 1:1)
 *
 * @see Sanchay_spec.md section 8.5, 8.6, 11.2
 */

import { db } from '../../../db/db'
import { getAllActiveTransactions } from '../../../db/transactionStore'
import { convertFx } from '../../../lib/money'
import { upsertWithOutbox } from '../../../db/outboxHelper'
import { budgetRepo } from '../../../db/repositories/budgetRepo'
import { profileRepo } from '../../../db/repositories/profileRepo'
import type { Transaction } from '@sanchay/shared'

export type FxStatus = 'same_currency' | 'ok' | 'unavailable'

export interface FxRateLookupResult {
  status: FxStatus
  rate: number | null
}

export interface ConversionResult {
  status: FxStatus
  rate: string | null
  baseAmountMinor: number | null
}

export const CURRENCY_MIGRATION_KV_KEY = 'currencyMigrationState'

export interface CurrencyMigrationState {
  status: 'in_progress' | 'failed'
  fromCurrency: string
  toCurrency: string
  convertBudgets: boolean
  budgetsConverted?: boolean
  startedAt: string
  updatedAt: string
  processedIds: string[]
  lastProcessedId: string | null
  processedCount: number
  totalCount: number
  missingRateCount: number
  lastError?: string | null
}

export interface RecomputeOptions {
  fromCurrency?: string
  convertBudgets?: boolean
  clearCheckpointOnComplete?: boolean
}

const MIGRATION_BATCH_SIZE = 50

function formatRateDecimal(rate: number): string {
  return rate.toFixed(12).replace(/(\.\d*?)0+$/, '$1').replace(/\.$/, '')
}

async function persistMigrationState(state: CurrencyMigrationState): Promise<void> {
  await db.kv.put({ key: CURRENCY_MIGRATION_KV_KEY, value: state })
}

export const fxService = {
  async getCurrencyMigrationState(): Promise<CurrencyMigrationState | null> {
    const entry = await db.kv.get(CURRENCY_MIGRATION_KV_KEY)
    const val = entry?.value as CurrencyMigrationState | undefined
    if (!val || (val.status !== 'in_progress' && val.status !== 'failed')) return null
    return val
  },

  /**
   * Look up exchange rate with explicit availability status.
   * Returns `{ status: 'unavailable', rate: null }` when no valid rate exists.
   */
  async lookupRate(
    fromCurrency: string,
    toCurrency: string,
    dateStr?: string,
  ): Promise<FxRateLookupResult> {
    const from = fromCurrency.toUpperCase()
    const to = toCurrency.toUpperCase()

    if (from === to) {
      return { status: 'same_currency', rate: 1.0 }
    }

    if (from === 'USD') {
      const rate = await this.getRatePerUsd(to, dateStr)
      return rate !== null && rate > 0
        ? { status: 'ok', rate }
        : { status: 'unavailable', rate: null }
    }

    if (to === 'USD') {
      const fromPerUsd = await this.getRatePerUsd(from, dateStr)
      return fromPerUsd !== null && fromPerUsd > 0
        ? { status: 'ok', rate: 1.0 / fromPerUsd }
        : { status: 'unavailable', rate: null }
    }

    const fromRate = await this.getRatePerUsd(from, dateStr)
    const toRate = await this.getRatePerUsd(to, dateStr)
    if (fromRate !== null && toRate !== null && fromRate > 0 && toRate > 0) {
      return { status: 'ok', rate: toRate / fromRate }
    }

    return { status: 'unavailable', rate: null }
  },

  /**
   * Retrieves exchange rate between two currencies for a specific date (or most recent).
   * Returns `null` when unavailable (never silently falls back to 1.0 across different currencies).
   */
  async getRate(fromCurrency: string, toCurrency: string, dateStr?: string): Promise<number | null> {
    const result = await this.lookupRate(fromCurrency, toCurrency, dateStr)
    return result.rate
  },

  /**
   * Retrieves rate per USD from local Dexie cache (date <= dateStr), then falls back to
   * the Supabase `fx_rates` table (date <= dateStr descending, limit 1).
   * Never returns future rates for a past date and never falls back to 1.0.
   */
  async getRatePerUsd(quote: string, dateStr?: string): Promise<number | null> {
    const upperQuote = quote.toUpperCase()
    if (upperQuote === 'USD') return 1.0

    // 1. Exact date match from local Dexie cache
    if (dateStr) {
      const exact = await db.fxRates.where('[date+quote]').equals([dateStr, upperQuote]).first()
      if (exact && typeof exact.ratePerUsd === 'number' && Number.isFinite(exact.ratePerUsd) && exact.ratePerUsd > 0) {
        return exact.ratePerUsd
      }
    }

    // 2. Cached historical fallback strictly on or before `dateStr` (never use a future rate)
    const allForQuote = (await db.fxRates.where('quote').equals(upperQuote).sortBy('date')).filter(
      (r) => typeof r.ratePerUsd === 'number' && Number.isFinite(r.ratePerUsd) && r.ratePerUsd > 0,
    )

    if (allForQuote.length > 0) {
      if (dateStr) {
        const onOrBefore = allForQuote.filter((r) => r.date <= dateStr)
        if (onOrBefore.length > 0) {
          return onOrBefore[onOrBefore.length - 1]!.ratePerUsd
        }
      } else {
        return allForQuote[allForQuote.length - 1]!.ratePerUsd
      }
    }

    // 3. Query server-side fx_rates table via Supabase (latest rate on or before dateStr)
    if (typeof navigator !== 'undefined' && !navigator.onLine) {
      return null
    }

    try {
      const { supabase } = await import('../../../lib/supabase')
      const abortController = new AbortController()
      const timeoutId = setTimeout(() => abortController.abort(), 2500)

      try {
        let query = supabase
          .from('fx_rates')
          .select('date, quote, rate_per_usd')
          .eq('quote', upperQuote)
          .abortSignal(abortController.signal)

        if (dateStr) {
          query = query.lte('date', dateStr)
        }
        query = query.order('date', { ascending: false }).limit(1)

        const { data } = await query
        if (data && data.length > 0 && data[0]?.rate_per_usd) {
          const rate = Number(data[0].rate_per_usd)
          if (Number.isFinite(rate) && rate > 0) {
            await db.fxRates.put({
              date: data[0].date,
              quote: data[0].quote,
              ratePerUsd: rate,
            })
            return rate
          }
        }
      } finally {
        clearTimeout(timeoutId)
      }
    } catch {
      // Offline or Supabase error — return null explicitly
    }

    return null
  },

  /**
   * Converts an amount in minor units from one currency to another using safe decimal arithmetic.
   * Returns explicit status `{ status, rate, baseAmountMinor }` and never silently converts 1:1.
   */
  async convert(
    amountMinor: number,
    fromCurrency: string,
    toCurrency: string,
    dateStr?: string,
    manualRateStr?: string,
  ): Promise<ConversionResult> {
    const from = fromCurrency.toUpperCase()
    const to = toCurrency.toUpperCase()

    if (from === to) {
      return { status: 'same_currency', rate: '1', baseAmountMinor: amountMinor }
    }

    if (manualRateStr !== undefined && manualRateStr.trim() !== '') {
      const trimmed = manualRateStr.trim()
      try {
        const baseAmountMinor = convertFx(amountMinor, from, to, trimmed)
        return { status: 'ok', rate: trimmed, baseAmountMinor }
      } catch {
        return { status: 'unavailable', rate: null, baseAmountMinor: null }
      }
    }

    const rate = await this.getRate(from, to, dateStr)
    if (rate === null || !Number.isFinite(rate) || rate <= 0) {
      return { status: 'unavailable', rate: null, baseAmountMinor: null }
    }

    const rateUsed = formatRateDecimal(rate)
    try {
      const baseAmountMinor = convertFx(amountMinor, from, to, rateUsed)
      return { status: 'ok', rate: rateUsed, baseAmountMinor }
    } catch {
      return { status: 'unavailable', rate: null, baseAmountMinor: null }
    }
  },

  /**
   * Crash-safe, resumable migration job when changing base currency.
   * Persists a durable checkpoint in `db.kv` (`currencyMigrationState`) before starting
   * and after every batch of 50 transactions.
   */
  async recomputeAllBaseAmounts(
    newBaseCurrency: string,
    onProgress?: (processed: number, total: number) => void,
    options?: RecomputeOptions,
  ): Promise<number> {
    const targetCurrency = newBaseCurrency.toUpperCase()
    const transactions = [...(await getAllActiveTransactions())].sort((a, b) =>
      a.id.localeCompare(b.id),
    )
    const total = transactions.length

    const existing = await this.getCurrencyMigrationState()
    const canResume = Boolean(existing && existing.toCurrency.toUpperCase() === targetCurrency)
    const processedSet = new Set<string>(canResume ? existing!.processedIds : [])
    const startedAt = canResume ? existing!.startedAt : new Date().toISOString()

    let state: CurrencyMigrationState = {
      status: 'in_progress',
      fromCurrency: (canResume ? existing!.fromCurrency : options?.fromCurrency ?? targetCurrency).toUpperCase(),
      toCurrency: targetCurrency,
      convertBudgets: canResume ? existing!.convertBudgets : (options?.convertBudgets ?? false),
      budgetsConverted: canResume ? Boolean(existing!.budgetsConverted) : false,
      startedAt,
      updatedAt: new Date().toISOString(),
      processedIds: Array.from(processedSet),
      lastProcessedId: canResume ? existing!.lastProcessedId : null,
      processedCount: processedSet.size,
      totalCount: total,
      missingRateCount: 0,
      lastError: null,
    }

    // Write durable checkpoint before touching any transaction row.
    await persistMigrationState(state)

    if (total === 0) {
      if (options?.clearCheckpointOnComplete !== false) {
        await db.kv.delete(CURRENCY_MIGRATION_KV_KEY)
      }
      return 0
    }

    const remaining = transactions.filter((tx) => !processedSet.has(tx.id))
    const accounts = await db.accounts.toArray()
    const accountCurrencyMap = new Map(accounts.map((a) => [a.id, a.currency]))
    const missingIds = new Set<string>()

    onProgress?.(processedSet.size, total)

    try {
      for (let i = 0; i < remaining.length; i += MIGRATION_BATCH_SIZE) {
        const batch = remaining.slice(i, i + MIGRATION_BATCH_SIZE)

        for (const tx of batch) {
          const txCurrency = accountCurrencyMap.get(tx.accountId) ?? targetCurrency
          const res = await this.convert(tx.amountMinor, txCurrency, targetCurrency, tx.occurredOn)

          if (res.status === 'unavailable' || res.baseAmountMinor === null || res.rate === null) {
            missingIds.add(tx.id)
            continue
          }

          const now = new Date().toISOString()
          const updated: Transaction = {
            ...tx,
            baseAmountMinor: res.baseAmountMinor,
            fxRate: res.rate,
            updatedAt: now,
            version: (tx.version ?? 1) + 1,
          }

          await upsertWithOutbox(db.transactions, 'transactions', updated)
          processedSet.add(tx.id)
          state.lastProcessedId = tx.id
        }

        state = {
          ...state,
          status: 'in_progress',
          updatedAt: new Date().toISOString(),
          processedIds: Array.from(processedSet),
          processedCount: processedSet.size,
          totalCount: total,
          missingRateCount: missingIds.size,
        }
        await persistMigrationState(state)
        onProgress?.(processedSet.size, total)
      }

      if (missingIds.size > 0) {
        const msg = `${missingIds.size} transaction(s) are missing historical FX rates for ${targetCurrency}.`
        state = {
          ...state,
          status: 'failed',
          updatedAt: new Date().toISOString(),
          missingRateCount: missingIds.size,
          lastError: msg,
        }
        await persistMigrationState(state)
        throw new Error(msg)
      }

      if (options?.clearCheckpointOnComplete !== false) {
        await db.kv.delete(CURRENCY_MIGRATION_KV_KEY)
      }

      return processedSet.size
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Currency migration failed'
      state = {
        ...state,
        status: 'failed',
        updatedAt: new Date().toISOString(),
        processedIds: Array.from(processedSet),
        processedCount: processedSet.size,
        missingRateCount: missingIds.size,
        lastError: msg,
      }
      await persistMigrationState(state)
      throw err
    }
  },

  /**
   * Converts existing budget amounts when the base currency changes.
   * Budgets are stored in base currency.
   */
  async convertAllBudgets(oldBaseCurrency: string, newBaseCurrency: string): Promise<void> {
    if (oldBaseCurrency.toUpperCase() === newBaseCurrency.toUpperCase()) return

    const rate = await this.getRate(oldBaseCurrency, newBaseCurrency)
    if (rate === null || !Number.isFinite(rate) || rate <= 0) {
      throw new Error(
        `Exchange rate unavailable to convert budgets from ${oldBaseCurrency} to ${newBaseCurrency}`,
      )
    }

    const rateStr = formatRateDecimal(rate)
    const budgets = await budgetRepo.getAll()

    for (const b of budgets) {
      const conv = await this.convert(b.amountMinor, oldBaseCurrency, newBaseCurrency, undefined, rateStr)
      if (conv.status === 'unavailable' || conv.baseAmountMinor === null) {
        throw new Error(
          `Failed to convert budget from ${oldBaseCurrency} to ${newBaseCurrency}: missing FX rate`,
        )
      }
      await budgetRepo.update(b.id, {
        amountMinor: conv.baseAmountMinor,
      })
    }
  },

  /**
   * Orchestrates an atomic/resumable base currency migration across transactions, budgets,
   * local store, and user profile. Only clears `currencyMigrationState` once all steps finish.
   */
  async migrateBaseCurrency(params: {
    fromCurrency: string
    toCurrency: string
    convertBudgets: boolean
    userId?: string | undefined
    applyBaseCurrency: (currency: string) => void
    onProgress?: (processed: number, total: number) => void
  }): Promise<void> {
    const fromCurrency = params.fromCurrency.toUpperCase()
    const toCurrency = params.toCurrency.toUpperCase()

    await this.recomputeAllBaseAmounts(toCurrency, params.onProgress, {
      fromCurrency,
      convertBudgets: params.convertBudgets,
      clearCheckpointOnComplete: false,
    })

    const checkpoint = await this.getCurrencyMigrationState()

    try {
      if (params.convertBudgets && !checkpoint?.budgetsConverted) {
        await this.convertAllBudgets(fromCurrency, toCurrency)
        if (checkpoint) {
          await persistMigrationState({
            ...checkpoint,
            budgetsConverted: true,
            updatedAt: new Date().toISOString(),
          })
        }
      }

      params.applyBaseCurrency(toCurrency)
      if (params.userId) {
        await profileRepo.update(params.userId, { baseCurrency: toCurrency })
      }

      await db.kv.delete(CURRENCY_MIGRATION_KV_KEY)
    } catch (err) {
      const current = await this.getCurrencyMigrationState()
      if (current) {
        await persistMigrationState({
          ...current,
          status: 'failed',
          updatedAt: new Date().toISOString(),
          lastError: err instanceof Error ? err.message : 'Failed to finalize currency migration',
        })
      }
      throw err
    }
  },
}
