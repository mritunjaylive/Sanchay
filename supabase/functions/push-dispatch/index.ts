import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.45.4'

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type, x-cron-secret',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
}

interface Reminder {
  userId: string
  kind: 'bill_reminder' | 'loan_reminder' | 'daily_reminder'
  title: string
  body: string
  url: string
  dedupeKey: string
}

const DAY_MS = 86_400_000
const pad = (n: number) => String(n).padStart(2, '0')
const fmt = (y: number, m: number, d: number) => `${y}-${pad(m)}-${pad(d)}`
const dim = (y: number, m: number) => new Date(Date.UTC(y, m, 0)).getUTCDate()
const addDays = (date: string, n: number) =>
  new Date(Date.parse(`${date}T00:00:00Z`) + n * DAY_MS).toISOString().slice(0, 10)
const parts = (date: string) => date.split('-').map(Number) as [number, number, number]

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

function localDateForTimeZone(now: Date, timeZone: string): { dateStr: string; hhmm: string } {
  try {
    const partsFormatter = new Intl.DateTimeFormat('en-CA', {
      timeZone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    })
    const formatted = partsFormatter.formatToParts(now)
    const get = (type: string) => formatted.find((p) => p.type === type)?.value ?? '00'
    return {
      dateStr: `${get('year')}-${get('month')}-${get('day')}`,
      hhmm: `${get('hour')}:${get('minute')}`,
    }
  } catch {
    // Default IST (+05:30) fallback if invalid IANA zone string
    const ist = new Date(now.getTime() + 330 * 60_000)
    return {
      dateStr: ist.toISOString().slice(0, 10),
      hhmm: `${pad(ist.getUTCHours())}:${pad(ist.getUTCMinutes())}`,
    }
  }
}

interface RuleRow {
  id: string
  user_id: string
  title: string
  freq: 'daily' | 'weekly' | 'monthly' | 'yearly'
  interval: number
  by_weekday: number[] | null
  by_month_day: number | null
  start_date: string
  end_date: string | null
  max_count: number | null
  amount_minor: number
  remind_days_before: number
}

function nextOccurrence(rule: RuleRow, current: string): string {
  const [y, m, d] = parts(current)
  switch (rule.freq) {
    case 'daily':
      return addDays(current, rule.interval)
    case 'weekly': {
      if (rule.by_weekday && rule.by_weekday.length > 0) {
        const wd = new Date(Date.UTC(y, m - 1, d)).getUTCDay()
        const sorted = [...rule.by_weekday].sort((a, b) => a - b)
        const later = sorted.find((x) => x > wd)
        if (later !== undefined) return addDays(current, later - wd)
        return addDays(current, 7 - wd + sorted[0]! + (rule.interval - 1) * 7)
      }
      return addDays(current, rule.interval * 7)
    }
    case 'monthly': {
      let nm = m + rule.interval
      let ny = y
      while (nm > 12) {
        nm -= 12
        ny++
      }
      const anchor = rule.by_month_day ?? parts(rule.start_date)[2]
      const last = dim(ny, nm)
      return fmt(ny, nm, anchor === -1 ? last : Math.min(anchor, last))
    }
    case 'yearly': {
      const [, sm, sd] = parts(rule.start_date)
      const ny = y + rule.interval
      return fmt(ny, sm, Math.min(sd, dim(ny, sm)))
    }
  }
}

function nextDueOnOrAfter(rule: RuleRow, from: string): string | null {
  let current = rule.start_date
  let count = 0
  for (let guard = 0; guard < 5000; guard++) {
    if (rule.max_count !== null && count >= rule.max_count) return null
    if (rule.end_date && current > rule.end_date) return null
    if (current >= from) return current
    const next = nextOccurrence(rule, current)
    if (next === current) return null
    current = next
    count++
  }
  return null
}

