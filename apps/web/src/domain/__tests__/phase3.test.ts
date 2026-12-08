import { describe, expect, it, vi } from 'vitest'
import 'fake-indexeddb/auto'
import type { Category, Person, Transaction } from '@sanchay/shared'
import { db } from '../../db/db'
import { calculatePeopleLedger } from '../people'
import { calculateSpentForCategories } from '../budgets'
import { calculateCategoryBreakdown, calculatePeriodSummary } from '../reports'
import { collectFullBackupPayload, restoreBackupPayload } from '../../lib/backup'
import { buildRemoteReceiptPath, resolveReceiptDisplayUrl, uploadPendingReceipts } from '../../features/transactions/services/receiptSyncService'
import { useSettingsStore } from '../../features/settings/stores/settingsStore'

function makePerson(overrides: Partial<Person> = {}): Person {
  return {
    id: '018f0000-0000-7000-8000-000000000101',
    userId: 'user-1',
    name: 'Rahul',
    phone: null,
    note: null,
    createdAt: '2026-04-01T00:00:00.000Z',
    updatedAt: '2026-04-01T00:00:00.000Z',
    deletedAt: null,
    serverSeq: null,
    version: 1,
    ...overrides,
  }
}

function makeTx(overrides: Partial<Transaction> = {}): Transaction {
  return {
    id: '018f0000-0000-7000-8000-000000000201',
    userId: 'user-1',
    type: 'expense',
    accountId: '018f0000-0000-7000-8000-000000000010',
    toAccountId: null,
    amountMinor: 50_000,
    toAmountMinor: null,
    baseAmountMinor: 50_000,
    fxRate: '1',
    occurredOn: '2026-04-10',
    occurredTime: null,
    categoryId: 'cat-food',
    payee: null,
    note: null,
    paymentMethod: null,
    adjustmentSign: null,
    recurringRuleId: null,
    recurringOccurrenceDate: null,
    source: 'manual',
    createdAt: '2026-04-10T10:00:00.000Z',
    updatedAt: '2026-04-10T10:00:00.000Z',
    deletedAt: null,
    serverSeq: null,
    version: 1,
    ...overrides,
  }
}

describe('Phase 3.1 — People / IOU Ledger & Budget Exclusions', () => {
  it('computes lent, borrowed, partial settlements, and overall totals accurately', () => {
    const rahul = makePerson({ id: 'p-1', name: 'Rahul' })
    const priya = makePerson({ id: 'p-2', name: 'Priya' })

    const txs: Transaction[] = [
      // Lent Rahul ₹1,000, settled ₹400 back -> Rahul owes ₹600
      makeTx({ id: 't1', type: 'expense', amountMinor: 100_000, baseAmountMinor: 100_000, personId: 'p-1', iouDirection: 'lent', occurredOn: '2026-04-02' }),
      makeTx({ id: 't2', type: 'income', amountMinor: 40_000, baseAmountMinor: 40_000, personId: 'p-1', iouDirection: 'settled', occurredOn: '2026-04-05' }),
      // Borrowed ₹500 from Priya, paid ₹200 back -> owe Priya ₹300
      makeTx({ id: 't3', type: 'income', amountMinor: 50_000, baseAmountMinor: 50_000, personId: 'p-2', iouDirection: 'borrowed', occurredOn: '2026-04-03' }),
      makeTx({ id: 't4', type: 'expense', amountMinor: 20_000, baseAmountMinor: 20_000, personId: 'p-2', iouDirection: 'settled', occurredOn: '2026-04-06' }),
    ]

    const summary = calculatePeopleLedger([rahul, priya], txs)
    expect(summary.totalOwedToYouMinor).toBe(60_000)
    expect(summary.totalYouOweMinor).toBe(30_000)
    expect(summary.netBalanceMinor).toBe(30_000)
    expect(summary.items[0]?.person.id).toBe('p-1')
    expect(summary.items[0]?.netMinor).toBe(60_000)
    expect(summary.items[1]?.person.id).toBe('p-2')
    expect(summary.items[1]?.netMinor).toBe(-30_000)
  })

  it('excludes IOU transactions from spending budgets and period expense/income reports', () => {
    const foodCat: Category = {
      id: 'cat-food',
      userId: 'user-1',
      name: 'Dining',
      kind: 'expense',
      parentId: null,
      icon: null,
      color: null,
      sortOrder: 0,
      archivedAt: null,
      systemKey: null,
      createdAt: '2026-01-01T00:00:00.000Z',
      updatedAt: '2026-01-01T00:00:00.000Z',
      deletedAt: null,
      serverSeq: null,
      version: 1,
    }

    const regularExpense = makeTx({ id: 't-reg', amountMinor: 30_000, baseAmountMinor: 30_000, categoryId: 'cat-food' })
    const lentForFriend = makeTx({
      id: 't-iou',
      amountMinor: 100_000,
      baseAmountMinor: 100_000,
      categoryId: 'cat-food',
      personId: 'p-1',
      iouDirection: 'lent',
    })

    const spentInBudget = calculateSpentForCategories(
      [regularExpense, lentForFriend],
      '2026-04-01',
      '2026-04-30',
      null,
      new Map(),
    )
    expect(spentInBudget).toBe(30_000)

    const reportSummary = calculatePeriodSummary([regularExpense, lentForFriend], '2026-04-01', '2026-04-30')
    expect(reportSummary.expenseMinor).toBe(30_000)

    const catBreakdown = calculateCategoryBreakdown(
      [regularExpense, lentForFriend],
      [foodCat],
      '2026-04-01',
      '2026-04-30',
      'expense',
    )
    expect(catBreakdown).toHaveLength(1)
    expect(catBreakdown[0]?.amountMinor).toBe(30_000)
  })

  it('includes people records in full backup collect and restore', async () => {
    await db.wipeAll()
    const person = makePerson()
    await db.people.put(person)

    const payload = await collectFullBackupPayload()
    expect(payload.people).toHaveLength(1)

    await db.wipeAll()
    await restoreBackupPayload(payload, 'user-1')
    const restored = await db.people.get(person.id)
    expect(restored?.name).toBe('Rahul')
  })
})

