/**
 * features/fx/hooks/useFxRatesMap.ts — Synchronous FX rate lookup from local Dexie cache.
 *
 * Implements synchronous lookup from local FX table for Net Worth & Home screens.
 * Explicitly returns `unavailable` / `null` (never silent 1:1) when a pair has no valid rate
 * so screens can warn the user instead of fabricating 1:1 balances.
 */

import { useMemo } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { db } from '../../../db/db'
import { convertFx } from '../../../lib/money'
import type { FxStatus } from '../services/fxService'

export interface SyncFxLookupResult {
  status: FxStatus
  rate: number | null
}

export interface SyncFxConversionResult {
  status: FxStatus
  rate: number | null
  baseAmountMinor: number | null
}

export function useFxRatesMap() {
  const allRates = useLiveQuery(() => db.fxRates.toArray(), [], [])

  return useMemo(() => {
    const rateMap = new Map<string, number>()
    rateMap.set('USD', 1.0)

    // Sort ascending by date so latest cached rates win
    const sorted = [...(allRates ?? [])]
      .filter((r) => typeof r.ratePerUsd === 'number' && Number.isFinite(r.ratePerUsd) && r.ratePerUsd > 0)
      .sort((a, b) => a.date.localeCompare(b.date))

    for (const r of sorted) {
      rateMap.set(r.quote.toUpperCase(), r.ratePerUsd)
    }

    const hasRates = sorted.length > 0

    const lookupRateSync = (fromCurrency: string, toCurrency: string): SyncFxLookupResult => {
      const from = fromCurrency.toUpperCase()
      const to = toCurrency.toUpperCase()
      if (from === to) return { status: 'same_currency', rate: 1.0 }

      const fromPerUsd = rateMap.get(from)
      const toPerUsd = rateMap.get(to)

      if (fromPerUsd && toPerUsd && fromPerUsd > 0 && toPerUsd > 0) {
        return { status: 'ok', rate: toPerUsd / fromPerUsd }
      }
      return { status: 'unavailable', rate: null }
    }

    const getRateSync = (fromCurrency: string, toCurrency: string): number | null => {
      return lookupRateSync(fromCurrency, toCurrency).rate
    }

    const convertSync = (
      minor: number,
      fromCurrency: string,
      toCurrency: string,
    ): SyncFxConversionResult => {
      const from = fromCurrency.toUpperCase()
      const to = toCurrency.toUpperCase()
      if (from === to) {
        return { status: 'same_currency', rate: 1.0, baseAmountMinor: minor }
      }

      const { status, rate } = lookupRateSync(from, to)
      if (status === 'unavailable' || rate === null) {
        return { status: 'unavailable', rate: null, baseAmountMinor: null }
      }

      try {
        const rateStr = rate.toFixed(12).replace(/(\.\d*?)0+$/, '$1').replace(/\.$/, '')
        return {
          status: 'ok',
          rate,
          baseAmountMinor: convertFx(minor, from, to, rateStr),
        }
      } catch {
        return { status: 'unavailable', rate: null, baseAmountMinor: null }
      }
    }

    const convertToSync = (
      minor: number,
      fromCurrency: string,
      toCurrency: string,
    ): number | null => {
      return convertSync(minor, fromCurrency, toCurrency).baseAmountMinor
    }

    const getMissingCurrencies = (currencies: string[], targetCurrency: string): string[] => {
      const target = targetCurrency.toUpperCase()
      const missing = new Set<string>()
      for (const curr of currencies) {
        const upper = curr.toUpperCase()
        if (upper !== target && lookupRateSync(upper, target).status === 'unavailable') {
          missing.add(upper)
        }
      }
      return Array.from(missing).sort()
    }

    return {
      lookupRateSync,
      getRateSync,
      convertSync,
      convertToSync,
      getMissingCurrencies,
      hasRates,
      rateCount: sorted.length,
    }
  }, [allRates])
}
