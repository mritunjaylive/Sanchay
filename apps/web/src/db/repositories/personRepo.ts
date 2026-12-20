/**
 * db/repositories/personRepo.ts — People / IOU Ledger counterparty repository.
 * All writes go through outboxHelper so changes sync across devices.
 */
import { db } from '../db'
import { notifyOutboxWrite, softDeleteWithOutbox, upsertWithOutbox } from '../outboxHelper'
import { toServer } from '../mapper'
import { uuidv7 } from '../../lib/ids'
import type { Person } from '@sanchay/shared'

export const personRepo = {
  async getAll(): Promise<Person[]> {
    return db.people.filter((p) => !p.deletedAt).sortBy('name')
  },

  async getById(id: string): Promise<Person | undefined> {
    return db.people.get(id)
  },

  async create(
    data: Omit<Person, 'id' | 'createdAt' | 'updatedAt' | 'deletedAt' | 'serverSeq' | 'version'>,
  ): Promise<Person> {
    const now = new Date().toISOString()
    const person: Person = {
      ...data,
      id: uuidv7(),
      createdAt: now,
      updatedAt: now,
      deletedAt: null,
      serverSeq: null,
      version: 1,
    }
    await upsertWithOutbox(db.people, 'people', person)
    return person
  },

  async update(
    id: string,
    patch: Partial<Omit<Person, 'id' | 'userId' | 'createdAt' | 'serverSeq'>>,
  ): Promise<Person> {
    const existing = await db.people.get(id)
    if (!existing) throw new Error(`Person not found: ${id}`)
    const updated: Person = {
      ...existing,
      ...patch,
      updatedAt: new Date().toISOString(),
      version: (existing.version ?? 1) + 1,
    }
    await upsertWithOutbox(db.people, 'people', updated)
    return updated
  },

  async delete(id: string): Promise<void> {
    let changed = false
    await db.transaction('rw', [db.people, db.personEntries, db.outbox], async () => {
      const existing = await db.people.get(id)
      if (!existing) return
      const entries = await db.personEntries
        .where('personId')
        .equals(id)
        .filter((e) => !e.deletedAt)
        .toArray()

      const now = new Date().toISOString()
      for (const entry of entries) {
        const deletedEntry = {
          ...entry,
          deletedAt: now,
          updatedAt: now,
          version: (entry.version ?? 1) + 1,
        }
        await db.personEntries.put(deletedEntry)
        const existingOutbox = await db.outbox
          .where('[table+rowId]')
          .equals(['person_entries', entry.id])
          .first()
        const snapshot = toServer(deletedEntry as unknown as Record<string, unknown>)
        if (existingOutbox?.id) {
          await db.outbox.update(existingOutbox.id, {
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
            table: 'person_entries',
            rowId: entry.id,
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
      }

      await softDeleteWithOutbox(db.people, 'people', id)
      changed = true
    })
    if (changed) notifyOutboxWrite()
  },
}
