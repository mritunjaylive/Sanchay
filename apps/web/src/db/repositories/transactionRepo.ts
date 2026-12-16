/**
 * db/repositories/transactionRepo.ts — Transaction repository with tags & attachments.
 *
 * All writes go through this repository and record an outbox entry.
 *
 * @see Sanchay_spec.md section 7.2, 7.3, 7.5
 */

import { db } from '../db'
import { upsertWithOutbox, softDeleteWithOutbox } from '../outboxHelper'
import { uuidv7 } from '../../lib/ids'
import type { Transaction, TransactionTag, TransactionSplit, Attachment } from '@sanchay/shared'

export interface TransactionSplitInput {
  categoryId: string | null
  amountMinor: number
  note?: string | null
}

export interface CreateTransactionParams
  extends Omit<
    Transaction,
    'id' | 'createdAt' | 'updatedAt' | 'deletedAt' | 'serverSeq' | 'version' | 'occurredTime' | 'source'
  > {
  id?: string // Optional custom id, e.g. UUIDv5 for recurring occurrences
  occurredTime?: string | null
  source?: 'manual' | 'recurring' | 'import' | 'loan_schedule'
  tagIds?: string[]
  splits?: TransactionSplitInput[]
}

export interface BulkUpdateUndoSnapshot {
  id: string
  prevAccountId: string
  prevCategoryId: string | null
  prevTagIds: string[]
}

export interface RestoreTransactionOptions {
  accountIdOverride?: string
  toAccountIdOverride?: string
  validateAccount?: boolean
  clearMissingCategories?: boolean
}

export class MissingRestoreAccountError extends Error {
  readonly missingTransactionIds: string[]
  constructor(missingTransactionIds: string[]) {
    super('One or more deleted transactions reference a deleted or missing account.')
    this.name = 'MissingRestoreAccountError'
    this.missingTransactionIds = missingTransactionIds
  }
}

