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
    await db.profiles.clear()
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
    const oldUserId = '11111111-1111-4111-8111-111111111111'
    const newUserId = '22222222-2222-4222-8222-222222222222'
    const tx1Id = '33333333-3333-4333-8333-333333333333'
    const tx2Id = '44444444-4444-4444-8444-444444444444'
    const attExportLocalId = '55555555-5555-4555-8555-555555555555'
    const attExportCloudId = '66666666-6666-4666-8666-666666666666'
    const attLocalId = '77777777-7777-4777-8777-777777777777'
    const attCloudId = '88888888-8888-4888-8888-888888888888'

    await db.attachments.bulkPut([
      {
        id: attExportLocalId,
        userId: oldUserId,
        transactionId: tx1Id,
        storagePath: `local-only/receipts/${tx1Id}/${attExportLocalId}.webp`,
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
        id: attExportCloudId,
        userId: oldUserId,
        transactionId: tx2Id,
        storagePath: `${oldUserId}/${tx2Id}/receipt.jpg`,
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
    expect(exported.attachments?.map((a) => a['id'])).toEqual([attExportCloudId])

    await db.attachments.clear()

    // Cross-account remote attachment is omitted; same-account cloud attachment is restored & queued
    const sample: SanchayBackupPayload = {
      format: 'sanchay-backup',
      exportedAt: '2026-12-01T10:00:00Z',
      version: 2,
      accounts: [],
      transactions: [],
      attachments: [
        {
          id: attLocalId,
          userId: oldUserId,
          transactionId: tx1Id,
          storagePath: `local-only/${attLocalId}.jpg`,
          mimeType: 'image/jpeg',
          sizeBytes: 1024,
          width: 800,
          height: 600,
          uploadState: 'pending',
        },
        {
          id: attCloudId,
          userId: oldUserId,
          transactionId: tx2Id,
          storagePath: `${newUserId}/${tx2Id}/receipt.jpg`,
          mimeType: 'image/jpeg',
          sizeBytes: 2048,
          width: 800,
          height: 600,
          uploadState: 'uploaded',
        },
        {
          id: attExportCloudId,
          userId: oldUserId,
          transactionId: tx2Id,
          storagePath: `${oldUserId}/${tx2Id}/foreign.jpg`,
          mimeType: 'image/jpeg',
          sizeBytes: 2048,
          width: 800,
          height: 600,
          uploadState: 'uploaded',
        },
      ],
    }

    const restored = await restoreBackupPayload(sample, newUserId)
    // Orphaned local-only attachment AND cross-account remote attachment are skipped
    expect(restored.totalRows).toBe(1)
    expect(restored.skippedCrossAccountAttachments).toBe(1)
    expect(await db.attachments.count()).toBe(1)
    expect(await db.attachments.get(attLocalId)).toBeUndefined()
    expect(await db.attachments.get(attExportCloudId)).toBeUndefined()

    const cloudRow = await db.attachments.get(attCloudId)
    expect(cloudRow?.storagePath).toBe(`${newUserId}/${tx2Id}/receipt.jpg`)

    const outboxEntries = await db.outbox.toArray()
    expect(outboxEntries).toHaveLength(1)
    expect(outboxEntries[0]?.table).toBe('attachments')
    expect(outboxEntries[0]?.rowId).toBe(attCloudId)

    // Same-device restore where local blob still exists restores metadata locally without enqueueing outbox
    await db.outbox.clear()
    await db.pendingUploads.add({
      attachmentId: attLocalId,
      blob: new Blob(['img'], { type: 'image/jpeg' }),
      storagePath: `local-only/${attLocalId}.jpg`,
      mimeType: 'image/jpeg',
      attempt: 0,
      createdAt: '2026-12-01T10:00:00Z',
    })
    const sameDevice = await restoreBackupPayload(
      { ...sample, attachments: [sample.attachments![0]!] },
      newUserId,
    )
    expect(sameDevice.totalRows).toBe(1)
    expect((await db.attachments.get(attLocalId))?.userId).toBe(newUserId)
    expect(await db.outbox.count()).toBe(0)
  })

  it('restores profiles atomically and normalizes id and userId to currentUserId (S-06)', async () => {
    const oldUserId = '11111111-1111-4111-8111-111111111111'
    const newUserId = '22222222-2222-4222-8222-222222222222'
    const payload: SanchayBackupPayload = {
      format: 'sanchay-backup',
      exportedAt: '2026-12-01T10:00:00Z',
      version: 2,
      profiles: [
        {
          id: oldUserId,
          userId: oldUserId,
          displayName: 'Test User',
          baseCurrency: 'INR',
          locale: 'en-IN',
          timeZone: 'Asia/Kolkata',
          weekStart: 1,
          monthStartDay: 5,
          theme: 'dark',
          accent: 'teal',
          defaultAccountId: null,
          hideBalances: false,
          notificationPrefs: null,
          onboardedAt: '2026-01-01T00:00:00.000Z',
          serverSeq: 99,
        },
      ],
      accounts: [],
    }

    const summary = summarizeBackupPayload(payload)
    expect(summary.profiles).toBe(1)
    expect(summary.totalRows).toBe(1)

    const restored = await restoreBackupPayload(payload, newUserId)
    expect(restored.profiles).toBe(1)
    expect(restored.totalRows).toBe(1)

    const saved = await db.profiles.get(newUserId)
    expect(saved?.id).toBe(newUserId)
    expect(saved?.userId).toBe(newUserId)
    expect(saved?.monthStartDay).toBe(5)
    expect(saved?.serverSeq).toBeNull()
  })
})
