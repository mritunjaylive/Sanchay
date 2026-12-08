import { describe, it, expect, beforeEach } from 'vitest'
import { db } from '../../db/db'
import { transactionRepo } from '../../db/repositories/transactionRepo'
import { ruleRepo } from '../../db/repositories/ruleRepo'
import { findDuplicateCandidates, buildDuplicatePairKey } from '../duplicates'
import { applyCategorizationRules, matchesRule } from '../rules'
import { parseSmsOrUpiText } from '../smsParser'
import { collectFullBackupPayload, restoreBackupPayload } from '../../lib/backup'
import type { CategorizationRule, Transaction } from '@sanchay/shared'

function makeTx(overrides: Partial<Transaction>): Transaction {
  return {
    id: 'tx-1',
    userId: 'u-1',
    type: 'expense',
    accountId: 'acc-1',
    toAccountId: null,
    amountMinor: 50000,
    toAmountMinor: null,
    baseAmountMinor: 50000,
    fxRate: '1',
    occurredOn: '2026-12-01',
    occurredTime: null,
    categoryId: null,
    payee: null,
    note: null,
    paymentMethod: null,
    adjustmentSign: null,
    recurringRuleId: null,
    recurringOccurrenceDate: null,
    source: 'manual',
    createdAt: '2026-12-01T10:00:00Z',
    updatedAt: '2026-12-01T10:00:00Z',
    deletedAt: null,
    serverSeq: null,
    version: 1,
    ...overrides,
  }
}

describe('Phase 1: Duplicates, Auto-Categorization Rules & Atomic Bulk Edit', () => {
  beforeEach(async () => {
    await db.transactions.clear()
    await db.transactionTags.clear()
    await db.categorizationRules.clear()
    await db.outbox.clear()
  })

  it('detects duplicate transactions within +/- 1 day and respects ignored pairs', () => {
    const a = makeTx({ id: 'tx-a', payee: 'Swiggy', occurredOn: '2026-12-01' })
    const b = makeTx({ id: 'tx-b', payee: 'swiggy', occurredOn: '2026-12-02' })
    const c = makeTx({ id: 'tx-c', payee: 'Swiggy', occurredOn: '2026-12-05' }) // 3 days later -> not duplicate

    const found = findDuplicateCandidates([a, b, c])
    expect(found).toHaveLength(1)
    expect(found[0]?.confidence).toBe('high')
    expect(found[0]?.dayDiff).toBe(1)

    const ignored = new Set([buildDuplicatePairKey('tx-a', 'tx-b')])
    expect(findDuplicateCandidates([a, b, c], ignored)).toHaveLength(0)
  })

  it('matches categorization rules by priority and integrates with smsParser', () => {
    const rules: CategorizationRule[] = [
      {
        id: 'rule-low',
        userId: 'u-1',
        name: 'General UPI',
        matchField: 'either',
        matchType: 'contains',
        pattern: 'upi',
        targetType: 'expense',
        categoryId: 'cat-general',
        accountId: null,
        tagIds: [],
        priority: 200,
        enabled: true,
        createdAt: '2026-12-01T00:00:00Z',
        updatedAt: '2026-12-01T00:00:00Z',
        deletedAt: null,
        serverSeq: null,
        version: 1,
      },
      {
        id: 'rule-swiggy',
        userId: 'u-1',
        name: 'Swiggy Food',
        matchField: 'payee',
        matchType: 'starts_with',
        pattern: 'Swiggy',
        targetType: 'expense',
        categoryId: 'cat-food',
        accountId: 'acc-hdfc',
        tagIds: ['tag-delivery'],
        priority: 10,
        enabled: true,
        createdAt: '2026-12-01T00:00:00Z',
        updatedAt: '2026-12-01T00:00:00Z',
        deletedAt: null,
        serverSeq: null,
        version: 1,
      },
    ]

    expect(matchesRule({ payee: 'Swiggy Instamart', type: 'expense' }, rules[1]!)).toBe(true)
    const match = applyCategorizationRules(
      { payee: 'Swiggy Instamart', note: 'UPI payment', type: 'expense' },
      rules,
    )
    expect(match.matchedRule?.id).toBe('rule-swiggy')
    expect(match.categoryId).toBe('cat-food')
    expect(match.accountId).toBe('acc-hdfc')
    expect(match.tagIds).toEqual(['tag-delivery'])

    const sms = parseSmsOrUpiText('Paid Rs.450.00 to Swiggy on 01-12-26 via UPI', 'INR', rules)
    expect(sms.matchedCategoryId).toBe('cat-food')
    expect(sms.matchedAccountId).toBe('acc-hdfc')
  })

  it('performs atomic bulkUpdate with undo restoration and syncs rules through backup', async () => {
    const acc1Id = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1'
    const acc2Id = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa2'
    const catOldId = 'cccccccc-cccc-4ccc-8ccc-ccccccccccc1'
    const catNewId = 'cccccccc-cccc-4ccc-8ccc-ccccccccccc2'
    const tagOldId = 'dddddddd-dddd-4ddd-8ddd-ddddddddddd1'
    const tagNewId = 'dddddddd-dddd-4ddd-8ddd-ddddddddddd2'

    const t1 = await transactionRepo.create({
      userId: '11111111-1111-4111-8111-111111111111',
      type: 'expense',
      accountId: acc1Id,
      toAccountId: null,
      amountMinor: 1000,
      toAmountMinor: null,
      baseAmountMinor: 1000,
      fxRate: '1',
      occurredOn: '2026-12-01',
      categoryId: catOldId,
      payee: 'Tea',
      note: null,
      paymentMethod: null,
      adjustmentSign: null,
      recurringRuleId: null,
      recurringOccurrenceDate: null,
      tagIds: [tagOldId],
    })

    const snapshots = await transactionRepo.bulkUpdate([t1.id], {
      categoryId: catNewId,
      accountId: acc2Id,
      tagIdsToAdd: [tagNewId],
      tagIdsToRemove: [tagOldId],
    })

    expect(snapshots).toHaveLength(1)
    const updated = await db.transactions.get(t1.id)
    expect(updated?.categoryId).toBe(catNewId)
    expect(updated?.accountId).toBe(acc2Id)
    expect(await transactionRepo.getTagsForTransaction(t1.id)).toEqual([tagNewId])

    await transactionRepo.restoreBulkUpdate(snapshots)
    const restored = await db.transactions.get(t1.id)
    expect(restored?.categoryId).toBe(catOldId)
    expect(restored?.accountId).toBe(acc1Id)
    expect(await transactionRepo.getTagsForTransaction(t1.id)).toEqual([tagOldId])

    // Rule repo + backup round-trip
    const rule = await ruleRepo.create({
      userId: '11111111-1111-4111-8111-111111111111',
      name: 'Coffee Rule',
      matchField: 'payee',
      matchType: 'exact',
      pattern: 'Blue Tokai',
      targetType: 'expense',
      categoryId: catNewId,
      accountId: null,
      tagIds: [],
      priority: 50,
      enabled: true,
    })
    const exported = await collectFullBackupPayload()
    expect(exported.categorizationRules).toHaveLength(1)
    await db.categorizationRules.clear()
    await restoreBackupPayload(exported, '11111111-1111-4111-8111-111111111111')
    expect((await db.categorizationRules.get(rule.id))?.pattern).toBe('Blue Tokai')
  })
})
