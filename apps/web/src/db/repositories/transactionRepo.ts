/**
 * db/repositories/transactionRepo.ts — Transaction repository with tags & attachments.
 *
 * All writes go through this repository and record an outbox entry.
 *
 * @see Sanchay_spec.md section 7.2, 7.3, 7.5
 */

import { db } from '../db'
import {
  upsertWithOutbox,
  softDeleteWithOutbox,
  bulkUpsertWithOutbox,
  smartDeleteBatchWithOutbox,
  notifyOutboxWrite,
} from '../outboxHelper'
import { uuidv7 } from '../../lib/ids'
import type { Transaction, TransactionTag, TransactionSplit, Attachment } from '@sanchay/shared'

const TRASH_CHUNK_SIZE = 200
const TRASH_CLEANUP_CAP_PER_RUN = 500

export function yieldToMainThread(): Promise<void> {
  if (typeof window === 'undefined') return Promise.resolve()
  const w = window as unknown as {
    requestIdleCallback?: (cb: () => void, opts?: { timeout: number }) => number
  }
  if (typeof w.requestIdleCallback === 'function') {
    return new Promise((resolve) => {
      w.requestIdleCallback!(() => resolve(), { timeout: 30 })
    })
  }
  return new Promise((resolve) => setTimeout(resolve, 0))
}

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

export interface DeletedCursor {
  deletedAt: string
  id: string
}

export interface DeletedPageResult {
  items: Transaction[]
  nextCursor: DeletedCursor | null
  hasMore: boolean
}

export interface DeletedDiagnostics {
  totalDeleted: number
  oldestDeletedAt: string | null
  newestDeletedAt: string | null
  pendingLocalDeletes: number
  estimatedSyncedTombstones: number
}

export interface TrashBulkProgress {
  processed: number
  total: number
}

export interface TrashBulkOptions {
  fallbackAccountId?: string | undefined
  selectAllMatching?: boolean | undefined
  excludedIds?: Set<string> | undefined
  onProgress?: ((progress: TrashBulkProgress) => void) | undefined
  signal?: AbortSignal | undefined
}

export interface TrashBulkResult {
  processedCount: number
  cancelled: boolean
}

export class MissingRestoreAccountError extends Error {
  readonly missingTransactionIds: string[]
  constructor(missingTransactionIds: string[]) {
    super('One or more deleted transactions reference a deleted or missing account.')
    this.name = 'MissingRestoreAccountError'
    this.missingTransactionIds = missingTransactionIds
  }
}

export type ServerPurgeErrorCode = 'offline' | 'missing_rpc' | 'auth' | 'server'

export class ServerPurgeError extends Error {
  readonly code: ServerPurgeErrorCode
  constructor(code: ServerPurgeErrorCode, message: string) {
    super(message)
    this.name = 'ServerPurgeError'
    this.code = code
  }
}

export interface PurgeEverywhereResult {
  serverPurgedCount: number
  localPurgedCount: number
  remainingServerDeleted: number
  cancelled: boolean
}