describe('Phase 3.2 — Receipt Cloud Sync & URL Resolution', () => {
  it('formats storage paths prefixed by userId for RLS compliance', () => {
    expect(buildRemoteReceiptPath('u-1', 'tx-9', 'att-5', 'image/webp')).toBe('u-1/tx-9/att-5.webp')
    expect(buildRemoteReceiptPath('u-1', 'tx-9', 'att-5', 'image/jpeg')).toBe('u-1/tx-9/att-5.jpg')
  })

  it('does not upload pending receipts when syncReceiptPhotos setting is off', async () => {
    await db.wipeAll()
    useSettingsStore.getState().setSyncReceiptPhotos(false)
    await db.pendingUploads.add({
      attachmentId: 'att-1',
      blob: new Blob(['x'], { type: 'image/webp' }),
      storagePath: 'local-only/receipts/tx-1/att-1.webp',
      mimeType: 'image/webp',
      attempt: 0,
      createdAt: '2026-04-10T00:00:00.000Z',
    })

    const res = await uploadPendingReceipts()
    expect(res.uploaded).toBe(0)
    expect(await db.pendingUploads.count()).toBe(1)
  })

  it('returns local blob URL when receipt exists locally in pendingUploads', async () => {
    await db.wipeAll()
    await db.attachments.put({
      id: 'att-local',
      userId: 'user-1',
      transactionId: 'tx-local',
      storagePath: 'local-only/receipts/tx-local/att-local.webp',
      mimeType: 'image/webp',
      sizeBytes: 120,
      width: 100,
      height: 100,
      uploadState: 'pending',
      createdAt: '2026-04-10T00:00:00.000Z',
      updatedAt: '2026-04-10T00:00:00.000Z',
      deletedAt: null,
      serverSeq: null,
      version: 1,
    })
    await db.pendingUploads.add({
      attachmentId: 'att-local',
      blob: new Blob(['fakeimg'], { type: 'image/webp' }),
      storagePath: 'local-only/receipts/tx-local/att-local.webp',
      mimeType: 'image/webp',
      attempt: 0,
      createdAt: '2026-04-10T00:00:00.000Z',
    })

    const origCreateObjectURL = URL.createObjectURL
    URL.createObjectURL = vi.fn(() => 'blob:mock-receipt-url')
    try {
      const resolved = await resolveReceiptDisplayUrl('tx-local')
      expect(resolved?.isObjectUrl).toBe(true)
      expect(resolved?.url).toBe('blob:mock-receipt-url')
    } finally {
      URL.createObjectURL = origCreateObjectURL
    }
  })
})