function isAuthorized(req: Request, serviceKey: string): boolean {
  const bearer = req.headers.get('Authorization')?.replace(/^Bearer\s+/i, '') ?? ''
  if (bearer.length > 0 && constantTimeEqual(bearer, serviceKey)) return true
  const cronSecret = Deno.env.get('CRON_SECRET') ?? ''
  const cronHeader = req.headers.get('x-cron-secret') ?? ''
  return cronSecret.length > 0 && cronHeader.length > 0 && constantTimeEqual(cronHeader, cronSecret)
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders })
  }

  const supabaseUrl = Deno.env.get('SUPABASE_URL')
  const supabaseServiceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')

  if (!supabaseUrl || !supabaseServiceKey) {
    return new Response(JSON.stringify({ error: 'Missing Supabase environment variables' }), {
      status: 500,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    })
  }

  if (!isAuthorized(req, supabaseServiceKey)) {
    return new Response(JSON.stringify({ error: 'Unauthorized' }), {
      status: 401,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    })
  }

  const supabase = createClient(supabaseUrl, supabaseServiceKey)

  try {
    const now = new Date()
    const reminders: Reminder[] = []

    // Fetch user timezones & preferences in one batch from public.profiles (eliminates N+1 getUserById calls)
    const { data: profileRows } = await supabase
      .from('profiles')
      .select('user_id, time_zone, notification_prefs')
      .is('deleted_at', null)

    const userLocalClock = new Map<string, { dateStr: string; hhmm: string }>()
    const userDailyPrefs = new Map<
      string,
      { enabled: boolean; time: string; tzOffsetMin?: number }
    >()

    for (const p of profileRows ?? []) {
      const uid = p.user_id as string
      const tz = (p.time_zone as string | null) || 'Asia/Kolkata'
      userLocalClock.set(uid, localDateForTimeZone(now, tz))
      const prefs = (p.notification_prefs ?? {}) as Record<string, unknown>
      userDailyPrefs.set(uid, {
        enabled: prefs.daily_reminder_enabled === true,
        time: typeof prefs.daily_reminder_time === 'string' ? prefs.daily_reminder_time : '21:00',
        tzOffsetMin:
          typeof prefs.daily_reminder_tz_offset_min === 'number'
            ? prefs.daily_reminder_tz_offset_min
            : undefined,
      })
    }

    const fallbackIst = localDateForTimeZone(now, 'Asia/Kolkata')
    const getUserToday = (uid: string) => userLocalClock.get(uid)?.dateStr ?? fallbackIst.dateStr

    // 1. Upcoming recurring bills (evaluated against each user's local calendar date)
    const { data: rules, error: rulesError } = await supabase
      .from('recurring_rules')
      .select(
        'id, user_id, title, freq, interval, by_weekday, by_month_day, start_date, end_date, max_count, amount_minor, remind_days_before',
      )
      .is('deleted_at', null)
      .is('paused_at', null)

    if (rulesError) throw new Error(`recurring_rules query failed: ${rulesError.message}`)

    for (const rule of (rules ?? []) as RuleRow[]) {
      const userToday = getUserToday(rule.user_id)
      const due = nextDueOnOrAfter(rule, userToday)
      if (!due) continue
      const remindFrom = addDays(due, -(rule.remind_days_before ?? 1))
      if (userToday >= remindFrom) {
        reminders.push({
          userId: rule.user_id,
          kind: 'bill_reminder',
          title: `Bill reminder: ${rule.title}`.slice(0, 120),
          body: `Due on ${due}. Don't forget to pay or record it.`,
          url: '/bills',
          dedupeKey: `bill-${rule.id}-${due}`,
        })
      }
    }

    // 2. Loan EMIs due within the next 3 user-local days
    const { data: loans, error: loanError } = await supabase
      .from('loan_terms')
      .select('id, user_id, account_id, payment_day, start_date, direction')
      .is('deleted_at', null)
      .eq('direction', 'borrowed')

    if (loanError) throw new Error(`loan_terms query failed: ${loanError.message}`)

    const accountIds = [...new Set((loans ?? []).map((l) => l.account_id as string))]
    const accountNames = new Map<string, string>()
    if (accountIds.length > 0) {
      const { data: accts } = await supabase.from('accounts').select('id, name').in('id', accountIds)
      for (const a of accts ?? []) accountNames.set(a.id as string, a.name as string)
    }

    for (const loan of loans ?? []) {
      const uid = loan.user_id as string
      const userToday = getUserToday(uid)
      const [ty, tm] = parts(userToday)
      const payDay = (loan.payment_day as number | null) ?? parts(loan.start_date as string)[2]
      const candidates = [
        fmt(ty, tm, Math.min(payDay, dim(ty, tm))),
        tm === 12
          ? fmt(ty + 1, 1, Math.min(payDay, dim(ty + 1, 1)))
          : fmt(ty, tm + 1, Math.min(payDay, dim(ty, tm + 1))),
      ]
      const due = candidates.find((c) => c >= userToday && c <= addDays(userToday, 3))
      if (!due) continue
      const name = accountNames.get(loan.account_id as string) ?? 'Loan'
      reminders.push({
        userId: uid,
        kind: 'loan_reminder',
        title: `Loan EMI reminder: ${name}`.slice(0, 120),
        body: `Your loan payment is due on ${due}.`,
        url: '/loans',
        dedupeKey: `loan-${loan.id}-${due}`,
      })
    }

    // 3. Daily logging reminders using batched profile prefs + batched today tx check
    const { data: pushSubs } = await supabase.from('push_subscriptions').select('user_id')
    const subscribedUserIds = [...new Set((pushSubs ?? []).map((s) => s.user_id as string))]
    const dailyEligibleUsers: Array<{ userId: string; localToday: string }> = []

    for (const subUserId of subscribedUserIds) {
      let pref = userDailyPrefs.get(subUserId)
      if (!pref) {
        const { data: userRes } = await supabase.auth.admin.getUserById(subUserId)
        const meta = (userRes?.user?.user_metadata ?? {}) as Record<string, unknown>
        pref = {
          enabled: meta.daily_reminder_enabled === true,
          time:
            typeof meta.daily_reminder_time === 'string' ? meta.daily_reminder_time : '21:00',
          tzOffsetMin:
            typeof meta.daily_reminder_tz_offset_min === 'number'
              ? meta.daily_reminder_tz_offset_min
              : undefined,
        }
      }
      if (!pref.enabled) continue

      let clock = userLocalClock.get(subUserId)
      if (!clock && pref.tzOffsetMin !== undefined) {
        const dt = new Date(now.getTime() + pref.tzOffsetMin * 60_000)
        clock = {
          dateStr: dt.toISOString().slice(0, 10),
          hhmm: `${pad(dt.getUTCHours())}:${pad(dt.getUTCMinutes())}`,
        }
      }
      const effectiveClock = clock ?? fallbackIst
      if (effectiveClock.hhmm < pref.time) continue
      dailyEligibleUsers.push({ userId: subUserId, localToday: effectiveClock.dateStr })
    }

    if (dailyEligibleUsers.length > 0) {
      const candidateDates = [...new Set(dailyEligibleUsers.map((u) => u.localToday))]
      const candidateUserIds = dailyEligibleUsers.map((u) => u.userId)
      const { data: txsToday } = await supabase
        .from('transactions')
        .select('user_id, occurred_on')
        .in('user_id', candidateUserIds)
        .in('occurred_on', candidateDates)
        .is('deleted_at', null)

      const loggedSet = new Set<string>(
        (txsToday ?? []).map((t) => `${t.user_id as string}:${t.occurred_on as string}`),
      )

      for (const u of dailyEligibleUsers) {
        if (!loggedSet.has(`${u.userId}:${u.localToday}`)) {
          reminders.push({
            userId: u.userId,
            kind: 'daily_reminder',
            title: "Log today's expenses",
            body: "You haven't recorded any expenses today. Tap to add one.",
            url: '/transactions/new?type=expense',
            dedupeKey: `daily-${u.userId}-${u.localToday}`,
          })
        }
      }
    }

    // 4. Batched dedupe check & bulk insert into public.notifications
    let createdCount = 0
    if (reminders.length > 0) {
      const dedupeKeys = [...new Set(reminders.map((r) => r.dedupeKey))]
      const { data: existingRows, error: existingErr } = await supabase
        .from('notifications')
        .select('user_id, dedupe_key')
        .in('dedupe_key', dedupeKeys)

      if (existingErr) {
        throw new Error(`notifications lookup failed: ${existingErr.message}`)
      }

      const existingSet = new Set(
        (existingRows ?? []).map((e) => `${e.user_id as string}:${e.dedupe_key as string}`),
      )
      const nowIso = new Date().toISOString()
      const toInsert = reminders
        .filter((item) => !existingSet.has(`${item.userId}:${item.dedupeKey}`))
        .map((item) => ({
          id: crypto.randomUUID(),
          user_id: item.userId,
          kind: item.kind,
          title: item.title,
          body: item.body,
          payload: { url: item.url },
          dedupe_key: item.dedupeKey,
          created_at: nowIso,
          updated_at: nowIso,
        }))

      if (toInsert.length > 0) {
        const { error: insertError } = await supabase.from('notifications').insert(toInsert)
        if (insertError) {
          console.warn('notification bulk insert failed:', insertError.message)
        } else {
          createdCount = toInsert.length
        }
      }
    }

    // Note: this function persists in-app notification rows; OS-level Web Push delivery requires a separate VAPID push sender.
    return new Response(
      JSON.stringify({
        success: true,
        deliveryMode: 'in_app_notifications',
        dispatchedCandidates: reminders.length,
        createdNotifications: createdCount,
      }),
      { headers: { ...corsHeaders, 'Content-Type': 'application/json' } },
    )
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : String(err)
    return new Response(JSON.stringify({ error: message }), {
      status: 500,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    })
  }
})