export const transactionRepo = {
  async getById(id: string): Promise<Transaction | undefined> {
    return db.transactions.get(id)
  },

  async listDeleted(): Promise<Transaction[]> {
    const rows = await db.transactions.where('deletedAt').above('').toArray()
    return rows
      .filter((tx) => Boolean(tx.deletedAt))
      .sort((a, b) => (b.deletedAt ?? '').localeCompare(a.deletedAt ?? ''))
  },

  async getTagsForTransaction(transactionId: string): Promise<string[]> {
    const rows = await db.transactionTags
      .where('transactionId')
      .equals(transactionId)
      .and((r) => !r.deletedAt)
      .toArray()
    return rows.map((r) => r.tagId)
  },

  async getAttachmentsForTransaction(transactionId: string): Promise<Attachment[]> {
    return db.attachments
      .where('transactionId')
      .equals(transactionId)
      .and((a) => !a.deletedAt)
      .toArray()
  },

  async getSplitsForTransaction(transactionId: string): Promise<TransactionSplit[]> {
    return db.transactionSplits
      .where('transactionId')
      .equals(transactionId)
      .and((s) => !s.deletedAt)
      .toArray()
  },

  async replaceSplitsForTransaction(
    transactionId: string,
    userId: string,
    splits: TransactionSplitInput[],
  ): Promise<void> {
    await db.transaction(
      'rw',
      [db.transactions, db.transactionTags, db.transactionSplits, db.outbox],
      async () => {
        const existing = await db.transactionSplits
          .where('transactionId')
          .equals(transactionId)
          .and((s) => !s.deletedAt)
          .toArray()

        for (const row of existing) {
          await softDeleteWithOutbox(db.transactionSplits, 'transaction_splits', row.id)
        }

        const now = new Date().toISOString()
        for (const split of splits) {
          if (split.amountMinor <= 0) continue
          const row: TransactionSplit = {
            id: uuidv7(),
            userId,
            transactionId,
            categoryId: split.categoryId,
            amountMinor: split.amountMinor,
            note: split.note ?? null,
            createdAt: now,
            updatedAt: now,
            deletedAt: null,
            serverSeq: null,
            version: 1,
          }
          await upsertWithOutbox(db.transactionSplits, 'transaction_splits', row)
        }
      },
    )
  },

  async create(params: CreateTransactionParams): Promise<Transaction> {
    return db.transaction(
      'rw',
      [db.transactions, db.transactionTags, db.transactionSplits, db.outbox],
      async () => {
        const { tagIds, splits, id: customId, ...txData } = params
        if (txData.type === 'transfer' && txData.toAccountId === txData.accountId) {
          throw new Error('Transfer source and destination accounts must be different')
        }
        const now = new Date().toISOString()
        const id = customId ?? uuidv7()

        const transaction: Transaction = {
          ...txData,
          id,
          occurredTime: txData.occurredTime ?? null,
          source: txData.source ?? 'manual',
          createdAt: now,
          updatedAt: now,
          deletedAt: null,
          serverSeq: null,
          version: 1,
        }

        await upsertWithOutbox(db.transactions, 'transactions', transaction)

        // Handle tags
        if (tagIds && tagIds.length > 0) {
          for (const tagId of tagIds) {
            const tagRow: TransactionTag = {
              id: uuidv7(),
              userId: transaction.userId,
              transactionId: id,
              tagId,
              createdAt: now,
              updatedAt: now,
              deletedAt: null,
              serverSeq: null,
              version: 1,
            }
            await upsertWithOutbox(db.transactionTags, 'transaction_tags', tagRow)
          }
        }

        if (splits && splits.length > 0) {
          await this.replaceSplitsForTransaction(id, transaction.userId, splits)
        }

        return transaction
      },
    )
  },

  async update(
    id: string,
    patch: Partial<Omit<Transaction, 'id' | 'userId' | 'createdAt' | 'serverSeq'>>,
    tagIds?: string[],
    splits?: TransactionSplitInput[],
  ): Promise<Transaction> {
    const existing = await db.transactions.get(id)
    if (!existing) throw new Error(`Transaction not found: ${id}`)

    const now = new Date().toISOString()
    const updated: Transaction = {
      ...existing,
      ...patch,
      updatedAt: now,
      version: (existing.version ?? 1) + 1,
    }
    if (updated.type === 'transfer' && updated.toAccountId === updated.accountId) {
      throw new Error('Transfer source and destination accounts must be different')
    }

    await upsertWithOutbox(db.transactions, 'transactions', updated)

    if (tagIds !== undefined) {
      // Reconcile tags
      const currentTags = await db.transactionTags
        .where('transactionId')
        .equals(id)
        .and((r) => !r.deletedAt)
        .toArray()

      const currentTagIds = new Set(currentTags.map((t) => t.tagId))
      const targetTagIds = new Set(tagIds)

      // Remove deleted
      for (const t of currentTags) {
        if (!targetTagIds.has(t.tagId)) {
          await softDeleteWithOutbox(db.transactionTags, 'transaction_tags', t.id)
        }
      }

      // Add new
      for (const tid of tagIds) {
        if (!currentTagIds.has(tid)) {
          // Revive a previously removed link instead of creating a second row for the same
          // (transaction, tag) pair, which the server's uniqueness rules would reject.
          const tombstone = await db.transactionTags
            .where('transactionId')
            .equals(id)
            .and((r) => r.tagId === tid && !!r.deletedAt)
            .first()
          if (tombstone) {
            await upsertWithOutbox(db.transactionTags, 'transaction_tags', {
              ...tombstone,
              deletedAt: null,
              updatedAt: now,
              version: (tombstone.version ?? 1) + 1,
            })
            continue
          }

          const newTagRow: TransactionTag = {
            id: uuidv7(),
            userId: existing.userId,
            transactionId: id,
            tagId: tid,
            createdAt: now,
            updatedAt: now,
            deletedAt: null,
            serverSeq: null,
            version: 1,
          }
          await upsertWithOutbox(db.transactionTags, 'transaction_tags', newTagRow)
        }
      }
    }

    if (splits !== undefined) {
      await this.replaceSplitsForTransaction(id, existing.userId, splits)
    }

    return updated
  },

  async delete(id: string): Promise<void> {
    await db.transaction(
      'rw',
      [db.transactions, db.transactionTags, db.transactionSplits, db.outbox],
      async () => {
        await softDeleteWithOutbox(db.transactions, 'transactions', id)
        const activeSplits = await this.getSplitsForTransaction(id)
        for (const s of activeSplits) {
          await softDeleteWithOutbox(db.transactionSplits, 'transaction_splits', s.id)
        }
      },
    )
  },

  async restore(id: string, options?: RestoreTransactionOptions): Promise<void> {
    await db.transaction(
      'rw',
      [db.transactions, db.transactionTags, db.transactionSplits, db.accounts, db.categories, db.outbox],
      async () => {
        const existing = await db.transactions.get(id)
        if (!existing) return

        const resolvedAccountId = options?.accountIdOverride ?? existing.accountId
        if (options?.validateAccount) {
          const primaryAccount = await db.accounts.get(resolvedAccountId)
          if (!primaryAccount || primaryAccount.deletedAt) {
            throw new MissingRestoreAccountError([id])
          }
        }

        let resolvedToAccountId = options?.toAccountIdOverride ?? existing.toAccountId
        if (resolvedToAccountId && options?.validateAccount) {
          const toAccount = await db.accounts.get(resolvedToAccountId)
          if (!toAccount || toAccount.deletedAt) {
            throw new MissingRestoreAccountError([id])
          }
        }

        let resolvedCategoryId = existing.categoryId
        if (resolvedCategoryId && options?.clearMissingCategories) {
          const cat = await db.categories.get(resolvedCategoryId)
          if (!cat || cat.deletedAt) {
            resolvedCategoryId = null
          }
        }

        const txDeletedAt = existing.deletedAt
        const now = new Date().toISOString()
        const restored: Transaction = {
          ...existing,
          accountId: resolvedAccountId,
          toAccountId: resolvedToAccountId,
          categoryId: resolvedCategoryId,
          deletedAt: null,
          updatedAt: now,
          version: (existing.version ?? 1) + 1,
        }

        await upsertWithOutbox(db.transactions, 'transactions', restored)

        if (txDeletedAt) {
          const deletedSplits = await db.transactionSplits
            .where('transactionId')
            .equals(id)
            .filter((s) => Boolean(s.deletedAt) && s.deletedAt! >= txDeletedAt)
            .toArray()
          for (const split of deletedSplits) {
            let splitCategoryId = split.categoryId
            if (splitCategoryId && options?.clearMissingCategories) {
              const splitCat = await db.categories.get(splitCategoryId)
              if (!splitCat || splitCat.deletedAt) splitCategoryId = null
            }
            await upsertWithOutbox(db.transactionSplits, 'transaction_splits', {
              ...split,
              categoryId: splitCategoryId,
              deletedAt: null,
              updatedAt: now,
              version: (split.version ?? 1) + 1,
            })
          }

          const allTags = await db.transactionTags.where('transactionId').equals(id).toArray()
          const activeTagIds = new Set(allTags.filter((t) => !t.deletedAt).map((t) => t.tagId))
          for (const tagRow of allTags) {
            if (tagRow.deletedAt && tagRow.deletedAt >= txDeletedAt && !activeTagIds.has(tagRow.tagId)) {
              activeTagIds.add(tagRow.tagId)
              await upsertWithOutbox(db.transactionTags, 'transaction_tags', {
                ...tagRow,
                deletedAt: null,
                updatedAt: now,
                version: (tagRow.version ?? 1) + 1,
              })
            }
          }
        }
      },
    )
  },

  async restoreTransactionsBulk(
    ids: string[],
    fallback?: { accountId?: string },
  ): Promise<number> {
    const uniqueIds = Array.from(new Set(ids)).filter(Boolean)
    if (uniqueIds.length === 0) return 0

    let restoredCount = 0
    await db.transaction(
      'rw',
      [db.transactions, db.transactionTags, db.transactionSplits, db.accounts, db.categories, db.outbox],
      async () => {
        for (const id of uniqueIds) {
          const tx = await db.transactions.get(id)
          if (!tx || !tx.deletedAt) continue

          const acc = await db.accounts.get(tx.accountId)
          const accountMissing = !acc || Boolean(acc.deletedAt)
          let toAccountMissing = false
          if (tx.toAccountId) {
            const toAcc = await db.accounts.get(tx.toAccountId)
            toAccountMissing = !toAcc || Boolean(toAcc.deletedAt)
          }

          const options: RestoreTransactionOptions = {
            validateAccount: true,
            clearMissingCategories: true,
          }
          if (accountMissing) {
            if (!fallback?.accountId) throw new MissingRestoreAccountError([id])
            options.accountIdOverride = fallback.accountId
          }
          if (toAccountMissing) {
            if (!fallback?.accountId) throw new MissingRestoreAccountError([id])
            options.toAccountIdOverride = fallback.accountId
          }

          await this.restore(id, options)
          restoredCount += 1
        }
      },
    )
    return restoredCount
  },

  /**
   * Permanently removes soft-deleted transactions and child rows from local IndexedDB
   * without creating a new outbox entry. Any pending outbox `'delete'` is left intact
   * so unsynced tombstones still reach the server on the next sync.
   */
  async purgeTransactionsLocally(ids: string[]): Promise<number> {
    const uniqueIds = Array.from(new Set(ids)).filter(Boolean)
    if (uniqueIds.length === 0) return 0

    await db.transaction(
      'rw',
      [db.transactions, db.transactionSplits, db.transactionTags, db.attachments, db.pendingUploads],
      async () => {
        const attachmentIds = (await db.attachments
          .where('transactionId')
          .anyOf(uniqueIds)
          .primaryKeys()) as string[]

        if (attachmentIds.length > 0) {
          await db.pendingUploads.where('attachmentId').anyOf(attachmentIds).delete()
          await db.attachments.where('transactionId').anyOf(uniqueIds).delete()
        }

        await db.transactionSplits.where('transactionId').anyOf(uniqueIds).delete()
        await db.transactionTags.where('transactionId').anyOf(uniqueIds).delete()
        await db.transactions.bulkDelete(uniqueIds)
      },
    )

    return uniqueIds.length
  },

  async emptyTrashLocally(): Promise<number> {
    const deleted = await this.listDeleted()
    return this.purgeTransactionsLocally(deleted.map((tx) => tx.id))
  },

  async purgeExpiredDeletedTransactions(retentionDays = 90, now = new Date()): Promise<number> {
    const cutoffIso = new Date(now.getTime() - retentionDays * 86_400_000).toISOString()
    const expired = await db.transactions
      .where('deletedAt')
      .between('', cutoffIso, false, true)
      .toArray()
    if (expired.length === 0) return 0

    // Never purge a row that still has an unsynced outbox mutation waiting to push
    const pendingTxOutbox = await db.outbox.where('table').equals('transactions').toArray()
    const pendingRowIds = new Set(pendingTxOutbox.map((entry) => entry.rowId))

    const eligibleIds = expired
      .filter((tx) => Boolean(tx.deletedAt) && !pendingRowIds.has(tx.id))
      .map((tx) => tx.id)

    if (eligibleIds.length === 0) return 0
    return this.purgeTransactionsLocally(eligibleIds)
  },

  async runDailyTrashCleanupIfDue(retentionDays = 90, now = new Date()): Promise<number> {
    const kvKey = 'trashCleanupLastRunAt'
    const lastRun = await db.kv.get(kvKey)
    if (typeof lastRun?.value === 'string') {
      const lastTs = Date.parse(lastRun.value)
      if (Number.isFinite(lastTs) && now.getTime() - lastTs < 86_400_000) {
        return 0
      }
    }
    const purged = await this.purgeExpiredDeletedTransactions(retentionDays, now)
    await db.kv.put({ key: kvKey, value: now.toISOString() })
    return purged
  },

  async duplicate(id: string): Promise<Transaction> {
    const original = await db.transactions.get(id)
    if (!original) throw new Error(`Transaction not found: ${id}`)

    const tagIds = await this.getTagsForTransaction(id)
    const activeSplits = await this.getSplitsForTransaction(id)
    const { id: _id, createdAt: _c, updatedAt: _u, deletedAt: _d, serverSeq: _s, version: _v, ...rest } = original

    return this.create({
      ...rest,
      // A copy must never claim the original's recurring slot (unique per rule + occurrence date).
      recurringRuleId: null,
      recurringOccurrenceDate: null,
      source: 'manual',
      tagIds,
      splits: activeSplits.map((s) => ({
        categoryId: s.categoryId,
        amountMinor: s.amountMinor,
        note: s.note,
      })),
    })
  },

  async bulkDelete(ids: string[]): Promise<void> {
    for (const id of ids) {
      await this.delete(id)
    }
  },

  async bulkUpdate(
    ids: string[],
    patch: {
      categoryId?: string | null
      accountId?: string
      tagIdsToAdd?: string[]
      tagIdsToRemove?: string[]
    },
  ): Promise<BulkUpdateUndoSnapshot[]> {
    const snapshots: BulkUpdateUndoSnapshot[] = []
    await db.transaction('rw', [db.transactions, db.transactionTags, db.outbox], async () => {
      for (const id of ids) {
        const tx = await db.transactions.get(id)
        if (!tx || tx.deletedAt) continue

        const currentTags = await this.getTagsForTransaction(id)
        snapshots.push({
          id,
          prevAccountId: tx.accountId,
          prevCategoryId: tx.categoryId,
          prevTagIds: currentTags,
        })

        const txPatch: Partial<Transaction> = {}
        if (patch.categoryId !== undefined && tx.type !== 'adjustment') {
          txPatch.categoryId = patch.categoryId
        }
        if (patch.accountId !== undefined && tx.toAccountId !== patch.accountId) {
          txPatch.accountId = patch.accountId
        }

        let nextTags: string[] | undefined
        if (patch.tagIdsToAdd?.length || patch.tagIdsToRemove?.length) {
          nextTags = [...currentTags]
          if (patch.tagIdsToAdd) {
            nextTags = Array.from(new Set([...nextTags, ...patch.tagIdsToAdd]))
          }
          if (patch.tagIdsToRemove) {
            const toRemove = new Set(patch.tagIdsToRemove)
            nextTags = nextTags.filter((t) => !toRemove.has(t))
          }
        }

        if (Object.keys(txPatch).length > 0 || nextTags !== undefined) {
          await this.update(id, txPatch, nextTags)
        }
      }
    })
    return snapshots
  },

  async restoreBulkUpdate(snapshots: BulkUpdateUndoSnapshot[]): Promise<void> {
    await db.transaction('rw', [db.transactions, db.transactionTags, db.outbox], async () => {
      for (const snap of snapshots) {
        const tx = await db.transactions.get(snap.id)
        if (!tx || tx.deletedAt) continue
        await this.update(
          snap.id,
          {
            accountId: snap.prevAccountId,
            categoryId: snap.prevCategoryId,
          },
          snap.prevTagIds,
        )
      }
    })
  },
}
