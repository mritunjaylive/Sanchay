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

export const transactionRepo = {
  async getById(id: string): Promise<Transaction | undefined> {
    return db.transactions.get(id)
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

  async restore(id: string): Promise<void> {
    await db.transaction(
      'rw',
      [db.transactions, db.transactionTags, db.transactionSplits, db.outbox],
      async () => {
        const existing = await db.transactions.get(id)
        if (!existing) return

        const txDeletedAt = existing.deletedAt
        const now = new Date().toISOString()
        const restored: Transaction = {
          ...existing,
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
            await upsertWithOutbox(db.transactionSplits, 'transaction_splits', {
              ...split,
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
