import { useEffect, useMemo } from 'react'
import Dexie, { type Transaction as DexieTransaction } from 'dexie'
import { create } from 'zustand'
import type { Transaction } from '@sanchay/shared'
import { db, registerTransactionsClearListener } from './db'

export type TransactionStoreStatus = 'idle' | 'loading' | 'ready'

type PendingOp =
  | { type: 'upsert'; row: Transaction }
  | { type: 'delete'; id: string }

const HYDRATE_CHUNK_SIZE = 1000
const EMPTY_ARRAY: Transaction[] = []

export function compareTransactionsDesc(a: Transaction, b: Transaction): number {
  const dateCmp = b.occurredOn.localeCompare(a.occurredOn)
  if (dateCmp !== 0) return dateCmp
  return (
    (b.occurredTime ?? '').localeCompare(a.occurredTime ?? '') ||
    b.createdAt.localeCompare(a.createdAt)
  )
}

/**
 * Binary-searches a descending-`occurredOn` sorted array for all items within `[from, to]` inclusive.
 */
export function filterTransactionsInRange(
  sortedDesc: readonly Transaction[],
  from?: string,
  to?: string,
): Transaction[] {
  if (sortedDesc.length === 0) return EMPTY_ARRAY
  if (!from && !to) return sortedDesc as Transaction[]
  if (from && to && from > to) return EMPTY_ARRAY

  let startIdx = 0
  if (to) {
    let lo = 0
    let hi = sortedDesc.length
    while (lo < hi) {
      const mid = (lo + hi) >>> 1
      if (sortedDesc[mid]!.occurredOn > to) {
        lo = mid + 1
      } else {
        hi = mid
      }
    }
    startIdx = lo
  }

  let endIdx = sortedDesc.length
  if (from) {
    let lo = startIdx
    let hi = sortedDesc.length
    while (lo < hi) {
      const mid = (lo + hi) >>> 1
      if (sortedDesc[mid]!.occurredOn >= from) {
        lo = mid + 1
      } else {
        hi = mid
      }
    }
    endIdx = lo
  }

  if (startIdx >= endIdx) return EMPTY_ARRAY
  return sortedDesc.slice(startIdx, endIdx) as Transaction[]
}

function yieldToMainThread(): Promise<void> {
  if (typeof window === 'undefined') return Promise.resolve()
  const w = window as unknown as {
    requestIdleCallback?: (cb: () => void, opts?: { timeout: number }) => number
  }
  if (typeof w.requestIdleCallback === 'function') {
    return new Promise((resolve) => {
      w.requestIdleCallback!(() => resolve(), { timeout: 50 })
    })
  }
  return new Promise((resolve) => setTimeout(resolve, 0))
}

function cloneFrozenTx(row: Transaction): Transaction {
  const copy = { ...row }
  if (typeof Object.freeze === 'function') {
    return Object.freeze(copy) as Transaction
  }
  return copy
}

export interface TransactionStoreState {
  status: TransactionStoreStatus
  map: Map<string, Transaction>
  transactions: Transaction[]
  highWaterUpdatedAt: string | null
  reset: () => void
  hydrate: () => Promise<void>
  reload: () => Promise<void>
  reconcileFromDb: () => Promise<void>
}

let _epoch = 0
let _inFlightHydrate: Promise<void> | null = null
let _duringHydrateOps: PendingOp[] = []
let _microtaskOps: PendingOp[] = []
let _microtaskScheduled = false
let _crossTabTimer: ReturnType<typeof setTimeout> | null = null
let _lastLocalCommitAt = 0
let _hooksRegistered = false

const _txBatchMap = new WeakMap<object, PendingOp[]>()

function applyOpsToMap(
  map: Map<string, Transaction>,
  ops: PendingOp[],
  highWater: string | null,
): { changed: boolean; nextHighWater: string | null } {
  let changed = false
  let nextHighWater = highWater

  for (const op of ops) {
    if (op.type === 'delete') {
      if (map.delete(op.id)) {
        changed = true
      }
    } else {
      const row = op.row
      if (row.updatedAt && (!nextHighWater || row.updatedAt > nextHighWater)) {
        nextHighWater = row.updatedAt
      }
      if (row.deletedAt) {
        if (map.delete(row.id)) {
          changed = true
        }
      } else {
        map.set(row.id, cloneFrozenTx(row))
        changed = true
      }
    }
  }

  return { changed, nextHighWater }
}

