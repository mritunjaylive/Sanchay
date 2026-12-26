import { beforeEach, describe, expect, it, vi } from 'vitest'
import 'fake-indexeddb/auto'
import { db } from '../db'
import { personRepo } from '../repositories/personRepo'
import { personEntryRepo } from '../repositories/personEntryRepo'
import { transactionRepo } from '../repositories/transactionRepo'
import { TABLES } from '@sanchay/shared'
import { collectFullBackupPayload, restoreBackupPayload } from '../../lib/backup'
import { syncEngine } from '../../features/sync/services/syncEngine'

vi.mock('../../lib/supabase', () => ({
  supabase: {
    auth: {
      getSession: vi.fn().mockResolvedValue({ data: { session: null } }),
    },
    rpc: vi.fn(),
  },
}))

const USER_ID = '11111111-1111-4111-8111-111111111111'

describe('personEntryRepo, personRepo cascade, sync & backup', () => {
  beforeEach(async () => {
    await db.wipeAll()
  })

  it('creates, updates, soft-deletes, bulk-creates, and undoes batches with outbox rows', async () => {
    const person = await personRepo.create({
      userId: USER_ID,
      name: 'Rahul',
      phone: null,
      note: null,
    })

    const created = await personEntryRepo.create({
      userId: USER_ID,
      personId: person.id,
      direction: 'gave',
      amountMinor: 20000,
      occurredOn: '2026-12-01',
      occurredTime: '10:00',
      note: 'Older due',
    })
    expect(created.source).toBe('manual')
    expect((await personEntryRepo.getByPerson(person.id)).map((e) => e.id)).toEqual([created.id])

    const updated = await personEntryRepo.update(created.id, { amountMinor: 25000, note: 'Adjusted' })
    expect(updated.version).toBe(2)
    expect(updated.amountMinor).toBe(25000)

    await personEntryRepo.delete(created.id)
    expect(await personEntryRepo.getByPerson(person.id)).toHaveLength(0)

    const outboxAfterDelete = await db.outbox
      .where('[table+rowId]')
      .equals(['person_entries', created.id])
      .first()
    expect(outboxAfterDelete?.op).toBe('delete')

    const batchId = '22222222-2222-4222-8222-222222222222'
    const batch = await personEntryRepo.bulkCreate([
      {
        userId: USER_ID,
        personId: person.id,
        direction: 'got',
        amountMinor: 5000,
        occurredOn: '2026-12-02',
        occurredTime: null,
        note: 'Batch 1',
        source: 'import',
        importKey: 'k1',
        importBatchId: batchId,
      },
      {
        userId: USER_ID,
        personId: person.id,
        direction: 'gave',
        amountMinor: 10000,
        occurredOn: '2026-12-03',
        occurredTime: null,
        note: 'Batch 2',
        source: 'import',
        importKey: 'k2',
        importBatchId: batchId,
      },
    ])
    expect(batch).toHaveLength(2)
    expect(await personEntryRepo.getAll()).toHaveLength(2)

    const deletedCount = await personEntryRepo.deleteByImportBatch(batchId)
    expect(deletedCount).toBe(2)
    expect(await personEntryRepo.getAll()).toHaveLength(0)
  })

  it('cascades personRepo.delete() to personEntries while preserving linked transactions', async () => {
    const person = await personRepo.create({
      userId: USER_ID,
      name: 'Priya',
      phone: null,
      note: null,
    })
    const entry = await personEntryRepo.create({
      userId: USER_ID,
      personId: person.id,
      direction: 'gave',
      amountMinor: 50000,
      occurredOn: '2026-12-01',
      occurredTime: null,
      note: 'Cash due',
    })
    const tx = await transactionRepo.create({
      userId: USER_ID,
      type: 'expense',
      accountId: '33333333-3333-4333-8333-333333333333',
      toAccountId: null,
      amountMinor: 10000,
      toAmountMinor: null,
      baseAmountMinor: 10000,
      fxRate: '1',
      occurredOn: '2026-12-02',
      occurredTime: null,
      categoryId: null,
      payee: 'Priya',
      note: null,
      paymentMethod: null,
      adjustmentSign: null,
      recurringRuleId: null,
      recurringOccurrenceDate: null,
      personId: person.id,
      iouDirection: 'lent',
      source: 'manual',
    })

    await personRepo.delete(person.id)

    expect((await db.people.get(person.id))?.deletedAt).toBeTruthy()
    expect((await db.personEntries.get(entry.id))?.deletedAt).toBeTruthy()
    expect((await db.transactions.get(tx.id))?.deletedAt).toBeNull()

    const entryOutbox = await db.outbox
      .where('[table+rowId]')
      .equals(['person_entries', entry.id])
      .first()
    expect(entryOutbox?.op).toBe('delete')
  })

  it('orders people before person_entries in TABLES and pulls person_entries into db.personEntries', async () => {
    expect(TABLES.indexOf('people')).toBeLessThan(TABLES.indexOf('person_entries'))

    const serverEntry = {
      id: '44444444-4444-4444-8444-444444444444',
      user_id: USER_ID,
      person_id: '55555555-5555-4555-8555-555555555555',
      direction: 'got',
      amount_minor: 30000,
      occurred_on: '2026-12-05',
      occurred_time: '12:00',
      note: 'Synced from cloud',
      source: 'manual',
      import_key: null,
      import_batch_id: null,
      created_at: '2026-12-05T12:00:00.000Z',
      updated_at: '2026-12-05T12:00:00.000Z',
      deleted_at: null,
      server_seq: 42,
      version: 1,
    }

    await (
      syncEngine as unknown as {
        applyPulledRows: (table: string, rows: Array<Record<string, unknown>>) => Promise<void>
      }
    ).applyPulledRows('person_entries', [serverEntry])

    const stored = await db.personEntries.get(serverEntry.id)
    expect(stored).toBeDefined()
    expect(stored?.personId).toBe(serverEntry.person_id)
    expect(stored?.amountMinor).toBe(30000)
    expect(stored?.direction).toBe('got')
    expect(stored?.serverSeq).toBe(42)
  })

  it('round-trips personEntries through backup and restores legacy backups without personEntries', async () => {
    const person = await personRepo.create({
      userId: USER_ID,
      name: 'Amit',
      phone: null,
      note: null,
    })
    await personEntryRepo.create({
      userId: USER_ID,
      personId: person.id,
      direction: 'gave',
      amountMinor: 15000,
      occurredOn: '2026-12-01',
      occurredTime: null,
      note: 'Old loan',
    })

    const payload = await collectFullBackupPayload()
    expect(payload.personEntries).toHaveLength(1)

    await db.wipeAll()
    const summary = await restoreBackupPayload(payload, USER_ID)
    expect(summary.totalRows).toBeGreaterThanOrEqual(2)
    expect(await personEntryRepo.getAll()).toHaveLength(1)

    // Legacy backup omitting personEntries must still restore cleanly
    const legacyPayload = { ...payload }
    delete legacyPayload.personEntries
    await db.wipeAll()
    await restoreBackupPayload(legacyPayload, USER_ID)
    expect(await personRepo.getAll()).toHaveLength(1)
    expect(await personEntryRepo.getAll()).toHaveLength(0)
  })
})
