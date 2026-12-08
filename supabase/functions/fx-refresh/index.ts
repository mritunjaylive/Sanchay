/**
 * supabase/functions/fx-refresh/index.ts
 *
 * Daily Edge Function to fetch FX rates against USD and upsert into `fx_rates`.
 * Validates finite positive values and guards against extreme outlier jumps vs prior day.
 *
 * @see Sanchay_spec.md section 11.2, ADR 0002
 */

import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.45.4'

interface FxProvider {
  name: string
  fetchRates(base: string): Promise<{ date: string; rates: Record<string, number> }>
}

function constantTimeEqual(a: string, b: string): boolean {
  const maxLen = Math.max(a.length, b.length)
  let diff = a.length ^ b.length
  for (let i = 0; i < maxLen; i++) {
    const ca = i < a.length ? a.charCodeAt(i) : 0
    const cb = i < b.length ? b.charCodeAt(i) : 0
    diff |= ca ^ cb
  }
  return diff === 0
}

class OpenErProvider implements FxProvider {
  name = 'open.er-api.com'

  async fetchRates(base = 'USD'): Promise<{ date: string; rates: Record<string, number> }> {
    const res = await fetch(`https://open.er-api.com/v6/latest/${base}`)
    if (!res.ok) throw new Error(`OpenER API failed with status ${res.status}`)

    const data = await res.json()
    if (data.result !== 'success' || !data.rates) {
      throw new Error(`OpenER returned unsuccessful response: ${JSON.stringify(data)}`)
    }

    const date = data.time_last_update_utc
      ? new Date(data.time_last_update_utc).toISOString().substring(0, 10)
      : new Date().toISOString().substring(0, 10)

    return { date, rates: data.rates }
  }
}

class FrankfurterProvider implements FxProvider {
  name = 'frankfurter.app'

  async fetchRates(base = 'USD'): Promise<{ date: string; rates: Record<string, number> }> {
    const res = await fetch(`https://api.frankfurter.app/latest?from=${base}`)
    if (!res.ok) throw new Error(`Frankfurter API failed with status ${res.status}`)

    const data = await res.json()
    const rates: Record<string, number> = {
      ...(data.rates || {}),
      [base]: 1.0,
    }

    return { date: data.date || new Date().toISOString().substring(0, 10), rates }
  }
}

const providers: FxProvider[] = [new OpenErProvider(), new FrankfurterProvider()]

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') {
    return new Response('ok', {
      headers: {
        'Access-Control-Allow-Origin': '*',
        'Access-Control-Allow-Methods': 'POST, GET, OPTIONS',
        'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type, x-cron-secret',
      },
    })
  }

  const supabaseUrl = Deno.env.get('SUPABASE_URL')
  const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')

  if (!supabaseUrl || !serviceRoleKey) {
    return new Response(JSON.stringify({ error: 'Missing Supabase service credentials' }), {
      status: 500,
      headers: { 'Content-Type': 'application/json' },
    })
  }

  const bearer = req.headers.get('Authorization')?.replace(/^Bearer\s+/i, '') ?? ''
  const cronHeader = req.headers.get('x-cron-secret') ?? ''
  const cronSecret = Deno.env.get('CRON_SECRET') ?? ''
  const authorized =
    (bearer.length > 0 && constantTimeEqual(bearer, serviceRoleKey)) ||
    (cronSecret.length > 0 && cronHeader.length > 0 && constantTimeEqual(cronHeader, cronSecret))
  if (!authorized) {
    return new Response(JSON.stringify({ error: 'Unauthorized' }), {
      status: 401,
      headers: { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' },
    })
  }

  const supabase = createClient(supabaseUrl, serviceRoleKey)

  let fetchResult: { date: string; rates: Record<string, number> } | null = null
  let providerUsed = ''

  for (const provider of providers) {
    try {
      fetchResult = await provider.fetchRates('USD')
      providerUsed = provider.name
      break
    } catch (err) {
      console.warn(`Provider ${provider.name} failed:`, err)
    }
  }

  if (!fetchResult) {
    return new Response(JSON.stringify({ error: 'All FX providers failed' }), {
      status: 502,
      headers: { 'Content-Type': 'application/json' },
    })
  }

  const { date, rates } = fetchResult

  // Sanity-check USD anchor and compare incoming quotes against prior stored day to block poisoned feeds
  const usdRate = rates['USD']
  if (usdRate !== undefined && (!Number.isFinite(usdRate) || Math.abs(usdRate - 1) > 0.05)) {
    return new Response(JSON.stringify({ error: 'Invalid base USD anchor rate from FX provider' }), {
      status: 502,
      headers: { 'Content-Type': 'application/json' },
    })
  }

  const priorRates = new Map<string, number>()
  const { data: latestDateRow } = await supabase
    .from('fx_rates')
    .select('date')
    .lt('date', date)
    .order('date', { ascending: false })
    .limit(1)
    .maybeSingle()

  if (latestDateRow?.date) {
    const { data: prevRows } = await supabase
      .from('fx_rates')
      .select('quote, rate_per_usd')
      .eq('date', latestDateRow.date)
    for (const r of prevRows ?? []) {
      const val = Number(r.rate_per_usd)
      if (Number.isFinite(val) && val > 0) {
        priorRates.set(String(r.quote).toUpperCase(), val)
      }
    }
  }

  const rows: Array<{ date: string; quote: string; rate_per_usd: number }> = []
  const rejectedQuotes: string[] = []

  for (const [rawQuote, rawRate] of Object.entries(rates)) {
    const quote = rawQuote.trim().toUpperCase()
    const rate = Number(rawRate)
    if (!/^[A-Z]{3,5}$/.test(quote) || !Number.isFinite(rate) || rate <= 0 || rate > 1_000_000) {
      rejectedQuotes.push(quote)
      continue
    }
    const prev = priorRates.get(quote)
    if (prev && (rate > prev * 5 || rate < prev / 5)) {
      console.warn(`Rejected outlier FX jump for ${quote}: prev=${prev}, next=${rate}`)
      rejectedQuotes.push(quote)
      continue
    }
    rows.push({ date, quote, rate_per_usd: rate })
  }

  if (rows.length === 0) {
    return new Response(JSON.stringify({ error: 'All FX rates failed sanity validation', rejectedQuotes }), {
      status: 502,
      headers: { 'Content-Type': 'application/json' },
    })
  }

  const BATCH_SIZE = 100
  let upsertedCount = 0

  for (let i = 0; i < rows.length; i += BATCH_SIZE) {
    const batch = rows.slice(i, i + BATCH_SIZE)
    const { error } = await supabase.from('fx_rates').upsert(batch, {
      onConflict: 'date,quote',
    })

    if (error) {
      console.error('Error upserting fx_rates batch:', error)
      return new Response(JSON.stringify({ error: error.message }), {
        status: 500,
        headers: { 'Content-Type': 'application/json' },
      })
    }
    upsertedCount += batch.length
  }

  return new Response(
    JSON.stringify({
      success: true,
      provider: providerUsed,
      date,
      upserted: upsertedCount,
      rejectedQuotesCount: rejectedQuotes.length,
    }),
    {
      status: 200,
      headers: {
        'Content-Type': 'application/json',
        'Access-Control-Allow-Origin': '*',
      },
    },
  )
})