function deriveSorted(map: Map<string, Transaction>): Transaction[] {
  if (map.size === 0) return EMPTY_ARRAY
  return Array.from(map.values()).sort(compareTransactionsDesc)
}

function commitOpsNow(ops: PendingOp[]): void {
  if (ops.length === 0) return
  _lastLocalCommitAt = Date.now()

  const state = useTransactionStore.getState()
  if (state.status === 'loading') {
    _duringHydrateOps.push(...ops)
    return
  }
  if (state.status !== 'ready') {
    // Store has not been hydrated yet; initial hydration will read full truth from Dexie.
    return
  }

  const nextMap = new Map(state.map)
  const { changed, nextHighWater } = applyOpsToMap(nextMap, ops, state.highWaterUpdatedAt)
  if (!changed && nextHighWater === state.highWaterUpdatedAt) return

  const nextTransactions = changed ? deriveSorted(nextMap) : state.transactions
  useTransactionStore.setState({
    map: nextMap,
    transactions: nextTransactions,
    highWaterUpdatedAt: nextHighWater,
  })
}

function enqueueMicrotaskOps(ops: PendingOp[]): void {
  _microtaskOps.push(...ops)
  if (!_microtaskScheduled) {
    _microtaskScheduled = true
    queueMicrotask(() => {
      _microtaskScheduled = false
      const batch = _microtaskOps
      _microtaskOps = []
      commitOpsNow(batch)
    })
  }
}

function recordTxOp(tx: DexieTransaction | null | undefined, op: PendingOp): void {
  if (!tx) {
    enqueueMicrotaskOps([op])
    return
  }
  let list = _txBatchMap.get(tx)
  if (!list) {
    list = []
    _txBatchMap.set(tx, list)
    tx.on('complete', () => {
      const committed = _txBatchMap.get(tx)
      _txBatchMap.delete(tx)
      if (committed && committed.length > 0) {
        commitOpsNow(committed)
      }
    })
    tx.on('abort', () => {
      _txBatchMap.delete(tx)
    })
  }
  list.push(op)
}

export const useTransactionStore = create<TransactionStoreState>((set, get) => ({
  status: 'idle',
  map: new Map<string, Transaction>(),
  transactions: EMPTY_ARRAY,
  highWaterUpdatedAt: null,

  reset: () => {
    _epoch += 1
    _inFlightHydrate = null
    _duringHydrateOps = []
    _microtaskOps = []
    _microtaskScheduled = false
    if (_crossTabTimer) {
      clearTimeout(_crossTabTimer)
      _crossTabTimer = null
    }
    set({
      status: 'idle',
      map: new Map<string, Transaction>(),
      transactions: EMPTY_ARRAY,
      highWaterUpdatedAt: null,
    })
  },

  hydrate: async () => {
    initTransactionStoreHooks()

    const current = get()
    if (current.status === 'ready') return
    if (_inFlightHydrate) return _inFlightHydrate

    const myEpoch = _epoch
    _duringHydrateOps = []
    set({ status: 'loading' })

    const runHydrate = async () => {
      try {
        const nextMap = new Map<string, Transaction>()
        let highWater: string | null = null
        let lastId: string | undefined = undefined

        for (;;) {
          if (_epoch !== myEpoch) return
          const chunk: Transaction[] =
            lastId === undefined
              ? await db.transactions.orderBy('id').limit(HYDRATE_CHUNK_SIZE).toArray()
              : await db.transactions
                  .where('id')
                  .above(lastId)
                  .limit(HYDRATE_CHUNK_SIZE)
                  .toArray()

          if (_epoch !== myEpoch) return

          for (const row of chunk) {
            if (row.updatedAt && (!highWater || row.updatedAt > highWater)) {
              highWater = row.updatedAt
            }
            if (!row.deletedAt) {
              nextMap.set(row.id, cloneFrozenTx(row))
            }
          }

          if (chunk.length < HYDRATE_CHUNK_SIZE) break
          lastId = chunk[chunk.length - 1]!.id
          await yieldToMainThread()
        }

        if (_epoch !== myEpoch) return

        // Re-apply any mutations that committed mid-hydration on top of our snapshot.
        const buffered = _duringHydrateOps
        _duringHydrateOps = []
        if (buffered.length > 0) {
          const applied = applyOpsToMap(nextMap, buffered, highWater)
          highWater = applied.nextHighWater
        }

        set({
          status: 'ready',
          map: nextMap,
          transactions: deriveSorted(nextMap),
          highWaterUpdatedAt: highWater,
        })
      } catch (err) {
        if (_epoch === myEpoch) {
          // Reset back to idle on transient error so a subsequent consumer retries cleanly.
          set({ status: 'idle' })
        }
        throw err
      }
    }

    const promise = runHydrate().finally(() => {
      if (_inFlightHydrate === promise) {
        _inFlightHydrate = null
      }
    })

    _inFlightHydrate = promise
    return promise
  },

  reload: async () => {
    get().reset()
    await get().hydrate()
  },

  reconcileFromDb: async () => {
    const state = get()
    if (state.status === 'idle') return
    if (state.status === 'loading') {
      await ensureTransactionStoreHydrated()
      return
    }

    const hw = state.highWaterUpdatedAt
    if (!hw) {
      const count = await db.transactions.count()
      if (count === 0) return
      // Re-hydrate in place without resetting status to 'idle', avoiding skeleton flashes & modal unmounts
      const rows = await db.transactions.toArray()
      const latestState = get()
      if (latestState.status !== 'ready') return
      const nextMap = new Map<string, Transaction>()
      const ops: PendingOp[] = rows.map((row) => ({ type: 'upsert', row }))
      const { nextHighWater } = applyOpsToMap(nextMap, ops, null)
      set({
        map: nextMap,
        transactions: deriveSorted(nextMap),
        highWaterUpdatedAt: nextHighWater,
      })
      return
    }

    const changedRows = await db.transactions.where('updatedAt').above(hw).toArray()
    if (changedRows.length === 0) return

    const latestState = get()
    if (latestState.status !== 'ready') return

    const nextMap = new Map(latestState.map)
    const ops: PendingOp[] = changedRows.map((row) => ({ type: 'upsert', row }))
    const { changed, nextHighWater } = applyOpsToMap(nextMap, ops, latestState.highWaterUpdatedAt)
    if (!changed && nextHighWater === latestState.highWaterUpdatedAt) return

    set({
      map: nextMap,
      transactions: changed ? deriveSorted(nextMap) : latestState.transactions,
      highWaterUpdatedAt: nextHighWater,
    })
  },
}))

