/**
 * db/outboxHelper.ts — Atomic write helper for Dexie and outbox.
 *
 * Rule: Every write goes through a repository that updates the table
 * and the outbox in ONE Dexie transaction.
 * Multiple writes to the same (table, rowId) coalesce into the latest snapshot.
 *
 * @see Sanchay_spec.md section 9.2
 */

import { db } from './db'
import { toServer } from './mapper'
import type { TableName } from '@sanchay/shared'
import type { Table } from 'dexie'

export interface SyncableEntity {
  id: string
  userId: string
  createdAt: string
  updatedAt: string
  deletedAt: string | null
  serverSeq: number | null
  version: number
}

type OutboxWriteListener = () => void
let _onOutboxWrite: OutboxWriteListener | null = null

/**
 * Registers a listener invoked after any repository commits an outbox write.
 * Avoids circular imports between db/ and features/sync/.
 */
export function registerOutboxWriteListener(listener: OutboxWriteListener | null): void {
  _onOutboxWrite = listener
}

export function notifyOutboxWrite(): void {
  _onOutboxWrite?.()
}

function buildOutboxSnapshot(
  serverTableName: TableName,
  item: SyncableEntity,
): Record<string, unknown> {
  const snapshot = toServer(item as unknown as Record<string, unknown>)
  // Username columns are strictly server-managed via claim_or_change_username /
  // admin_assign_username; never include them in client push snapshots.
  if (serverTableName === 'profiles') {
    delete snapshot['username']
    delete snapshot['username_changed_at']
  }
  return snapshot
}

/**
 * Atomically writes (upserts) a record into a Dexie table and records/coalesces
 * an outbox entry in the same transaction.
 */
export async function upsertWithOutbox<T extends SyncableEntity>(
  table: Table<T>,
  serverTableName: TableName,
  item: T,
): Promise<void> {
  const snapshot = buildOutboxSnapshot(serverTableName, item)
  const updatedAt = item.updatedAt || new Date().toISOString()

  await db.transaction('rw', [table, db.outbox], async () => {
    await table.put(item)

    // Coalesce: O(1) lookup via [table+rowId] compound index
    const existing = await db.outbox
      .where('[table+rowId]')
      .equals([serverTableName, item.id])
      .first()

    if (existing?.id) {
      await db.outbox.update(existing.id, {
        op: item.deletedAt ? 'delete' : 'upsert',
        snapshot,
        updatedAt,
        attempt: 0,
        attempts: 0,
        lastError: null,
        status: 'pending',
      })
    } else {
      await db.outbox.add({
        table: serverTableName,
        rowId: item.id,
        op: item.deletedAt ? 'delete' : 'upsert',
        snapshot,
        updatedAt,
        attempt: 0,
        attempts: 0,
        lastError: null,
        lastAttemptAt: null,
        status: 'pending',
      })
    }
  })

  _onOutboxWrite?.()
}

/**
 * Atomically soft-deletes a record: sets deletedAt = now(), increments version,
 * updates updatedAt, and records an outbox entry.
 */
export async function softDeleteWithOutbox<T extends SyncableEntity>(
  table: Table<T>,
  serverTableName: TableName,
  id: string,
  options?: { cancelPendingCreateIfUnsynced?: boolean },
): Promise<void> {
  let modified = false
  const cancelUnsynced = options?.cancelPendingCreateIfUnsynced ?? false

  await db.transaction('rw', [table, db.outbox], async () => {
    const existing = await table.get(id as unknown as string)
    if (!existing) return

    const now = new Date().toISOString()
    const updated: T = {
      ...existing,
      deletedAt: now,
      updatedAt: now,
      version: (existing.version ?? 1) + 1,
    }
    const snapshot = toServer(updated as unknown as Record<string, unknown>)

    await table.put(updated)

    const outboxEntry = await db.outbox
      .where('[table+rowId]')
      .equals([serverTableName, updated.id])
      .first()

    if (cancelUnsynced && existing.serverSeq === null && outboxEntry?.op === 'upsert' && outboxEntry.id) {
      // Created offline and never uploaded: keep local soft-delete for Trash/Undo recovery,
      // and cancel the pending create outbox entry instead of pushing a pointless tombstone.
      await db.outbox.delete(outboxEntry.id)
    } else if (outboxEntry?.id) {
      await db.outbox.update(outboxEntry.id, {
        op: 'delete',
        snapshot,
        updatedAt: now,
        attempt: 0,
        attempts: 0,
        lastError: null,
        status: 'pending',
      })
    } else {
      await db.outbox.add({
        table: serverTableName,
        rowId: updated.id,
        op: 'delete',
        snapshot,
        updatedAt: now,
        attempt: 0,
        attempts: 0,
        lastError: null,
        lastAttemptAt: null,
        status: 'pending',
      })
    }
    modified = true
  })

  if (modified) {
    _onOutboxWrite?.()
  }
}

/**
 * Atomically upserts a batch of records into Dexie and records/coalesces their outbox
 * entries inside a single transaction (20-50x faster than sequential per-row writes).
 */
