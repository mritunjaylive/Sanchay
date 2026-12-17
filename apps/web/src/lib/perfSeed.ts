import type { Account, Category, OutboxEntry, Profile, Transaction } from '@sanchay/shared'
import { db } from '../db/db'

export const PERF_SEED_ENABLED: boolean =
  Boolean(import.meta.env?.DEV) || import.meta.env?.VITE_ENABLE_PERF_SEED === '1'

export const PERF_USER_ID = '00000000-0000-0000-0000-000000000099'

export interface PerfSeedOptions {
  count?: number
  deletedCount?: number
  years?: number
  endDate?: string
  userId?: string
}

export interface PerfSeedResult {
  userId: string
  accounts: number
  categories: number
  transactions: number
  deletedTransactions: number
  withPayeeOrNote: number
  types: { expense: number; income: number; transfer: number }
  earliestDate: string
  latestDate: string
}

/** Deterministic PRNG (Mulberry32) so perf benchmarks are reproducible across runs. */
function createRng(seed = 20261216) {
  let state = seed >>> 0
  return () => {
    state |= 0
    state = (state + 0x6d2b79f5) | 0
    let t = Math.imul(state ^ (state >>> 15), 1 | state)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

function formatLocalYmd(date: Date): string {
  const y = date.getFullYear()
  const m = String(date.getMonth() + 1).padStart(2, '0')
  const d = String(date.getDate()).padStart(2, '0')
  return `${y}-${m}-${d}`
}

function addDaysYmd(ymd: string, deltaDays: number): string {
  const [y, m, d] = ymd.split('-').map(Number)
  const dt = new Date(y ?? 2026, (m ?? 1) - 1, (d ?? 1) + deltaDays)
  return formatLocalYmd(dt)
}

function makeUuid(index: number, prefix = '00000000-0000-4000-8000'): string {
  return `${prefix}-${String(index).padStart(12, '0')}`
}

const EXPENSE_CATEGORIES = [
  'Groceries',
  'Dining Out',
  'Rent & Housing',
  'Electricity & Water',
  'Internet & Mobile',
  'Fuel & Transit',
  'Cab & Auto',
  'Health & Pharmacy',
  'Shopping',
  'Subscriptions',
  'Entertainment',
  'Travel',
  'Insurance',
  'Education',
  'Personal Care',
  'Gifts & Donations',
  'Home Maintenance',
  'Coffee & Snacks',
  'Fitness & Sports',
]

const INCOME_CATEGORIES = [
  'Salary',
  'Freelance',
  'Dividends',
  'Interest',
  'Cashback & Refunds',
  'Rental Income',
]

const PAYEES = [
  'BigBasket',
  'Swiggy Instamart',
  'Zomato',
  'Amazon India',
  'Flipkart',
  'Reliance Fresh',
  'Shell Petrol',
  'Uber',
  'Airtel',
  'BESCOM',
  'Apollo Pharmacy',
  'Blue Tokai',
  'IRCTC',
  'HDFC Card Bill',
  'Zepto',
  'DMart',
]

const NOTES = [
  'Weekly household supplies',
  'Monthly utility bill',
  'Lunch with colleagues',
  'Weekend groceries',
  'Recurring autopay settlement',
  'Online order reimbursement',
  'Fuel refill',
  'Medical prescription refill',
]

export function buildPerfDataset(options: PerfSeedOptions = {}) {
  const count = options.count ?? 6500
  const deletedCount = Math.max(0, options.deletedCount ?? 0)
  const years = options.years ?? 3
  const endDate = options.endDate ?? formatLocalYmd(new Date())
  const userId = options.userId ?? PERF_USER_ID
  const totalDays = Math.max(1, Math.round(years * 365))
  const startDate = addDaysYmd(endDate, -(totalDays - 1))
  const rng = createRng(20261216 + count)
  const nowIso = new Date().toISOString()

  const profile: Profile = {
    id: userId,
    userId,
    displayName: 'Perf Benchmark',
    baseCurrency: 'INR',
    locale: 'en-IN',
    timeZone: 'Asia/Kolkata',
    weekStart: 1,
    monthStartDay: 1,
    theme: 'system',
    accent: 'emerald',
    defaultAccountId: makeUuid(1, '00000000-0000-4000-8001'),
    hideBalances: false,
    notificationPrefs: null,
    onboardedAt: nowIso,
    createdAt: startDate + 'T00:00:00.000Z',
    updatedAt: nowIso,
    deletedAt: null,
    serverSeq: 1,
    version: 1,
  }

  const accountDefs: Array<{ name: string; kind: Account['kind']; opening: number }> = [
    { name: 'Cash Wallet', kind: 'cash', opening: 1500000 },
    { name: 'HDFC Savings', kind: 'bank', opening: 25000000 },
    { name: 'ICICI Salary', kind: 'bank', opening: 18000000 },
    { name: 'SBI Reserve', kind: 'bank', opening: 12000000 },
    { name: 'HDFC Millennia', kind: 'credit_card', opening: 0 },
    { name: 'Axis Ace Card', kind: 'credit_card', opening: 0 },
    { name: 'Nifty Index Fund', kind: 'investment', opening: 45000000 },
    { name: 'UPI Lite', kind: 'other', opening: 200000 },
  ]

  const accounts: Account[] = accountDefs.map((def, i) => ({
    id: makeUuid(i + 1, '00000000-0000-4000-8001'),
    userId,
    name: def.name,
    kind: def.kind,
    currency: 'INR',
    openingBalanceMinor: def.opening,
    openingDate: startDate,
    creditLimitMinor: def.kind === 'credit_card' ? 20000000 : null,
    statementDay: def.kind === 'credit_card' ? 15 : null,
    dueDay: def.kind === 'credit_card' ? 5 : null,
    note: null,
    excludeFromNetWorth: false,
    icon: 'Landmark',
    color: '#10b981',
    sortOrder: i,
    archivedAt: null,
    createdAt: startDate + 'T00:00:00.000Z',
    updatedAt: nowIso,
    deletedAt: null,
    serverSeq: i + 1,
    version: 1,
  }))

  const categories: Category[] = [
    ...EXPENSE_CATEGORIES.map((name, i) => ({
      id: makeUuid(i + 1, '00000000-0000-4000-8002'),
      userId,
      name,
      kind: 'expense' as const,
      icon: 'Tag',
      color: '#f59e0b',
      parentId: null,
      systemKey: null,
      sortOrder: i,
      archivedAt: null,
      createdAt: startDate + 'T00:00:00.000Z',
      updatedAt: nowIso,
      deletedAt: null,
      serverSeq: i + 1,
      version: 1,
    })),
    ...INCOME_CATEGORIES.map((name, i) => ({
      id: makeUuid(EXPENSE_CATEGORIES.length + i + 1, '00000000-0000-4000-8002'),
      userId,
      name,
      kind: 'income' as const,
      icon: 'Coins',
      color: '#10b981',
      parentId: null,
      systemKey: null,
      sortOrder: EXPENSE_CATEGORIES.length + i,
      archivedAt: null,
      createdAt: startDate + 'T00:00:00.000Z',
      updatedAt: nowIso,
      deletedAt: null,
      serverSeq: EXPENSE_CATEGORIES.length + i + 1,
      version: 1,
    })),
  ]

  const expenseCatIds = categories.filter((c) => c.kind === 'expense').map((c) => c.id)
  const incomeCatIds = categories.filter((c) => c.kind === 'income').map((c) => c.id)
  const transactions: Transaction[] = new Array(count)
  const typesCount = { expense: 0, income: 0, transfer: 0 }
  let withPayeeOrNote = 0
  let earliestDate = endDate
  let latestDate = startDate

  for (let i = 0; i < count; i++) {
    const dayOffset = Math.floor((i / count) * totalDays)
    const occurredOn = addDaysYmd(startDate, Math.min(totalDays - 1, dayOffset))
    if (occurredOn < earliestDate) earliestDate = occurredOn
    if (occurredOn > latestDate) latestDate = occurredOn

    const roll = rng()
    const type: Transaction['type'] =
      roll < 0.78 ? 'expense' : roll < 0.92 ? 'income' : 'transfer'
    typesCount[type] += 1

    const accIdx = Math.floor(rng() * accounts.length)
    const accountId = accounts[accIdx]!.id
    let toAccountId: string | null = null
    if (type === 'transfer') {
      const targetIdx = (accIdx + 1 + Math.floor(rng() * (accounts.length - 1))) % accounts.length
      toAccountId = accounts[targetIdx]!.id
    }

    const categoryId =
      type === 'expense'
        ? expenseCatIds[Math.floor(rng() * expenseCatIds.length)]!
        : type === 'income'
          ? incomeCatIds[Math.floor(rng() * incomeCatIds.length)]!
          : null

    const amountMinor =
      type === 'income'
        ? (2500 + Math.floor(rng() * 75000)) * 100
        : type === 'transfer'
          ? (1000 + Math.floor(rng() * 25000)) * 100
          : (50 + Math.floor(rng() * 6500)) * 100

    const includeMetadata = rng() < 0.25
    const payee = includeMetadata ? PAYEES[Math.floor(rng() * PAYEES.length)]! : null
    const note = includeMetadata && rng() < 0.7 ? NOTES[Math.floor(rng() * NOTES.length)]! : null
    if (payee || note) withPayeeOrNote += 1

    const hh = String(8 + Math.floor(rng() * 14)).padStart(2, '0')
    const mm = String(Math.floor(rng() * 60)).padStart(2, '0')
    const ts = `${occurredOn}T${hh}:${mm}:00.000Z`

    transactions[i] = {
      id: makeUuid(i + 1, '00000000-0000-4000-8003'),
      userId,
      type,
      accountId,
      toAccountId,
      amountMinor,
      toAmountMinor: type === 'transfer' ? amountMinor : null,
      baseAmountMinor: amountMinor,
      fxRate: '1',
      occurredOn,
      occurredTime: `${hh}:${mm}`,
      categoryId,
      payee,
      note,
      paymentMethod: null,
      source: 'manual',
      recurringRuleId: null,
      recurringOccurrenceDate: null,
      personId: null,
      iouDirection: null,
      adjustmentSign: null,
      createdAt: ts,
      updatedAt: ts,
      deletedAt: null,
      serverSeq: i + 1,
      version: 1,
    }
  }

  // Generate soft-deleted tombstones (with batches sharing identical deletedAt timestamps)
  const deletedTransactions: Transaction[] = new Array(deletedCount)
  for (let i = 0; i < deletedCount; i++) {
    const dayBucket = Math.floor(i / 250) % 45
    const delDate = addDaysYmd(endDate, -dayBucket)
    const delIso = `${delDate}T14:30:00.000Z`
    const accId = accounts[i % accounts.length]!.id
    const catId = expenseCatIds[i % expenseCatIds.length]!
    const isSyncedTombstone = i % 3 !== 0

    deletedTransactions[i] = {
      id: makeUuid(i + 1, '00000000-0000-4000-9003'),
      userId,
      type: i % 6 === 0 ? 'income' : 'expense',
      accountId: accId,
      toAccountId: null,
      amountMinor: (100 + (i % 1500)) * 100,
      toAmountMinor: null,
      baseAmountMinor: (100 + (i % 1500)) * 100,
      fxRate: '1',
      occurredOn: delDate,
      occurredTime: '11:15',
      categoryId: catId,
      payee: PAYEES[i % PAYEES.length] ?? 'Merchant',
      note: `Deleted benchmark item #${i + 1}`,
      paymentMethod: null,
      source: 'manual',
      recurringRuleId: null,
      recurringOccurrenceDate: null,
      personId: null,
      iouDirection: null,
      adjustmentSign: null,
      createdAt: `${delDate}T10:00:00.000Z`,
      updatedAt: delIso,
      deletedAt: delIso,
      serverSeq: isSyncedTombstone ? 50000 + i : null,
      version: 2,
    }
  }

  const allTransactions =
    deletedTransactions.length > 0 ? [...transactions, ...deletedTransactions] : transactions

  return {
    profile,
    accounts,
    categories,
    transactions: allTransactions,
    summary: {
      userId,
      accounts: accounts.length,
      categories: categories.length,
      transactions: transactions.length,
      deletedTransactions: deletedTransactions.length,
      withPayeeOrNote,
      types: typesCount,
      earliestDate,
      latestDate,
    } satisfies PerfSeedResult,
  }
}

export async function seedPerfDataset(options: PerfSeedOptions = {}): Promise<PerfSeedResult> {
  if (!PERF_SEED_ENABLED) {
    throw new Error('Perf seed is disabled outside dev / VITE_ENABLE_PERF_SEED=1 builds.')
  }
  const { profile, accounts, categories, transactions, summary } = buildPerfDataset(options)

  if (typeof localStorage !== 'undefined') {
    const mockSession = {
      access_token: 'offline_token',
      token_type: 'bearer',
      expires_in: 999999999,
      refresh_token: 'offline_perf_refresh',
      user: {
        id: profile.userId,
        aud: 'authenticated',
        role: 'authenticated',
        email: 'perf@sanchay.local',
        email_confirmed_at: profile.createdAt,
        created_at: profile.createdAt,
        updated_at: profile.updatedAt,
        app_metadata: { provider: 'email' },
        user_metadata: { display_name: profile.displayName },
      },
    }
    localStorage.setItem('sanchay_offline_session', JSON.stringify(mockSession))
    localStorage.setItem(`sanchay_onboarded_${profile.userId}`, 'true')
  }

  await db.wipeAll()
  await db.transaction('rw', [db.profiles, db.accounts, db.categories, db.transactions], async () => {
    await db.profiles.put(profile)
    await db.accounts.bulkPut(accounts)
    await db.categories.bulkPut(categories)
    const CHUNK = 1000
    for (let i = 0; i < transactions.length; i += CHUNK) {
      await db.transactions.bulkPut(transactions.slice(i, i + CHUNK))
    }
  })

  return summary
}

/**
 * Seeds `outboxCount` synthetic pending outbox entries for `transactions` and runs
 * one 500-row `syncEngine.applyPulledRows` page so before/after timings can be
 * measured inside the browser under realistic IndexedDB contention.
 */
export async function benchmarkPullPageWithOutbox(
  pullCount = 500,
  outboxCount = 5000,
): Promise<{ pullCount: number; outboxCount: number; durationMs: number }> {
  if (!PERF_SEED_ENABLED) {
    throw new Error('Perf seed is disabled outside dev / VITE_ENABLE_PERF_SEED=1 builds.')
  }
  const { syncEngine } = await import('../features/sync/services/syncEngine')
  const nowIso = new Date().toISOString()

  const outboxRows: OutboxEntry[] = new Array(outboxCount)
  for (let i = 0; i < outboxCount; i++) {
    const rowId = makeUuid(i + 1, '00000000-0000-4000-8003')
    outboxRows[i] = {
      table: 'transactions',
      rowId,
      op: 'upsert',
      snapshot: { id: rowId },
      updatedAt: '2026-12-01T00:00:00.000Z',
      attempt: 0,
      attempts: 0,
      lastError: null,
      lastAttemptAt: null,
      status: 'pending',
    }
  }

  await db.outbox.clear()
  const CHUNK = 1000
  for (let i = 0; i < outboxRows.length; i += CHUNK) {
    await db.outbox.bulkAdd(outboxRows.slice(i, i + CHUNK))
  }

  const serverRows: Array<Record<string, unknown>> = new Array(pullCount)
  for (let i = 0; i < pullCount; i++) {
    const id = makeUuid(i + 1, '00000000-0000-4000-8003')
    serverRows[i] = {
      id,
      user_id: PERF_USER_ID,
      type: 'expense',
      account_id: makeUuid(1, '00000000-0000-4000-8001'),
      to_account_id: null,
      amount_minor: 15000,
      to_amount_minor: null,
      base_amount_minor: 15000,
      fx_rate: '1',
      occurred_on: '2026-11-15',
      occurred_time: '12:00',
      category_id: makeUuid(1, '00000000-0000-4000-8002'),
      payee: 'Bench Payee',
      note: 'Bench pull row',
      payment_method: null,
      source: 'manual',
      recurring_rule_id: null,
      recurring_occurrence_date: null,
      person_id: null,
      iou_direction: null,
      adjustment_sign: null,
      created_at: nowIso,
      updated_at: '2026-12-15T00:00:00.000Z',
      deleted_at: null,
      server_seq: 10000 + i,
      version: 2,
    }
  }

  const t0 = performance.now()
  await (
    syncEngine as unknown as {
      applyPulledRows: (t: 'transactions', r: Array<Record<string, unknown>>) => Promise<void>
    }
  ).applyPulledRows('transactions', serverRows)
  const durationMs = Math.round((performance.now() - t0) * 100) / 100
  await db.outbox.clear()
  return { pullCount, outboxCount, durationMs }
}

export function installPerfSeedGlobal(): void {
  if (!PERF_SEED_ENABLED || typeof window === 'undefined') return
  const w = window as unknown as {
    __SANCHAY_PERF__?: {
      seed6500: typeof seedPerfDataset
      clear: () => Promise<void>
      benchmarkPullPageWithOutbox: typeof benchmarkPullPageWithOutbox
    }
  }
  w.__SANCHAY_PERF__ = {
    seed6500: seedPerfDataset,
    clear: async () => {
      await db.wipeAll()
      if (typeof localStorage !== 'undefined') localStorage.clear()
    },
    benchmarkPullPageWithOutbox,
  }
}