/**
 * Registers Dexie mutation hooks and cross-tab listeners once for the lifetime of the app.
 * Must stay synchronous with zero async DB work inside hooks.
 */
export function initTransactionStoreHooks(): void {
  if (_hooksRegistered) return
  _hooksRegistered = true

  registerTransactionsClearListener(() => {
    useTransactionStore.getState().reset()
  })

  db.transactions.hook('creating', function (primKey, obj, transaction) {
    const row = { ...obj, id: String(primKey ?? obj.id) } as Transaction
    recordTxOp(transaction, { type: 'upsert', row })
  })

  db.transactions.hook('updating', function (modifications, primKey, obj, transaction) {
    const cloned = Dexie.deepClone(obj) as Transaction
    for (const [keyPath, value] of Object.entries(modifications)) {
      if (value === undefined) {
        if (!keyPath.includes('.')) {
          delete (cloned as unknown as Record<string, unknown>)[keyPath]
        } else {
          Dexie.setByKeyPath(cloned as unknown as Record<string, unknown>, keyPath, undefined)
        }
      } else {
        Dexie.setByKeyPath(
          cloned as unknown as Record<string, unknown>,
          keyPath,
          Dexie.deepClone(value),
        )
      }
    }
    cloned.id = String(primKey ?? cloned.id)
    recordTxOp(transaction, { type: 'upsert', row: cloned })
  })

  db.transactions.hook('deleting', function (primKey, _obj, transaction) {
    recordTxOp(transaction, { type: 'delete', id: String(primKey) })
  })

  Dexie.on('storagemutated', (changedParts) => {
    const touchesTransactions = Object.keys(changedParts).some(
      (k) => k.includes('/transactions/') || k === 'transactions' || k.endsWith('/transactions'),
    )
    if (!touchesTransactions) return

    // Skip immediately following a local commit since hooks already applied the change synchronously.
    if (Date.now() - _lastLocalCommitAt < 40) return

    if (_crossTabTimer) clearTimeout(_crossTabTimer)
    _crossTabTimer = setTimeout(() => {
      _crossTabTimer = null
      void useTransactionStore.getState().reconcileFromDb()
    }, 120)
  })
}

