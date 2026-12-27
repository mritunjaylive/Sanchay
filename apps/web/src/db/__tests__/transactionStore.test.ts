import { describe, it, expect, beforeEach } from 'vitest'
import { renderHook, waitFor } from '@testing-library/react'
import Dexie, { type Table } from 'dexie'
import 'fake-indexeddb/auto'
import { db } from '../db'
import {
  useTransactionStore,
  useAllTransactions,
  useTransactionsInRange,
  useTransactionsForAccount,
  useTransactionsForCategory,
  ensureTransactionStoreHydrated,
  filterTransactionsInRange,
} from '../transactionStore'
import type { Transaction } from '@sanchay/shared'

function makeTx(
  id: string,
  overrides: Partial<Transaction> = {},
): Transaction {
  const ts = overrides.updatedAt ?? '2026-06-15T10:00:00.000Z'
  return {
    id,
    userId: 'user-1',
    type: 'expense',
    accountId: 'acc-1',
    toAccountId: null,
    amountMinor: 1000,
    toAmountMinor: null,
    baseAmountMinor: 1000,
    fxRate: '1',
    occurredOn: '2026-06-15',
    occurredTime: '10:00',
    categoryId: 'cat-1',
    payee: 'Store',
    note: null,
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
    serverSeq: null,
    version: 1,
    ...overrides,
  }
}

