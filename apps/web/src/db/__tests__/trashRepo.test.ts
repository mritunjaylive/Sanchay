import { describe, it, expect, beforeEach } from 'vitest'
import 'fake-indexeddb/auto'
import Dexie from 'dexie'
import { db } from '../db'
import { accountRepo } from '../repositories/accountRepo'
import { categoryRepo } from '../repositories/categoryRepo'
import {
  MissingRestoreAccountError,
  transactionRepo,
} from '../repositories/transactionRepo'
import { useTransactionStore, ensureTransactionStoreHydrated } from '../transactionStore'

const U = 'user-trash'

async function makeAccount(name: string) {
  return accountRepo.create({
    userId: U,
    name,
    kind: 'bank',
    currency: 'INR',
    openingBalanceMinor: 100000,
    openingDate: '2026-01-01',
    creditLimitMinor: null,
    statementDay: null,
    dueDay: null,
    note: null,
    excludeFromNetWorth: false,
    icon: 'Landmark',
    color: '#0f766e',
    sortOrder: 0,
    archivedAt: null,
  })
}

async function makeCategory(name: string) {
  return categoryRepo.create({
    userId: U,
    name,
    kind: 'expense',
    parentId: null,
    icon: 'utensils',
    color: '#0f766e',
    sortOrder: 0,
    archivedAt: null,
    systemKey: null,
  })
}

function makeDeletedRow(
  id: string,
  accountId: string,
  deletedAt: string,
  overrides: Partial<Parameters<typeof db.transactions.put>[0]> = {},
) {
  return {
    id,
    userId: U,
    type: 'expense' as const,
    accountId,
    toAccountId: null,
    amountMinor: 1000,
    toAmountMinor: null,
    baseAmountMinor: 1000,
    fxRate: '1',
    occurredOn: '2026-04-01',
    occurredTime: null,
    categoryId: null,
    payee: `Merchant ${id}`,
    note: null,
    paymentMethod: null,
    source: 'manual' as const,
    adjustmentSign: null,
    recurringRuleId: null,
    recurringOccurrenceDate: null,
    createdAt: deletedAt,
    updatedAt: deletedAt,
    deletedAt,
    serverSeq: 1,
    version: 2,
    ...overrides,
  }
}

