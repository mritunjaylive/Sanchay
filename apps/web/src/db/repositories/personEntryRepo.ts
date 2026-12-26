/**
 * db/repositories/personEntryRepo.ts — Account-less IOU entries repository.
 * All writes go through outboxHelper so changes sync across devices.
 */
import { db } from '../db'
import {
  bulkSoftDeleteWithOutbox,
  bulkUpsertWithOutbox,
  softDeleteWithOutbox,
  upsertWithOutbox,
} from '../outboxHelper'
import { uuidv7 } from '../../lib/ids'
import type { PersonEntry } from '@sanchay/shared'

export type NewPersonEntryInput = Omit<
  PersonEntry,
  | 'id'
  | 'createdAt'
  | 'updatedAt'
  | 'deletedAt'
  | 'serverSeq'
  | 'version'
  | 'source'
  | 'importKey'
  | 'importBatchId'
> & {
  source?: PersonEntry['source']
  importKey?: string | null
  importBatchId?: string | null
}

function compareChronological(a: PersonEntry, b: PersonEntry): number {
  return (
    a.occurredOn.localeCompare(b.occurredOn) ||
    (a.occurredTime ?? '').localeCompare(b.occurredTime ?? '') ||
    a.createdAt.localeCompare(b.createdAt)
  )
}

export const personEntryRepo = {
  async getAll(): Promise<PersonEntry[]> {
    const rows = await db.personEntries.filter((e) => !e.deletedAt).toArray()
    return rows.sort(compareChronological)
  },

  async getByPerson(personId: string): Promise<PersonEntry[]> {
    const rows = await db.personEntries
      .where('personId')
      .equals(personId)
      .filter((e) => !e.deletedAt)
      .toArray()
    return rows.sort(compareChronological)
  },

  async getById(id: string): Promise<PersonEntry | undefined> {
    return db.personEntries.get(id)
  },

  async create(data: NewPersonEntryInput): Promise<PersonEntry> {
    const now = new Date().toISOString()
    const entry: PersonEntry = {
      userId: data.userId,
      personId: data.personId,
      direction: data.direction,
      amountMinor: data.amountMinor,
      occurredOn: data.occurredOn,
      occurredTime: data.occurredTime ?? null,
      note: data.note ?? null,
      source: data.source ?? 'manual',
      importKey: data.importKey ?? null,
      importBatchId: data.importBatchId ?? null,
      id: uuidv7(),
      createdAt: now,
      updatedAt: now,
      deletedAt: null,
      serverSeq: null,
      version: 1,
    }
    await upsertWithOutbox(db.personEntries, 'person_entries', entry)
    return entry
  },

  async update(
    id: string,
    patch: Partial<Omit<PersonEntry, 'id' | 'userId' | 'createdAt' | 'serverSeq'>>,
  ): Promise<PersonEntry> {
    const existing = await db.personEntries.get(id)
    if (!existing) throw new Error(`Person entry not found: ${id}`)
    const updated: PersonEntry = {
      ...existing,
      ...patch,
      updatedAt: new Date().toISOString(),
      version: (existing.version ?? 1) + 1,
    }
    await upsertWithOutbox(db.personEntries, 'person_entries', updated)
    return updated
  },

  async delete(id: string): Promise<void> {
    await softDeleteWithOutbox(db.personEntries, 'person_entries', id)
  },

  async bulkCreate(rows: NewPersonEntryInput[], suppressNotify = false): Promise<PersonEntry[]> {
    if (rows.length === 0) return []
    const now = new Date().toISOString()
    const entries: PersonEntry[] = rows.map((data) => ({
      userId: data.userId,
      personId: data.personId,
      direction: data.direction,
      amountMinor: data.amountMinor,
      occurredOn: data.occurredOn,
      occurredTime: data.occurredTime ?? null,
      note: data.note ?? null,
      source: data.source ?? 'manual',
      importKey: data.importKey ?? null,
      importBatchId: data.importBatchId ?? null,
      id: uuidv7(),
      createdAt: now,
      updatedAt: now,
      deletedAt: null,
      serverSeq: null,
      version: 1,
    }))
    await bulkUpsertWithOutbox(db.personEntries, 'person_entries', entries, suppressNotify)
    return entries
  },

  async deleteByImportBatch(batchId: string): Promise<number> {
    const rows = await db.personEntries
      .where('importBatchId')
      .equals(batchId)
      .filter((e) => !e.deletedAt)
      .toArray()
    if (rows.length === 0) return 0
    return bulkSoftDeleteWithOutbox(
      db.personEntries,
      'person_entries',
      rows.map((r) => r.id),
    )
  },
}