export async function bulkUpsertWithOutbox<T extends SyncableEntity>(
  table: Table<T>,
  serverTableName: TableName,
  items: T[],
  suppressNotify = false,
): Promise<void> {
  if (items.length === 0) return

  const nowIso = new Date().toISOString()

  await db.transaction('rw', [table, db.outbox], async () => {
    await table.bulkPut(items)

    const keyPairs = items.map((item) => [serverTableName, item.id] as [TableName, string])
    const existingRows = await db.outbox.where('[table+rowId]').anyOf(keyPairs).toArray()

    const existingByRowId = new Map(existingRows.map((e) => [e.rowId, e]))
    const toAdd: Array<{
      table: TableName
      rowId: string
      op: 'upsert' | 'delete'
      snapshot: Record<string, unknown>
      updatedAt: string
      attempt: number
      attempts: number
      lastError: null
      lastAttemptAt: null
      status: 'pending'
    }> = []

    for (const item of items) {
      const snapshot = toServer(item as unknown as Record<string, unknown>)
      const updatedAt = item.updatedAt || nowIso
      const op: 'upsert' | 'delete' = item.deletedAt ? 'delete' : 'upsert'
      const existing = existingByRowId.get(item.id)

      if (existing?.id) {
        await db.outbox.update(existing.id, {
          op,
          snapshot,
          updatedAt,
          attempt: 0,
          attempts: 0,
          lastError: null,
          status: 'pending',
        })
      } else {
        toAdd.push({
          table: serverTableName,
          rowId: item.id,
          op,
          snapshot,
          updatedAt,
          attempt: 0,
          attempts: 0,
          lastError: null,
          lastAttemptAt: null,
          status: 'pending',
        })
      }
    }

    if (toAdd.length > 0) {
      await db.outbox.bulkAdd(toAdd)
    }
  })

  if (!suppressNotify) {
    _onOutboxWrite?.()
  }
}

/**
 * Atomically soft-deletes a batch of records in Dexie and queues their delete tombstones.
 */
export async function bulkSoftDeleteWithOutbox<T extends SyncableEntity>(
  table: Table<T>,
  serverTableName: TableName,
  ids: string[],
  suppressNotify = false,
): Promise<number> {
  if (ids.length === 0) return 0
  const fetched = await table.bulkGet(ids as unknown as string[])
  const now = new Date().toISOString()

  const tombstones: T[] = []
  for (const row of fetched) {
    if (!row || row.deletedAt) continue
    tombstones.push({
      ...row,
      deletedAt: now,
      updatedAt: now,
      version: (row.version ?? 1) + 1,
    })
  }

  if (tombstones.length === 0) return 0
  await bulkUpsertWithOutbox(table, serverTableName, tombstones, suppressNotify)
  return tombstones.length
}

/**
 * Deletes a batch of records safely without generating server tombstones for
 * unsynced creations (`serverSeq === null && pending 'upsert'` in outbox):
 * - Unsynced creations are hard-deleted locally and their pending outbox entries removed.
 * - Already-synced records are soft-deleted and queued as `'delete'` tombstones.
 */
export async function smartDeleteBatchWithOutbox<T extends SyncableEntity>(
  table: Table<T>,
  serverTableName: TableName,
  ids: string[],
  suppressNotify = false,
): Promise<{ hardDeletedIds: string[]; softDeletedIds: string[] }> {
  if (ids.length === 0) return { hardDeletedIds: [], softDeletedIds: [] }

  const uniqueIds = Array.from(new Set(ids)).filter(Boolean)
  const hardDeletedIds: string[] = []
  const softDeletedItems: T[] = []
  const softDeletedIds: string[] = []
  const outboxIdsToDelete: number[] = []
  const now = new Date().toISOString()

  await db.transaction('rw', [table, db.outbox], async () => {
    const idSet = new Set(uniqueIds)
    const fetched = await table.bulkGet(uniqueIds as unknown as string[])
    const existingOutbox =
      uniqueIds.length <= 32
        ? await db.outbox
            .where('[table+rowId]')
            .anyOf(uniqueIds.map((rowId) => [serverTableName, rowId] as [TableName, string]))
            .toArray()
        : (await db.outbox.where('table').equals(serverTableName).toArray()).filter((e) =>
            idSet.has(e.rowId),
          )
    const outboxByRowId = new Map(existingOutbox.map((e) => [e.rowId, e]))

    for (const row of fetched) {
      if (!row || row.deletedAt) continue
      const outboxEntry = outboxByRowId.get(row.id)
      if (row.serverSeq === null && outboxEntry?.op === 'upsert' && outboxEntry.id !== undefined) {
        hardDeletedIds.push(row.id)
        outboxIdsToDelete.push(outboxEntry.id)
      } else {
        softDeletedIds.push(row.id)
        softDeletedItems.push({
          ...row,
          deletedAt: now,
          updatedAt: now,
          version: (row.version ?? 1) + 1,
        })
      }
    }

    if (outboxIdsToDelete.length > 0) {
      await db.outbox.bulkDelete(outboxIdsToDelete)
    }
    if (hardDeletedIds.length > 0) {
      await table.bulkDelete(hardDeletedIds as unknown as string[])
    }
  })

  if (softDeletedItems.length > 0) {
    await bulkUpsertWithOutbox(table, serverTableName, softDeletedItems, suppressNotify)
  } else if (!suppressNotify && outboxIdsToDelete.length > 0) {
    _onOutboxWrite?.()
  }

  return { hardDeletedIds, softDeletedIds }
}