describe('Trash / Recently Deleted lifecycle (paged, chunked & bounded)', () => {
  beforeEach(async () => {
    await db.wipeAll()
    useTransactionStore.getState().reset()
  }, 30_000)

  it('countDeleted, listDeletedPage (with identical deletedAt ties), and diagnostics exclude active rows', async () => {
    const acc = await makeAccount('Main Bank')
    const txActive = await transactionRepo.create({
      userId: U,
      type: 'expense',
      accountId: acc.id,
      toAccountId: null,
      amountMinor: 1000,
      toAmountMinor: null,
      baseAmountMinor: 1000,
      fxRate: '1',
      occurredOn: '2026-04-01',
      categoryId: null,
      payee: 'Active Coffee',
      note: null,
      paymentMethod: null,
      adjustmentSign: null,
      recurringRuleId: null,
      recurringOccurrenceDate: null,
    })

    // Seed 130 deleted rows sharing the EXACT same deletedAt timestamp to test keyset tie-breaking
    const sharedDeletedAt = '2026-05-01T10:00:00.000Z'
    const rows = Array.from({ length: 130 }, (_, i) =>
      makeDeletedRow(`del-${String(i + 1).padStart(4, '0')}`, acc.id, sharedDeletedAt),
    )
    await db.transactions.bulkPut(rows)

    expect(await transactionRepo.countDeleted()).toBe(130)

    const p1 = await transactionRepo.listDeletedPage(null, 50)
    expect(p1.items).toHaveLength(50)
    expect(p1.hasMore).toBe(true)

    const p2 = await transactionRepo.listDeletedPage(p1.nextCursor, 50)
    expect(p2.items).toHaveLength(50)
    expect(p2.hasMore).toBe(true)

    const p3 = await transactionRepo.listDeletedPage(p2.nextCursor, 50)
    expect(p3.items).toHaveLength(30)
    expect(p3.hasMore).toBe(false)

    const allPagedIds = new Set([...p1.items, ...p2.items, ...p3.items].map((t) => t.id))
    expect(allPagedIds.size).toBe(130)
    expect(allPagedIds.has(txActive.id)).toBe(false)

    const diag = await transactionRepo.getDeletedDiagnostics()
    expect(diag.totalDeleted).toBe(130)
    expect(diag.oldestDeletedAt).toBe(sharedDeletedAt)
    expect(diag.newestDeletedAt).toBe(sharedDeletedAt)

    await ensureTransactionStoreHydrated()
    expect(useTransactionStore.getState().transactions.map((t) => t.id)).toEqual([txActive.id])
  })

  it('upgrades v7 database cleanly to v8 with [deletedAt+id] index', async () => {
    const dbName = 'sanchay-migration-test-v8'
    await Dexie.delete(dbName)

    const v7 = new Dexie(dbName)
    v7.version(7).stores({
      transactions: 'id, userId, occurredOn, updatedAt, deletedAt',
    })
    await v7.open()
    await v7.table('transactions').bulkPut([
      { id: 'a1', userId: U, occurredOn: '2026-01-01', updatedAt: '2026-01-01', deletedAt: null },
      { id: 'd1', userId: U, occurredOn: '2026-01-02', updatedAt: '2026-01-02', deletedAt: '2026-02-01T00:00:00.000Z' },
      { id: 'd2', userId: U, occurredOn: '2026-01-03', updatedAt: '2026-01-03', deletedAt: '2026-02-01T00:00:00.000Z' },
    ])
    v7.close()

    const v8 = new Dexie(dbName)
    v8.version(7).stores({
      transactions: 'id, userId, occurredOn, updatedAt, deletedAt',
    })
    v8.version(8).stores({
      transactions: 'id, userId, occurredOn, updatedAt, deletedAt, [deletedAt+id]',
    })
    await v8.open()
    const deletedViaCompound = await v8
      .table('transactions')
      .where('[deletedAt+id]')
      .between(['', ''], ['\uffff', '\uffff'], false, true)
      .toArray()
    expect(deletedViaCompound.map((r) => r.id).sort()).toEqual(['d1', 'd2'])
    v8.close()
    await Dexie.delete(dbName)
  })

  it('chunked restoreTransactionsBulk batches 2,000 restores into ~10 store emissions and handles selectAllMatching + exclusions', async () => {
    const acc = await makeAccount('Main Bank')
    await ensureTransactionStoreHydrated()

    const rows = Array.from({ length: 2000 }, (_, i) =>
      makeDeletedRow(
        `bulk-${String(i + 1).padStart(4, '0')}`,
        acc.id,
        '2026-05-01T10:00:00.000Z',
      ),
    )
    await db.transactions.bulkPut(rows)

    let storeEmissions = 0
    const unsub = useTransactionStore.subscribe(() => {
      storeEmissions += 1
    })

    const excluded = new Set(['bulk-0001', 'bulk-2000'])
    const progressCalls: number[] = []
    const res = await transactionRepo.restoreTransactionsBulk([], {
      selectAllMatching: true,
      excludedIds: excluded,
      onProgress: (p) => progressCalls.push(p.processed),
    })

    unsub()

    expect(res.cancelled).toBe(false)
    expect(res.processedCount).toBe(1998)
    expect(progressCalls[progressCalls.length - 1]).toBe(1998)
    // 200-row chunks => <= 15 emissions (never 1,998 per-row emissions)
    expect(storeEmissions).toBeLessThanOrEqual(15)
    expect(useTransactionStore.getState().transactions.length).toBe(1998)
    expect(await transactionRepo.countDeleted()).toBe(2)
  }, 90_000)

  it('supports cancellation mid-way during chunked purge and missing-account fallback restore', async () => {
    const oldAcc = await makeAccount('Old Account')
    const fallbackAcc = await makeAccount('Active Bank')
    const cat = await makeCategory('Snacks')

    const tx = await transactionRepo.create({
      userId: U,
      type: 'expense',
      accountId: oldAcc.id,
      toAccountId: null,
      amountMinor: 5000,
      toAmountMinor: null,
      baseAmountMinor: 5000,
      fxRate: '1',
      occurredOn: '2026-04-05',
      categoryId: cat.id,
      payee: 'Bakery',
      note: null,
      paymentMethod: null,
      adjustmentSign: null,
      recurringRuleId: null,
      recurringOccurrenceDate: null,
    })

    await transactionRepo.delete(tx.id)
    await db.accounts.update(oldAcc.id, { deletedAt: new Date().toISOString() })
    await db.categories.update(cat.id, { deletedAt: new Date().toISOString() })

    await expect(transactionRepo.restoreTransactionsBulk([tx.id])).rejects.toBeInstanceOf(
      MissingRestoreAccountError,
    )

    const restored = await transactionRepo.restoreTransactionsBulk([tx.id], {
      fallbackAccountId: fallbackAcc.id,
    })
    expect(restored.processedCount).toBe(1)

    const restoredRow = await db.transactions.get(tx.id)
    expect(restoredRow?.deletedAt).toBeNull()
    expect(restoredRow?.accountId).toBe(fallbackAcc.id)
    expect(restoredRow?.categoryId).toBeNull()

    // Test AbortController cancellation after chunk 1 (450 rows -> abort at 200)
    const purgeRows = Array.from({ length: 450 }, (_, i) =>
      makeDeletedRow(`cancel-${String(i + 1).padStart(4, '0')}`, fallbackAcc.id, '2026-05-02T10:00:00.000Z'),
    )
    await db.transactions.bulkPut(purgeRows)

    const controller = new AbortController()
    const purgeRes = await transactionRepo.emptyTrashLocally({
      signal: controller.signal,
      onProgress: () => controller.abort(),
    })

    expect(purgeRes.cancelled).toBe(true)
    expect(purgeRes.processedCount).toBe(200)
    expect(await transactionRepo.countDeleted()).toBe(250)
  })

  it('purgeTransactionsLocally removes child rows cleanly without creating outbox rows', async () => {
    const acc = await makeAccount('Main Bank')
    const tx = await transactionRepo.create({
      userId: U,
      type: 'expense',
      accountId: acc.id,
      toAccountId: null,
      amountMinor: 4200,
      toAmountMinor: null,
      baseAmountMinor: 4200,
      fxRate: '1',
      occurredOn: '2026-04-06',
      categoryId: null,
      payee: 'Purge Me',
      note: null,
      paymentMethod: null,
      adjustmentSign: null,
      recurringRuleId: null,
      recurringOccurrenceDate: null,
      splits: [{ categoryId: null, amountMinor: 4200, note: 'Split' }],
    })
    await db.attachments.put({
      id: 'att-1',
      userId: U,
      transactionId: tx.id,
      storagePath: 'receipts/att-1.webp',
      mimeType: 'image/webp',
      sizeBytes: 123,
      width: 100,
      height: 100,
      uploadState: 'uploaded',
      createdAt: '2026-04-06T00:00:00.000Z',
      updatedAt: '2026-04-06T00:00:00.000Z',
      deletedAt: null,
      serverSeq: null,
      version: 1,
    })
    await db.pendingUploads.add({
      attachmentId: 'att-1',
      blob: new Blob(['x']),
      storagePath: 'receipts/att-1.webp',
      mimeType: 'image/webp',
      attempt: 0,
      createdAt: '2026-04-06T00:00:00.000Z',
    })

    await transactionRepo.delete(tx.id)
    await db.outbox.clear()

    const purged = await transactionRepo.purgeTransactionsLocally([tx.id])
    expect(purged.processedCount).toBe(1)
    expect(await db.transactions.get(tx.id)).toBeUndefined()
    expect(await db.transactionSplits.where('transactionId').equals(tx.id).count()).toBe(0)
    expect(await db.attachments.where('transactionId').equals(tx.id).count()).toBe(0)
    expect(await db.pendingUploads.where('attachmentId').equals('att-1').count()).toBe(0)
    expect(await db.outbox.count()).toBe(0)
  })

  it('purgeExpiredDeletedTransactions caps work at 500 per run, protects pending outbox, and respects busy sync', async () => {
    const acc = await makeAccount('Main Bank')
    const now = new Date('2026-06-01T00:00:00.000Z')
    const oldDeletedAt = new Date(now.getTime() - 95 * 86_400_000).toISOString()

    // Put 550 expired rows + 1 protected outbox row
    const expired = Array.from({ length: 550 }, (_, i) =>
      makeDeletedRow(`exp-${String(i + 1).padStart(4, '0')}`, acc.id, oldDeletedAt),
    )
    await db.transactions.bulkPut(expired)
    await db.outbox.add({
      table: 'transactions',
      rowId: 'exp-0001',
      op: 'delete',
      snapshot: { id: 'exp-0001' },
      updatedAt: oldDeletedAt,
      attempt: 0,
      attempts: 0,
      lastError: null,
      lastAttemptAt: null,
      status: 'pending',
    })

    // Sync busy skips
    expect(await transactionRepo.runDailyTrashCleanupIfDue(90, now, () => true)).toBe(0)

    // First idle run caps at 500
    const run1 = await transactionRepo.runDailyTrashCleanupIfDue(90, now, () => false)
    expect(run1).toBe(500)
    expect(await db.transactions.get('exp-0001')).toBeDefined()

    // Second run completes remaining 49 (because capped run didn't lock daily KV throttle)
    const run2 = await transactionRepo.runDailyTrashCleanupIfDue(90, now, () => false)
    expect(run2).toBe(49)

    // Throttled thereafter
    expect(await transactionRepo.runDailyTrashCleanupIfDue(90, new Date(now.getTime() + 60_000))).toBe(0)
  })
})