describe('transactionStore', () => {
  beforeEach(async () => {
    useTransactionStore.getState().reset()
    await db.transactions.clear()
  }, 30000)

  it('hydrates non-deleted rows in descending chronological order across chunks', async () => {
    const rows: Transaction[] = []
    for (let i = 1; i <= 1050; i++) {
      const day = String(((i - 1) % 28) + 1).padStart(2, '0')
      const month = i <= 500 ? '05' : '06'
      rows.push(
        makeTx(`tx-${String(i).padStart(4, '0')}`, {
          occurredOn: `2026-${month}-${day}`,
          deletedAt: i % 10 === 0 ? '2026-06-20T00:00:00.000Z' : null,
        }),
      )
    }
    await db.transactions.bulkPut(rows)

    await ensureTransactionStoreHydrated()
    const state = useTransactionStore.getState()
    expect(state.status).toBe('ready')
    // 1050 - 105 deleted rows = 945 active rows
    expect(state.transactions).toHaveLength(945)
    expect(state.transactions[0]!.occurredOn).toBe('2026-06-28')
    expect(state.transactions[state.transactions.length - 1]!.occurredOn).toBe('2026-05-01')
  }, 30000)

  it('reflects create, update, soft-delete, undelete, and hard-delete incrementally with no stale objects', async () => {
    await db.transactions.put(makeTx('tx-1', { payee: 'Initial', amountMinor: 500 }))
    await ensureTransactionStoreHydrated()
    expect(useTransactionStore.getState().transactions).toHaveLength(1)

    // Create
    await db.transactions.put(makeTx('tx-2', { payee: 'Created', occurredOn: '2026-06-16' }))
    expect(useTransactionStore.getState().transactions.map((t) => t.id)).toEqual(['tx-2', 'tx-1'])

    // Update via modify / update — ensure store does not hold stale object
    await db.transactions.update('tx-1', {
      payee: 'Updated Store',
      amountMinor: 2500,
      updatedAt: '2026-06-17T10:00:00.000Z',
    })
    const updated = useTransactionStore.getState().map.get('tx-1')
    expect(updated?.payee).toBe('Updated Store')
    expect(updated?.amountMinor).toBe(2500)

    // Soft-delete removes from active store
    await db.transactions.update('tx-1', {
      deletedAt: '2026-06-18T00:00:00.000Z',
      updatedAt: '2026-06-18T00:00:00.000Z',
    })
    expect(useTransactionStore.getState().transactions.map((t) => t.id)).toEqual(['tx-2'])

    // Undelete restores back into active store
    await db.transactions.update('tx-1', {
      deletedAt: null,
      updatedAt: '2026-06-19T00:00:00.000Z',
    })
    expect(useTransactionStore.getState().transactions.map((t) => t.id)).toEqual(['tx-2', 'tx-1'])

    // Hard delete removes from active store
    await db.transactions.delete('tx-2')
    expect(useTransactionStore.getState().transactions.map((t) => t.id)).toEqual(['tx-1'])
  })

  it('empties the store cleanly when all loaded transactions are hard-deleted', async () => {
    await db.transactions.bulkPut([
      makeTx('tx-hd-1', { occurredOn: '2026-06-15' }),
      makeTx('tx-hd-2', { occurredOn: '2026-06-16' }),
    ])
    await ensureTransactionStoreHydrated()
    expect(useTransactionStore.getState().status).toBe('ready')
    expect(useTransactionStore.getState().transactions).toHaveLength(2)

    await db.transactions.delete('tx-hd-1')
    expect(useTransactionStore.getState().transactions.map((t) => t.id)).toEqual(['tx-hd-2'])

    await db.transactions.delete('tx-hd-2')
    const afterAllDeleted = useTransactionStore.getState()
    expect(afterAllDeleted.transactions).toHaveLength(0)
    expect(afterAllDeleted.map.size).toBe(0)
    expect(afterAllDeleted.status).toBe('ready')

    // Subsequent reconcileFromDb with an empty DB must keep status 'ready' without flashing 'idle'
    await useTransactionStore.getState().reconcileFromDb()
    expect(useTransactionStore.getState().status).toBe('ready')
    expect(useTransactionStore.getState().transactions).toHaveLength(0)

    // Also verify bulkDelete empties a hydrated store in place
    await db.transactions.bulkPut([
      makeTx('tx-hd-3', { occurredOn: '2026-06-17' }),
      makeTx('tx-hd-4', { occurredOn: '2026-06-18' }),
    ])
    expect(useTransactionStore.getState().transactions).toHaveLength(2)
    await db.transactions.bulkDelete(['tx-hd-3', 'tx-hd-4'])
    expect(useTransactionStore.getState().transactions).toHaveLength(0)
    expect(useTransactionStore.getState().map.size).toBe(0)
    expect(useTransactionStore.getState().status).toBe('ready')
  })

  it('emits only ONE store update for a bulkPut batch', async () => {
    await ensureTransactionStoreHydrated()
    let emissions = 0
    const unsub = useTransactionStore.subscribe(() => {
      emissions += 1
    })

    const batch = Array.from({ length: 150 }, (_, i) =>
      makeTx(`bulk-${i}`, { occurredOn: '2026-06-10' }),
    )
    await db.transactions.bulkPut(batch)

    expect(emissions).toBe(1)
    expect(useTransactionStore.getState().transactions).toHaveLength(150)
    unsub()
  })

  it('resets store to idle/empty on db.transactions.clear() and db.wipeAll()', async () => {
    await db.transactions.put(makeTx('tx-clear-1'))
    await ensureTransactionStoreHydrated()
    expect(useTransactionStore.getState().status).toBe('ready')
    expect(useTransactionStore.getState().transactions).toHaveLength(1)

    await db.transactions.clear()
    expect(useTransactionStore.getState().status).toBe('idle')
    expect(useTransactionStore.getState().transactions).toHaveLength(0)

    await db.transactions.put(makeTx('tx-wipe-1'))
    await ensureTransactionStoreHydrated()
    expect(useTransactionStore.getState().transactions).toHaveLength(1)

    await db.wipeAll()
    expect(useTransactionStore.getState().status).toBe('idle')
    expect(useTransactionStore.getState().transactions).toHaveLength(0)
  })

  it('reconciles cross-tab writes performed by a second Dexie instance', async () => {
    await db.transactions.put(
      makeTx('tx-tab-1', { updatedAt: '2026-06-15T10:00:00.000Z', payee: 'Tab A' }),
    )
    await ensureTransactionStoreHydrated()
    expect(useTransactionStore.getState().transactions).toHaveLength(1)

    // Simulate another browser tab opening the same IndexedDB database without sharing JS memory hooks
    class SecondTabDB extends Dexie {
      transactions!: Table<Transaction, string>
      constructor() {
        super('sanchay')
        this.version(7).stores({
          transactions: 'id, userId, occurredOn, updatedAt, [accountId+occurredOn], [categoryId+occurredOn], [type+occurredOn], payee, recurringRuleId, personId, deletedAt',
        })
      }
    }
    const otherTabDb = new SecondTabDB()
    await otherTabDb.open()
    await otherTabDb.transactions.put(
      makeTx('tx-tab-2', {
        payee: 'From Tab B',
        occurredOn: '2026-06-16',
        updatedAt: '2026-06-16T12:00:00.000Z',
      }),
    )
    // Also simulate soft-delete from Tab B
    await otherTabDb.transactions.put(
      makeTx('tx-tab-1', {
        payee: 'Tab A',
        deletedAt: '2026-06-16T13:00:00.000Z',
        updatedAt: '2026-06-16T13:00:00.000Z',
      }),
    )
    otherTabDb.close()

    await useTransactionStore.getState().reconcileFromDb()
    const txs = useTransactionStore.getState().transactions
    expect(txs.map((t) => t.id)).toEqual(['tx-tab-2'])
    expect(txs[0]?.payee).toBe('From Tab B')
  })

  it('binary-searches date ranges and lazily indexes accounts (including transfers) and categories', async () => {
    await db.transactions.bulkPut([
      makeTx('t1', { occurredOn: '2026-01-05', accountId: 'acc-a', categoryId: 'cat-food' }),
      makeTx('t2', { occurredOn: '2026-03-10', accountId: 'acc-b', categoryId: 'cat-rent' }),
      makeTx('t3', {
        occurredOn: '2026-05-15',
        type: 'transfer',
        accountId: 'acc-a',
        toAccountId: 'acc-b',
        categoryId: null,
      }),
      makeTx('t4', { occurredOn: '2026-06-20', accountId: 'acc-a', categoryId: 'cat-food' }),
    ])
    await ensureTransactionStoreHydrated()

    const all = useTransactionStore.getState().transactions
    expect(filterTransactionsInRange(all, '2026-02-01', '2026-05-31').map((t) => t.id)).toEqual([
      't3',
      't2',
    ])
    expect(filterTransactionsInRange(all, '2026-06-20', '2026-06-20').map((t) => t.id)).toEqual([
      't4',
    ])
    expect(filterTransactionsInRange(all, '2026-07-01', '2026-07-31')).toEqual([])

    const { result: hooks } = renderHook(() => ({
      all: useAllTransactions(),
      ranged: useTransactionsInRange('2026-03-01', '2026-06-20'),
      accA: useTransactionsForAccount('acc-a'),
      accB: useTransactionsForAccount('acc-b'),
      catFood: useTransactionsForCategory('cat-food'),
    }))

    await waitFor(() => {
      expect(hooks.current.all).toHaveLength(4)
    })
    expect(hooks.current.ranged?.map((t) => t.id)).toEqual(['t4', 't3', 't2'])
    expect(hooks.current.accA?.map((t) => t.id)).toEqual(['t4', 't3', 't1'])
    // Transfer t3 where toAccountId === 'acc-b' is included for acc-b!
    expect(hooks.current.accB?.map((t) => t.id)).toEqual(['t3', 't2'])
    expect(hooks.current.catFood?.map((t) => t.id)).toEqual(['t4', 't1'])
  })
})
