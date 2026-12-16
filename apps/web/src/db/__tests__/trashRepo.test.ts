import { describe, it, expect, beforeEach } from 'vitest'
import 'fake-indexeddb/auto'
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

describe('Trash / Recently Deleted lifecycle', () => {
  beforeEach(async () => {
    await db.wipeAll()
    useTransactionStore.getState().reset()
  })

  it('listDeleted returns only soft-deleted rows sorted desc and transactionStore excludes them', async () => {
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
    const txOldDelete = await transactionRepo.create({
      userId: U,
      type: 'expense',
      accountId: acc.id,
      toAccountId: null,
      amountMinor: 2000,
      toAmountMinor: null,
      baseAmountMinor: 2000,
      fxRate: '1',
      occurredOn: '2026-04-02',
      categoryId: null,
      payee: 'Deleted First',
      note: null,
      paymentMethod: null,
      adjustmentSign: null,
      recurringRuleId: null,
      recurringOccurrenceDate: null,
    })
    const txNewDelete = await transactionRepo.create({
      userId: U,
      type: 'expense',
      accountId: acc.id,
      toAccountId: null,
      amountMinor: 3000,
      toAmountMinor: null,
      baseAmountMinor: 3000,
      fxRate: '1',
      occurredOn: '2026-04-03',
      categoryId: null,
      payee: 'Deleted Second',
      note: null,
      paymentMethod: null,
      adjustmentSign: null,
      recurringRuleId: null,
      recurringOccurrenceDate: null,
    })

    await transactionRepo.delete(txOldDelete.id)
    await new Promise((r) => setTimeout(r, 15))
    await transactionRepo.delete(txNewDelete.id)

    const deleted = await transactionRepo.listDeleted()
    expect(deleted.map((d) => d.id)).toEqual([txNewDelete.id, txOldDelete.id])

    await ensureTransactionStoreHydrated()
    expect(useTransactionStore.getState().transactions.map((t) => t.id)).toEqual([txActive.id])
  })

  it('restoreTransactionsBulk enforces active accounts, supports fallback override, and clears deleted category', async () => {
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

    const restoredCount = await transactionRepo.restoreTransactionsBulk([tx.id], {
      accountId: fallbackAcc.id,
    })
    expect(restoredCount).toBe(1)

    const restored = await db.transactions.get(tx.id)
    expect(restored?.deletedAt).toBeNull()
    expect(restored?.accountId).toBe(fallbackAcc.id)
    expect(restored?.categoryId).toBeNull()
  })

  it('purgeTransactionsLocally removes child rows cleanly without creating new outbox rows', async () => {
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
    await db.outbox.clear() // simulate already synced tombstone

    const purged = await transactionRepo.purgeTransactionsLocally([tx.id])
    expect(purged).toBe(1)
    expect(await db.transactions.get(tx.id)).toBeUndefined()
    expect(await db.transactionSplits.where('transactionId').equals(tx.id).count()).toBe(0)
    expect(await db.attachments.where('transactionId').equals(tx.id).count()).toBe(0)
    expect(await db.pendingUploads.where('attachmentId').equals('att-1').count()).toBe(0)
    expect(await db.outbox.count()).toBe(0)
  })

  it('purgeExpiredDeletedTransactions only removes >90 day synced tombstones and respects daily throttle', async () => {
    const acc = await makeAccount('Main Bank')
    const now = new Date('2026-06-01T00:00:00.000Z')
    const oldDeletedAt = new Date(now.getTime() - 95 * 86_400_000).toISOString()
    const recentDeletedAt = new Date(now.getTime() - 10 * 86_400_000).toISOString()

    await db.transactions.bulkPut([
      {
        id: 'tx-expired',
        userId: U,
        type: 'expense',
        accountId: acc.id,
        toAccountId: null,
        amountMinor: 100,
        toAmountMinor: null,
        baseAmountMinor: 100,
        fxRate: '1',
        occurredOn: '2026-01-01',
        occurredTime: null,
        categoryId: null,
        payee: 'Old Tombstone',
        note: null,
        paymentMethod: null,
        source: 'manual',
        adjustmentSign: null,
        recurringRuleId: null,
        recurringOccurrenceDate: null,
        createdAt: oldDeletedAt,
        updatedAt: oldDeletedAt,
        deletedAt: oldDeletedAt,
        serverSeq: 1,
        version: 2,
      },
      {
        id: 'tx-recent',
        userId: U,
        type: 'expense',
        accountId: acc.id,
        toAccountId: null,
        amountMinor: 200,
        toAmountMinor: null,
        baseAmountMinor: 200,
        fxRate: '1',
        occurredOn: '2026-05-15',
        occurredTime: null,
        categoryId: null,
        payee: 'Recent Tombstone',
        note: null,
        paymentMethod: null,
        source: 'manual',
        adjustmentSign: null,
        recurringRuleId: null,
        recurringOccurrenceDate: null,
        createdAt: recentDeletedAt,
        updatedAt: recentDeletedAt,
        deletedAt: recentDeletedAt,
        serverSeq: 2,
        version: 2,
      },
    ])

    const count = await transactionRepo.runDailyTrashCleanupIfDue(90, now)
    expect(count).toBe(1)
    expect(await db.transactions.get('tx-expired')).toBeUndefined()
    expect(await db.transactions.get('tx-recent')).toBeDefined()

    // Second run within 24h is throttled
    const secondRun = await transactionRepo.runDailyTrashCleanupIfDue(
      5,
      new Date(now.getTime() + 60_000),
    )
    expect(secondRun).toBe(0)
    expect(await db.transactions.get('tx-recent')).toBeDefined()
  })
})
