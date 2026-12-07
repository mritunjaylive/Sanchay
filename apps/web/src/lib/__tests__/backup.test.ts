import { describe, it, expect, beforeEach } from 'vitest'
import { db } from '../../db/db'
import {
  collectFullBackupPayload,
  parseJsonBackup,
  summarizeBackupPayload,
  restoreBackupPayload,
  type SanchayBackupPayload,
} from '../backup'

describe('lib/backup (JSON validate, summarize & Dexie+outbox restore)', () => {
  beforeEach(async () => {
    await db.accounts.clear()
    await db.categories.clear()
    await db.transactions.clear()
    await db.attachments.clear()
    await db.pendingUploads.clear()
    await db.outbox.clear()
  })

  it('rejects malformed JSON backup structures', () => {
    expect(() => parseJsonBackup('{"foo": 1}')).toThrow(/not a valid Sanchay JSON backup/i)
  })

  it('summarizes and restores backup rows into Dexie and enqueues outbox entries', async () => {
    const sample: SanchayBackupPayload = {
      format: 'sanchay-backup',
      exportedAt: '2026-12-01T10:00:00Z',
      version: 2,
      accounts: [
        {
          id: '11111111-1111-4111-8111-111111111111',
          userId: 'u-old',
          name: 'HDFC Bank',
          kind: 'bank',
          currency: 'INR',
          openingBalanceMinor: 50000,
          openingBilledMinor: 0,
          openingDate: '2026-01-01',
          icon: null,
          color: null,
          sortOrder: 0,
          archivedAt: null,
          excludeFromNetWorth: false,
          creditLimitMinor: null,
          statementDay: null,
          dueDay: null,
          note: null,
        },
      ],
      transactions: [
        {
          id: '22222222-2222-4222-8222-222222222222',
          userId: 'u-old',
          type: 'expense',
          accountId: '11111111-1111-4111-8111-111111111111',
          toAccountId: null,
          amountMinor: 12000,
          toAmountMinor: null,
          baseAmountMinor: 12000,
          fxRate: '1',
          occurredOn: '2026-12-01',
          occurredTime: null,
          categoryId: null,
          payee: 'Lunch',
          note: null,
          paymentMethod: null,
          recurringRuleId: null,
          recurringOccurrenceDate: null,
          adjustmentSign: null,
          source: 'manual',
        },
      ],
    }

    const parsed = parseJsonBackup(JSON.stringify(sample))
    const summary = summarizeBackupPayload(parsed)
    expect(summary.accounts).toBe(1)
    expect(summary.transactions).toBe(1)
    expect(summary.totalRows).toBe(2)

    const restored = await restoreBackupPayload(parsed, 'u-new')
    expect(restored.totalRows).toBe(2)
    expect(await db.accounts.count()).toBe(1)
    expect(await db.transactions.count()).toBe(1)
    expect(await db.outbox.count()).toBe(2)
    expect((await db.accounts.toArray())[0]?.userId).toBe('u-new')
  })

  it('excludes local-only receipt metadata from backup export and orphaned restore, and never queues them in outbox', async () => {
    await db.attachments.bulkPut([
      {
        id: 'att-export-local',
        userId: 'u-old',
        transactionId: 'tx-1',
        storagePath: 'local-only/receipts/tx-1/att-export-local.webp',
        mimeType: 'image/webp',
        sizeBytes: 1024,
        width: 800,
        height: 600,
        uploadState: 'pending',
        createdAt: '2026-12-01T10:00:00Z',
        updatedAt: '2026-12-01T10:00:00Z',
        deletedAt: null,
        serverSeq: null,
        version: 1,
      },
      {
        id: 'att-export-cloud',
        userId: 'u-old',
        transactionId: 'tx-2',
        storagePath: 'u-old/tx-2/receipt.jpg',
        mimeType: 'image/jpeg',
        sizeBytes: 2048,
        width: 800,
        height: 600,
        uploadState: 'uploaded',
        createdAt: '2026-12-01T10:00:00Z',
        updatedAt: '2026-12-01T10:00:00Z',
        deletedAt: null,
        serverSeq: null,
        version: 1,
      },
    ])

    const exported = await collectFullBackupPayload()
    expect(exported.attachments?.map((a) => a['id'])).toEqual(['att-export-cloud'])

    await db.attachments.clear()

    // Legacy backup payload containing both an orphaned local-only attachment (no blob) and a cloud attachment
    const sample: SanchayBackupPayload = {
      format: 'sanchay-backup',
      exportedAt: '2026-12-01T10:00:00Z',
      version: 2,
      accounts: [],
      transactions: [],
      attachments: [
        {
          id: 'att-local',
          userId: 'u-old',
          transactionId: 'tx-1',
          storagePath: 'local-only/att-local.jpg',
          mimeType: 'image/jpeg',
          sizeBytes: 1024,
          width: 800,
          height: 600,
          uploadState: 'pending',
        },
        {
          id: 'att-cloud',
          userId: 'u-old',
          transactionId: 'tx-2',
          storagePath: 'u-old/tx-2/receipt.jpg',
          mimeType: 'image/jpeg',
          sizeBytes: 2048,
          width: 800,
          height: 600,
          uploadState: 'uploaded',
        },
      ],
    }

    const restored = await restoreBackupPayload(sample, 'u-new')
    // Orphaned local-only attachment (no pendingUploads blob) is skipped completely
    expect(restored.totalRows).toBe(1)
    expect(await db.attachments.count()).toBe(1)
    expect(await db.attachments.get('att-local')).toBeUndefined()

    const cloudRow = await db.attachments.get('att-cloud')
    expect(cloudRow?.storagePath).toBe('u-old/tx-2/receipt.jpg')

    const outboxEntries = await db.outbox.toArray()
    expect(outboxEntries).toHaveLength(1)
    expect(outboxEntries[0]?.table).toBe('attachments')
    expect(outboxEntries[0]?.rowId).toBe('att-cloud')

    // Same-device restore where local blob still exists restores metadata locally without enqueueing outbox
    await db.outbox.clear()
    await db.pendingUploads.add({
      attachmentId: 'att-local',
      blob: new Blob(['img'], { type: 'image/jpeg' }),
      storagePath: 'local-only/att-local.jpg',
      mimeType: 'image/jpeg',
      attempt: 0,
      createdAt: '2026-12-01T10:00:00Z',
    })
    const sameDevice = await restoreBackupPayload(
      { ...sample, attachments: [sample.attachments![0]!] },
      'u-new',
    )
    expect(sameDevice.totalRows).toBe(1)
    expect((await db.attachments.get('att-local'))?.userId).toBe('u-new')
    expect(await db.outbox.count()).toBe(0)
  })
})
