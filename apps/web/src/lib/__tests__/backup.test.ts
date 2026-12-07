import { describe, it, expect, beforeEach } from 'vitest'
import { db } from '../../db/db'
import {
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
})