export const transactionRepo = {
  async getById(id: string): Promise<Transaction | undefined> {
    return db.transactions.get(id)
  },

  async countDeleted(): Promise<number> {
    return db.transactions.where('deletedAt').above('').count()
  },

  async getDeletedDiagnostics(): Promise<DeletedDiagnostics> {
    const deletedColl = db.transactions.where('deletedAt').above('')
    const [totalDeleted, oldest, newest, pendingLocalDeletes] = await Promise.all([
      deletedColl.count(),
      db.transactions.where('[deletedAt+id]').between(['', ''], ['\uffff', '\uffff'], false, true).first(),
      db.transactions.where('[deletedAt+id]').between(['', ''], ['\uffff', '\uffff'], false, true).last(),
      db.outbox.where('table').equals('transactions').filter((e) => e.op === 'delete').count(),
    ])
    return {
      totalDeleted,
      oldestDeletedAt: oldest?.deletedAt ?? null,
      newestDeletedAt: newest?.deletedAt ?? null,
      pendingLocalDeletes,
      estimatedSyncedTombstones: Math.max(0, totalDeleted - pendingLocalDeletes),
    }
  },

  async listDeletedPage(
    cursor: DeletedCursor | null = null,
    pageSize = 50,
  ): Promise<DeletedPageResult> {
    const upperBound: [string, string] = cursor
      ? [cursor.deletedAt, cursor.id]
      : ['\uffff', '\uffff']
    const rows = await db.transactions
      .where('[deletedAt+id]')
      .between(['', ''], upperBound, false, !cursor)
      .reverse()
      .limit(pageSize + 1)
      .toArray()

    const filtered = rows.filter((tx) => Boolean(tx.deletedAt))
    const hasMore = filtered.length > pageSize
    const items = hasMore ? filtered.slice(0, pageSize) : filtered
    const last = items[items.length - 1]
    const nextCursor: DeletedCursor | null =
      hasMore && last?.deletedAt ? { deletedAt: last.deletedAt, id: last.id } : null

    return { items, nextCursor, hasMore }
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

  /**
   * Atomically creates multiple transactions (all or nothing) inside a single
   * Dexie transaction, recording identical outbox entries to `create()`.
   */
  async createBatch(items: CreateTransactionParams[]): Promise<Transaction[]> {
    if (items.length === 0) return []
    return db.transaction(
      'rw',
      [db.transactions, db.transactionTags, db.transactionSplits, db.outbox],
      async () => {
        const created: Transaction[] = []
        const now = new Date().toISOString()

        for (const params of items) {
          const { tagIds, splits, id: customId, ...txData } = params
          if (txData.type === 'transfer' && txData.toAccountId === txData.accountId) {
            throw new Error('Transfer source and destination accounts must be different')
          }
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

          created.push(transaction)
        }

        return created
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
        await softDeleteWithOutbox(db.transactions, 'transactions', id, {
          cancelPendingCreateIfUnsynced: true,
        })
        const activeSplits = await this.getSplitsForTransaction(id)
        for (const s of activeSplits) {
          await softDeleteWithOutbox(db.transactionSplits, 'transaction_splits', s.id, {
            cancelPendingCreateIfUnsynced: true,
          })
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

  /**
   * Restores deleted transactions in bounded chunks (`200` per short Dexie tx),
   * batching account/category lookups once and yielding between chunks.
   */
  async restoreTransactionsBulk(
    ids: string[],
    options?: TrashBulkOptions | { accountId?: string },
  ): Promise<TrashBulkResult> {
    const normalizedOpts: TrashBulkOptions =
      options && 'accountId' in options
        ? options.accountId !== undefined
          ? { fallbackAccountId: options.accountId }
          : {}
        : ((options as TrashBulkOptions | undefined) ?? {})

    const {
      fallbackAccountId,
      selectAllMatching = false,
      excludedIds,
      onProgress,
      signal,
    } = normalizedOpts

    const totalTarget = selectAllMatching
      ? Math.max(0, (await this.countDeleted()) - (excludedIds?.size ?? 0))
      : Array.from(new Set(ids)).filter(Boolean).length

    if (totalTarget === 0) {
      return { processedCount: 0, cancelled: false }
    }

    // Load small reference tables ONCE before streaming chunks
    const [allAccounts, allCategories] = await Promise.all([
      db.accounts.toArray(),
      db.categories.toArray(),
    ])
    const activeAccountIds = new Set(allAccounts.filter((a) => !a.deletedAt).map((a) => a.id))
    const activeCategoryIds = new Set(allCategories.filter((c) => !c.deletedAt).map((c) => c.id))

    const fallbackValid = Boolean(fallbackAccountId && activeAccountIds.has(fallbackAccountId))
    let processedCount = 0
    let anyOutboxWritten = false

    const processChunk = async (chunkIds: string[]) => {
      if (chunkIds.length === 0) return

      await db.transaction(
        'rw',
        [db.transactions, db.transactionSplits, db.transactionTags, db.outbox],
        async () => {
          const fetched = await db.transactions.bulkGet(chunkIds)
          const deletedParents = fetched.filter((tx): tx is Transaction => Boolean(tx && tx.deletedAt))
          if (deletedParents.length === 0) return

          const now = new Date().toISOString()
          const restoredParents: Transaction[] = []
          const deletedAtByTxId = new Map<string, string>()

          for (const existing of deletedParents) {
            let accountId = existing.accountId
            if (!activeAccountIds.has(accountId)) {
              if (!fallbackValid || !fallbackAccountId) {
                throw new MissingRestoreAccountError([existing.id])
              }
              accountId = fallbackAccountId
            }

            let toAccountId = existing.toAccountId
            if (toAccountId && !activeAccountIds.has(toAccountId)) {
              if (!fallbackValid || !fallbackAccountId) {
                throw new MissingRestoreAccountError([existing.id])
              }
              toAccountId = fallbackAccountId
            }

            const categoryId =
              existing.categoryId && activeCategoryIds.has(existing.categoryId)
                ? existing.categoryId
                : null

            if (existing.deletedAt) deletedAtByTxId.set(existing.id, existing.deletedAt)
            restoredParents.push({
              ...existing,
              accountId,
              toAccountId,
              categoryId,
              deletedAt: null,
              updatedAt: now,
              version: (existing.version ?? 1) + 1,
            })
          }

          const parentIds = restoredParents.map((p) => p.id)
          const [allSplits, allTags] = await Promise.all([
            db.transactionSplits.where('transactionId').anyOf(parentIds).toArray(),
            db.transactionTags.where('transactionId').anyOf(parentIds).toArray(),
          ])

          const restoredSplits: TransactionSplit[] = []
          for (const split of allSplits) {
            const txDelAt = deletedAtByTxId.get(split.transactionId)
            if (txDelAt && split.deletedAt && split.deletedAt >= txDelAt) {
              const splitCategoryId =
                split.categoryId && activeCategoryIds.has(split.categoryId) ? split.categoryId : null
              restoredSplits.push({
                ...split,
                categoryId: splitCategoryId,
                deletedAt: null,
                updatedAt: now,
                version: (split.version ?? 1) + 1,
              })
            }
          }

          const activeTagsByTx = new Map<string, Set<string>>()
          for (const tagRow of allTags) {
            if (!tagRow.deletedAt) {
              let set = activeTagsByTx.get(tagRow.transactionId)
              if (!set) {
                set = new Set()
                activeTagsByTx.set(tagRow.transactionId, set)
              }
              set.add(tagRow.tagId)
            }
          }

          const restoredTags: TransactionTag[] = []
          for (const tagRow of allTags) {
            const txDelAt = deletedAtByTxId.get(tagRow.transactionId)
            if (!txDelAt || !tagRow.deletedAt || tagRow.deletedAt < txDelAt) continue
            let activeSet = activeTagsByTx.get(tagRow.transactionId)
            if (!activeSet) {
              activeSet = new Set()
              activeTagsByTx.set(tagRow.transactionId, activeSet)
            }
            if (!activeSet.has(tagRow.tagId)) {
              activeSet.add(tagRow.tagId)
              restoredTags.push({
                ...tagRow,
                deletedAt: null,
                updatedAt: now,
                version: (tagRow.version ?? 1) + 1,
              })
            }
          }

          await bulkUpsertWithOutbox(db.transactions, 'transactions', restoredParents, true)
          if (restoredSplits.length > 0) {
            await bulkUpsertWithOutbox(db.transactionSplits, 'transaction_splits', restoredSplits, true)
          }
          if (restoredTags.length > 0) {
            await bulkUpsertWithOutbox(db.transactionTags, 'transaction_tags', restoredTags, true)
          }
          anyOutboxWritten = true
          processedCount += restoredParents.length
        },
      )
    }

    if (selectAllMatching) {
      let cursor: DeletedCursor | null = null
      while (true) {
        if (signal?.aborted) {
          if (anyOutboxWritten) notifyOutboxWrite()
          return { processedCount, cancelled: true }
        }
        const upperBound: [string, string] = cursor
          ? [cursor.deletedAt, cursor.id]
          : ['\uffff', '\uffff']
        const indexKeys = (await db.transactions
          .where('[deletedAt+id]')
          .between(['', ''], upperBound, false, !cursor)
          .reverse()
          .limit(TRASH_CHUNK_SIZE)
          .keys()) as unknown as Array<[string, string]>

        if (indexKeys.length === 0) break
        const lastKey = indexKeys[indexKeys.length - 1]!
        cursor = { deletedAt: String(lastKey[0]), id: String(lastKey[1]) }

        const chunkIds = indexKeys
          .map((k) => String(k[1]))
          .filter((id) => !excludedIds?.has(id))

        if (chunkIds.length > 0) {
          await processChunk(chunkIds)
          onProgress?.({ processed: processedCount, total: totalTarget })
        }
        if (indexKeys.length < TRASH_CHUNK_SIZE) break
        await yieldToMainThread()
      }
    } else {
      const uniqueIds = Array.from(new Set(ids)).filter(Boolean)
      for (let i = 0; i < uniqueIds.length; i += TRASH_CHUNK_SIZE) {
        if (signal?.aborted) {
          if (anyOutboxWritten) notifyOutboxWrite()
          return { processedCount, cancelled: true }
        }
        await processChunk(uniqueIds.slice(i, i + TRASH_CHUNK_SIZE))
        onProgress?.({ processed: processedCount, total: totalTarget })
        if (i + TRASH_CHUNK_SIZE < uniqueIds.length) {
          await yieldToMainThread()
        }
      }
    }

    if (anyOutboxWritten) notifyOutboxWrite()
    return { processedCount, cancelled: false }
  },

  /**
   * Permanently removes soft-deleted transactions and child rows from local IndexedDB
   * in `200`-row chunks without allocating large arrays or creating new outbox rows.
   */
  async purgeTransactionsLocally(
    ids: string[],
    options?: Pick<TrashBulkOptions, 'selectAllMatching' | 'excludedIds' | 'onProgress' | 'signal'>,
  ): Promise<TrashBulkResult> {
    const selectAllMatching = options?.selectAllMatching ?? false
    const excludedIds = options?.excludedIds
    const onProgress = options?.onProgress
    const signal = options?.signal

    const totalTarget = selectAllMatching
      ? Math.max(0, (await this.countDeleted()) - (excludedIds?.size ?? 0))
      : Array.from(new Set(ids)).filter(Boolean).length

    if (totalTarget === 0) {
      return { processedCount: 0, cancelled: false }
    }

    let processedCount = 0

    const purgeChunk = async (chunkIds: string[]) => {
      if (chunkIds.length === 0) return
      await db.transaction(
        'rw',
        [db.transactions, db.transactionSplits, db.transactionTags, db.attachments, db.pendingUploads],
        async () => {
          const attachmentIds = (await db.attachments
            .where('transactionId')
            .anyOf(chunkIds)
            .primaryKeys()) as string[]

          if (attachmentIds.length > 0) {
            await db.pendingUploads.where('attachmentId').anyOf(attachmentIds).delete()
            await db.attachments.where('transactionId').anyOf(chunkIds).delete()
          }

          await db.transactionSplits.where('transactionId').anyOf(chunkIds).delete()
          await db.transactionTags.where('transactionId').anyOf(chunkIds).delete()
          await db.transactions.bulkDelete(chunkIds)
          processedCount += chunkIds.length
        },
      )
    }

    if (selectAllMatching) {
      let cursor: DeletedCursor | null = null
      while (true) {
        if (signal?.aborted) {
          return { processedCount, cancelled: true }
        }
        const upperBound: [string, string] = cursor
          ? [cursor.deletedAt, cursor.id]
          : ['\uffff', '\uffff']
        const indexKeys = (await db.transactions
          .where('[deletedAt+id]')
          .between(['', ''], upperBound, false, !cursor)
          .reverse()
          .limit(TRASH_CHUNK_SIZE)
          .keys()) as unknown as Array<[string, string]>

        if (indexKeys.length === 0) break
        const lastKey = indexKeys[indexKeys.length - 1]!
        cursor = { deletedAt: String(lastKey[0]), id: String(lastKey[1]) }

        const chunkIds = indexKeys
          .map((k) => String(k[1]))
          .filter((id) => !excludedIds?.has(id))

        if (chunkIds.length > 0) {
          await purgeChunk(chunkIds)
          onProgress?.({ processed: processedCount, total: totalTarget })
        }
        if (indexKeys.length < TRASH_CHUNK_SIZE) break
        await yieldToMainThread()
      }
    } else {
      const uniqueIds = Array.from(new Set(ids)).filter(Boolean)
      for (let i = 0; i < uniqueIds.length; i += TRASH_CHUNK_SIZE) {
        if (signal?.aborted) {
          return { processedCount, cancelled: true }
        }
        await purgeChunk(uniqueIds.slice(i, i + TRASH_CHUNK_SIZE))
        onProgress?.({ processed: processedCount, total: totalTarget })
        if (i + TRASH_CHUNK_SIZE < uniqueIds.length) {
          await yieldToMainThread()
        }
      }
    }

    return { processedCount, cancelled: false }
  },

  async emptyTrashLocally(
    options?: Pick<TrashBulkOptions, 'onProgress' | 'signal'>,
  ): Promise<TrashBulkResult> {
    return this.purgeTransactionsLocally([], {
      selectAllMatching: true,
      ...(options?.onProgress ? { onProgress: options.onProgress } : {}),
      ...(options?.signal ? { signal: options.signal } : {}),
    })
  },

  /**
   * Permanently deletes deleted transactions both in Supabase (`purge_old_deleted_transactions`)
   * and locally in IndexedDB/outbox, in safe batches with cancellation & progress reporting.
   */
  async purgeTransactionsEverywhere(
    ids: string[],
    options?: Pick<TrashBulkOptions, 'selectAllMatching' | 'excludedIds' | 'onProgress' | 'signal'> & {
      emptyAll?: boolean | undefined
      olderThanDays?: number | undefined
    },
  ): Promise<PurgeEverywhereResult> {
    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      throw new ServerPurgeError(
        'offline',
        'You are offline. Connect to the internet to purge deleted transactions from cloud sync.',
      )
    }

    const { supabase } = await import('../../lib/supabase')
    const emptyAll = options?.emptyAll ?? false
    const selectAllMatching = emptyAll || (options?.selectAllMatching ?? false)
    const excludedIds = options?.excludedIds
    const olderThanDays = options?.olderThanDays ?? 0
    const onProgress = options?.onProgress
    const signal = options?.signal

    let serverPurgedCount = 0
    let localPurgedCount = 0
    let remainingServerDeleted = 0
    const attachmentPathsToRemove: string[] = []

    const callServerPurge = async (batchIds: string[] | null) => {
      const { data, error } = await supabase.rpc('purge_old_deleted_transactions', {
        p_older_than_days: olderThanDays,
        p_ids: batchIds,
        p_batch_limit: 1000,
      })
      if (error) {
        const msg = error.message || 'Server purge failed'
        const code = String(error.code ?? '')
        if (
          code === 'PGRST202' ||
          code === '42883' ||
          msg.toLowerCase().includes('could not find the function') ||
          msg.toLowerCase().includes('does not exist')
        ) {
          throw new ServerPurgeError(
            'missing_rpc',
            'Cloud purge is unavailable on this server until the database migration is applied.',
          )
        }
        if (code === '42501' || msg.toLowerCase().includes('not authenticated')) {
          throw new ServerPurgeError('auth', msg)
        }
        throw new ServerPurgeError('server', msg)
      }
      return (data ?? {}) as {
        purged_count?: number
        purged_ids?: string[]
        attachment_paths?: string[]
        remaining_deleted?: number
        has_more?: boolean
      }
    }

    const cleanLocalOutboxForIds = async (targetIds: string[]) => {
      if (targetIds.length === 0) return
      const keyPairs = targetIds.map((rowId) => ['transactions', rowId] as ['transactions', string])
      const rows = await db.outbox.where('[table+rowId]').anyOf(keyPairs).toArray()
      const rowIds = rows.map((r) => r.id).filter((id): id is number => id !== undefined)
      if (rowIds.length > 0) {
        await db.outbox.bulkDelete(rowIds)
        notifyOutboxWrite()
      }
    }

    if (emptyAll) {
      const initialLocalTotal = await this.countDeleted()
      let hasMore = true
      while (hasMore) {
        if (signal?.aborted) {
          return {
            serverPurgedCount,
            localPurgedCount,
            remainingServerDeleted,
            cancelled: true,
          }
        }
        const res = await callServerPurge(null)
        serverPurgedCount += Number(res.purged_count ?? 0)
        remainingServerDeleted = Number(res.remaining_deleted ?? 0)
        hasMore = Boolean(res.has_more)
        const purgedIds = Array.isArray(res.purged_ids) ? res.purged_ids : []
        if (Array.isArray(res.attachment_paths)) {
          attachmentPathsToRemove.push(...res.attachment_paths)
        }
        if (purgedIds.length > 0) {
          const localRes = await this.purgeTransactionsLocally(purgedIds)
          localPurgedCount += localRes.processedCount
          await cleanLocalOutboxForIds(purgedIds)
        }
        onProgress?.({
          processed: Math.max(serverPurgedCount, localPurgedCount),
          total: Math.max(initialLocalTotal, serverPurgedCount + remainingServerDeleted),
        })
      }

      // Also clear any purely local-only deleted transactions that never had server rows
      const remLocal = await this.emptyTrashLocally({
        ...(signal ? { signal } : {}),
      })
      localPurgedCount += remLocal.processedCount
    } else {
      let targetIds = Array.from(new Set(ids)).filter(Boolean)
      if (selectAllMatching) {
        targetIds = (
          (await db.transactions
            .where('deletedAt')
            .above('')
            .primaryKeys()) as string[]
        ).filter((txId) => !excludedIds?.has(txId))
      }

      const CHUNK = 500
      for (let i = 0; i < targetIds.length; i += CHUNK) {
        if (signal?.aborted) {
          return {
            serverPurgedCount,
            localPurgedCount,
            remainingServerDeleted,
            cancelled: true,
          }
        }
        const chunkIds = targetIds.slice(i, i + CHUNK)
        const res = await callServerPurge(chunkIds)
        serverPurgedCount += Number(res.purged_count ?? 0)
        remainingServerDeleted = Number(res.remaining_deleted ?? 0)
        if (Array.isArray(res.attachment_paths)) {
          attachmentPathsToRemove.push(...res.attachment_paths)
        }
        const localRes = await this.purgeTransactionsLocally(chunkIds)
        localPurgedCount += localRes.processedCount
        await cleanLocalOutboxForIds(chunkIds)
        onProgress?.({ processed: Math.min(i + chunkIds.length, targetIds.length), total: targetIds.length })
      }
    }

    if (attachmentPathsToRemove.length > 0) {
      try {
        await supabase.storage.from('receipts').remove(attachmentPathsToRemove)
      } catch {
        // Best-effort Storage object cleanup; DB tombstones & metadata are already purged.
      }
    }

    return {
      serverPurgedCount,
      localPurgedCount,
      remainingServerDeleted,
      cancelled: false,
    }
  },

  async purgeExpiredDeletedTransactions(retentionDays = 90, now = new Date()): Promise<number> {
    const cutoffIso = new Date(now.getTime() - retentionDays * 86_400_000).toISOString()
    // Read ONLY up to a capped number of primary keys cleanly via the deletedAt index
    const candidateIds = (await db.transactions
      .where('deletedAt')
      .between('', cutoffIso, false, true)
      .limit(TRASH_CLEANUP_CAP_PER_RUN * 2)
      .primaryKeys()) as string[]

    if (candidateIds.length === 0) return 0

    // Query pending outbox ONLY for those candidate IDs using the [table+rowId] compound index
    const pendingEntries = await db.outbox
      .where('[table+rowId]')
      .anyOf(candidateIds.map((id) => ['transactions', id]))
      .toArray()
    const pendingRowIds = new Set(pendingEntries.map((entry) => entry.rowId))

    const eligibleIds = candidateIds
      .filter((id) => !pendingRowIds.has(id))
      .slice(0, TRASH_CLEANUP_CAP_PER_RUN)

    if (eligibleIds.length === 0) return 0
    const res = await this.purgeTransactionsLocally(eligibleIds)
    return res.processedCount
  },

  async runDailyTrashCleanupIfDue(
    retentionDays = 90,
    now = new Date(),
    isSyncBusy?: () => boolean,
  ): Promise<number> {
    if (isSyncBusy?.()) return 0
    const kvKey = 'trashCleanupLastRunAt'
    const lastRun = await db.kv.get(kvKey)
    if (typeof lastRun?.value === 'string') {
      const lastTs = Date.parse(lastRun.value)
      if (Number.isFinite(lastTs) && now.getTime() - lastTs < 86_400_000) {
        return 0
      }
    }
    const purged = await this.purgeExpiredDeletedTransactions(retentionDays, now)
    // Only mark today complete once fewer than a full capped batch was purged;
    // if capped at 500, remaining backlog can resume on the next idle launch.
    if (purged < TRASH_CLEANUP_CAP_PER_RUN) {
      await db.kv.put({ key: kvKey, value: now.toISOString() })
    }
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

  /**
   * Deletes imported/duplicate transactions safely:
   * - Unsynced offline imports (`serverSeq === null` with pending `'upsert'` in outbox) are
   *   hard-deleted locally and removed from outbox so they create 0 tombstones in Trash/cloud.
   * - Already-synced imports are soft-deleted and queued for server propagation.
   */
  async smartDeleteImportedTransactions(ids: string[]): Promise<number> {
    const uniqueIds = Array.from(new Set(ids)).filter(Boolean)
    if (uniqueIds.length === 0) return 0

    let deletedCount = 0
    const CHUNK = 500
    for (let i = 0; i < uniqueIds.length; i += CHUNK) {
      const chunk = uniqueIds.slice(i, i + CHUNK)
      const isLast = i + CHUNK >= uniqueIds.length
      const { hardDeletedIds, softDeletedIds } = await smartDeleteBatchWithOutbox(
        db.transactions,
        'transactions',
        chunk,
        !isLast,
      )
      deletedCount += hardDeletedIds.length + softDeletedIds.length

      if (hardDeletedIds.length > 0) {
        await db.transaction(
          'rw',
          [db.transactionTags, db.transactionSplits, db.attachments, db.pendingUploads, db.outbox],
          async () => {
            const [tagCount, splitCount, attCount] = await Promise.all([
              db.transactionTags.count(),
              db.transactionSplits.count(),
              db.attachments.count(),
            ])

            if (tagCount > 0) {
              const tagIds = (await db.transactionTags
                .where('transactionId')
                .anyOf(hardDeletedIds)
                .primaryKeys()) as string[]
              if (tagIds.length > 0) {
                await db.transactionTags.bulkDelete(tagIds)
                const tagOutbox = await db.outbox
                  .where('[table+rowId]')
                  .anyOf(tagIds.map((rid) => ['transaction_tags', rid] as ['transaction_tags', string]))
                  .primaryKeys()
                if (tagOutbox.length > 0) await db.outbox.bulkDelete(tagOutbox)
              }
            }

            if (splitCount > 0) {
              const splitIds = (await db.transactionSplits
                .where('transactionId')
                .anyOf(hardDeletedIds)
                .primaryKeys()) as string[]
              if (splitIds.length > 0) {
                await db.transactionSplits.bulkDelete(splitIds)
                const splitOutbox = await db.outbox
                  .where('[table+rowId]')
                  .anyOf(splitIds.map((rid) => ['transaction_splits', rid] as ['transaction_splits', string]))
                  .primaryKeys()
                if (splitOutbox.length > 0) await db.outbox.bulkDelete(splitOutbox)
              }
            }

            if (attCount > 0) {
              const attIds = (await db.attachments
                .where('transactionId')
                .anyOf(hardDeletedIds)
                .primaryKeys()) as string[]
              if (attIds.length > 0) {
                await db.pendingUploads.where('attachmentId').anyOf(attIds).delete()
                await db.attachments.bulkDelete(attIds)
              }
            }
          },
        )
      }

      if (softDeletedIds.length > 0) {
        const activeSplits = await db.transactionSplits
          .where('transactionId')
          .anyOf(softDeletedIds)
          .filter((s) => !s.deletedAt)
          .toArray()
        for (const split of activeSplits) {
          await softDeleteWithOutbox(db.transactionSplits, 'transaction_splits', split.id)
        }
      }
    }

    return deletedCount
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