// Register hooks immediately on module import so any direct db.transactions mutations
// before first screen mount are captured consistently.
initTransactionStoreHooks()

export function ensureTransactionStoreHydrated(): Promise<void> {
  return useTransactionStore.getState().hydrate()
}

export async function getAllActiveTransactions(): Promise<Transaction[]> {
  await ensureTransactionStoreHydrated()
  return useTransactionStore.getState().transactions
}

const _accountIndexWeakCache = new WeakMap<readonly Transaction[], Map<string, Transaction[]>>()
const _categoryIndexWeakCache = new WeakMap<readonly Transaction[], Map<string, Transaction[]>>()

function getOrBuildAccountCache(transactions: readonly Transaction[]): Map<string, Transaction[]> {
  const cached = _accountIndexWeakCache.get(transactions)
  if (cached) return cached
  const cache = new Map<string, Transaction[]>()
  for (const tx of transactions) {
    let listA = cache.get(tx.accountId)
    if (!listA) {
      listA = []
      cache.set(tx.accountId, listA)
    }
    listA.push(tx)
    if (tx.toAccountId && tx.toAccountId !== tx.accountId) {
      let listTo = cache.get(tx.toAccountId)
      if (!listTo) {
        listTo = []
        cache.set(tx.toAccountId, listTo)
      }
      listTo.push(tx)
    }
  }
  _accountIndexWeakCache.set(transactions, cache)
  return cache
}

function getOrBuildCategoryCache(transactions: readonly Transaction[]): Map<string, Transaction[]> {
  const cached = _categoryIndexWeakCache.get(transactions)
  if (cached) return cached
  const cache = new Map<string, Transaction[]>()
  for (const tx of transactions) {
    if (!tx.categoryId) continue
    let list = cache.get(tx.categoryId)
    if (!list) {
      list = []
      cache.set(tx.categoryId, list)
    }
    list.push(tx)
  }
  _categoryIndexWeakCache.set(transactions, cache)
  return cache
}

export function useTransactionsReady(): boolean {
  const status = useTransactionStore((s) => s.status)
  useEffect(() => {
    if (status === 'idle') {
      void ensureTransactionStoreHydrated()
    }
  }, [status])
  return status === 'ready'
}

export function useAllTransactions(enabled = true): Transaction[] | undefined {
  const status = useTransactionStore((s) => s.status)
  const transactions = useTransactionStore((s) => s.transactions)

  useEffect(() => {
    if (enabled && status === 'idle') {
      void ensureTransactionStoreHydrated()
    }
  }, [enabled, status])

  if (!enabled) return EMPTY_ARRAY
  return status === 'ready' ? transactions : undefined
}

export function useTransactionsInRange(from?: string, to?: string): Transaction[] | undefined {
  const status = useTransactionStore((s) => s.status)
  const transactions = useTransactionStore((s) => s.transactions)

  useEffect(() => {
    if (status === 'idle') {
      void ensureTransactionStoreHydrated()
    }
  }, [status])

  return useMemo(() => {
    if (status !== 'ready') return undefined
    return filterTransactionsInRange(transactions, from, to)
  }, [status, transactions, from, to])
}

export function useTransactionsForAccount(
  accountId: string | undefined,
): Transaction[] | undefined {
  const status = useTransactionStore((s) => s.status)
  const transactions = useTransactionStore((s) => s.transactions)

  useEffect(() => {
    if (status === 'idle') {
      void ensureTransactionStoreHydrated()
    }
  }, [status])

  return useMemo(() => {
    if (status !== 'ready') return undefined
    if (!accountId) return EMPTY_ARRAY
    const cache = getOrBuildAccountCache(transactions)
    return cache.get(accountId) ?? EMPTY_ARRAY
  }, [status, transactions, accountId])
}

export function useTransactionsForCategory(
  categoryId: string | undefined,
): Transaction[] | undefined {
  const status = useTransactionStore((s) => s.status)
  const transactions = useTransactionStore((s) => s.transactions)

  useEffect(() => {
    if (status === 'idle') {
      void ensureTransactionStoreHydrated()
    }
  }, [status])

  return useMemo(() => {
    if (status !== 'ready') return undefined
    if (!categoryId) return EMPTY_ARRAY
    const cache = getOrBuildCategoryCache(transactions)
    return cache.get(categoryId) ?? EMPTY_ARRAY
  }, [status, transactions, categoryId])
}
