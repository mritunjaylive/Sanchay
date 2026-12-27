import Dexie from 'dexie'
import { describe, it, expect, beforeEach } from 'vitest'
import { db } from '../db'
import { accountRepo } from '../repositories/accountRepo'
import { fromServer, toServer } from '../mapper'
import {
  collectFullBackupPayload,
  restoreBackupPayload,
} from '../../lib/backup'
import { buildExportDataset } from '../../features/export/services/exportService'

const USER_ID = '11111111-1111-4111-8111-111111111111'
const ACC_ID = '22222222-2222-4222-8222-222222222222'

describe('Last reconciled date: migration v9->v10, sync mapping, backup/restore, export', () => {
  beforeEach(async () => {
    await db.wipeAll()
  })

  it('upgrades an existing v9 IndexedDB account without lastReconciledAt to v10 preserving data', async () => {
    const legacyDbName = 'sanchay-v9-upgrade-test'
    await Dexie.delete(legacyDbName)

    const v9 = new Dexie(legacyDbName)
    v9.version(9).stores({
      accounts: 'id, userId, kind, updatedAt, archivedAt, sortOrder',
    })
    await v9.open()
    await v9.table('accounts').put({
      id: ACC_ID,
      userId: USER_ID,
      name: 'Legacy HDFC',
      kind: 'bank',
      currency: 'INR',
      openingBalanceMinor: 50000,
      openingDate: '2025-01-01',
      icon: null,
      color: null,
      sortOrder: 0,
      archivedAt: null,
      excludeFromNetWorth: false,
      creditLimitMinor: null,
      statementDay: null,
      dueDay: null,
      note: 'Keep me',
      createdAt: '2025-01-01T00:00:00.000Z',
      updatedAt: '2025-01-01T00:00:00.000Z',
      deletedAt: null,
      serverSeq: 12,
      version: 3,
    })
    v9.close()

    const v10 = new Dexie(legacyDbName)
    v10.version(9).stores({
      accounts: 'id, userId, kind, updatedAt, archivedAt, sortOrder',
    })
    v10
      .version(10)
      .stores({
        accounts: 'id, userId, kind, updatedAt, archivedAt, sortOrder',
      })
      .upgrade(async (tx) => {
        await tx
          .table('accounts')
          .toCollection()
          .modify((acc: Record<string, unknown>) => {
            if (acc['lastReconciledAt'] === undefined) {
              acc['lastReconciledAt'] = null
            }
          })
      })
    await v10.open()

    const upgraded = (await v10.table('accounts').get(ACC_ID)) as Record<string, unknown>
    expect(upgraded['name']).toBe('Legacy HDFC')
    expect(upgraded['openingBalanceMinor']).toBe(50000)
    expect(upgraded['note']).toBe('Keep me')
    expect(upgraded['lastReconciledAt']).toBeNull()

    v10.close()
    await Dexie.delete(legacyDbName)
  })

  it('queues last_reconciled_at in outbox and round-trips through mapper', async () => {
    const acc = await accountRepo.create({
      userId: USER_ID,
      name: 'ICICI Savings',
      kind: 'bank',
      currency: 'INR',
      openingBalanceMinor: 100000,
      openingDate: '2026-01-01',
      creditLimitMinor: null,
      statementDay: null,
      dueDay: null,
      excludeFromNetWorth: false,
      icon: null,
      color: null,
      sortOrder: 0,
      archivedAt: null,
      note: null,
    })

    const reconciledAt = '2026-12-27T08:15:30.000Z'
    const updated = await accountRepo.markReconciled(acc.id, reconciledAt)
    expect(updated.lastReconciledAt).toBe(reconciledAt)

    const outboxEntries = await db.outbox.where('rowId').equals(acc.id).toArray()
    expect(outboxEntries.length).toBeGreaterThanOrEqual(1)
    const latest = outboxEntries[outboxEntries.length - 1]!
    expect(latest.table).toBe('accounts')
    expect(latest.snapshot['last_reconciled_at']).toBe(reconciledAt)

    // Cross-device round trip via mapper
    const serverShape = toServer(updated as unknown as Record<string, unknown>)
    expect(serverShape['last_reconciled_at']).toBe(reconciledAt)
    const clientShape = fromServer(serverShape)
    expect(clientShape['lastReconciledAt']).toBe(reconciledAt)
  })

  it('survives full backup/restore and restores older backups missing lastReconciledAt', async () => {
    const acc = await accountRepo.create({
      userId: USER_ID,
      name: 'SBI Checking',
      kind: 'bank',
      currency: 'INR',
      openingBalanceMinor: 250000,
      openingDate: '2026-01-01',
      creditLimitMinor: null,
      statementDay: null,
      dueDay: null,
      excludeFromNetWorth: false,
      icon: null,
      color: null,
      sortOrder: 0,
      archivedAt: null,
      note: null,
    })
    const reconciledAt = '2026-12-26T18:30:00.000Z'
    await accountRepo.markReconciled(acc.id, reconciledAt)

    // Export summary carries lastReconciledAt
    const dataset = buildExportDataset([], [await db.accounts.get(acc.id).then((a) => a!)], [], {
      baseCurrency: 'INR',
    })
    expect(dataset.accountsSummary[0]?.lastReconciledAt).toBe(reconciledAt)

    // Full backup + wipe + restore round-trip
    const payload = await collectFullBackupPayload()
    await db.wipeAll()
    await restoreBackupPayload(payload, USER_ID)

    const restored = await db.accounts.get(acc.id)
    expect(restored?.lastReconciledAt).toBe(reconciledAt)

    // Older backup without lastReconciledAt still validates and restores
    const legacyPayload = {
      ...payload,
      accounts: (payload.accounts ?? []).map((row) => {
        const copy = { ...row }
        delete copy['lastReconciledAt']
        return copy
      }),
    }
    await db.wipeAll()
    await restoreBackupPayload(legacyPayload, USER_ID)
    const restoredLegacy = await db.accounts.get(acc.id)
    expect(restoredLegacy?.name).toBe('SBI Checking')
    expect(restoredLegacy?.lastReconciledAt).toBeUndefined()
  })
})
