import Dexie from 'dexie'
import { beforeEach, describe, expect, it } from 'vitest'
import { db } from '../db'
import {
  subscriptionDecisionId,
  subscriptionDecisionRepo,
} from '../repositories/subscriptionDecisionRepo'
import { fromServer } from '../mapper'
import {
  collectFullBackupPayload,
  restoreBackupPayload,
  summarizeBackupPayload,
} from '../../lib/backup'
import { accountRepo } from '../repositories/accountRepo'

const USER_ID = '11111111-1111-4111-8111-111111111111'

describe('Subscription decisions: migration v10->v11, repo convergence, sync mapping, backup/restore', () => {
  beforeEach(async () => {
    await db.wipeAll()
  })

  it('upgrades an existing v10 IndexedDB to v11 preserving data and creating subscriptionDecisions', async () => {
    const legacyDbName = 'sanchay-v10-upgrade-test'
    await Dexie.delete(legacyDbName)

    const v10 = new Dexie(legacyDbName)
    v10.version(10).stores({
      accounts: 'id, userId, kind, updatedAt, archivedAt, sortOrder',
    })
    await v10.open()
    await v10.table('accounts').put({
      id: '22222222-2222-4222-8222-222222222222',
      userId: USER_ID,
      name: 'HDFC',
      kind: 'bank',
      currency: 'INR',
    })
    v10.close()

    const v11 = new Dexie(legacyDbName)
    v11.version(10).stores({
      accounts: 'id, userId, kind, updatedAt, archivedAt, sortOrder',
    })
    v11.version(11).stores({
      accounts: 'id, userId, kind, updatedAt, archivedAt, sortOrder',
      subscriptionDecisions: 'id, userId, fingerprint, decision, updatedAt, deletedAt',
    })
    await v11.open()

    const acc = (await v11.table('accounts').get('22222222-2222-4222-8222-222222222222')) as Record<string, unknown>
    expect(acc['name']).toBe('HDFC')
    expect(await v11.table('subscriptionDecisions').count()).toBe(0)

    v11.close()
    await Dexie.delete(legacyDbName)
  })

  it('generates deterministic UUIDv5 IDs so two devices dismissing the same fingerprint converge', async () => {
    const id1 = await subscriptionDecisionId(USER_ID, 'netflix|INR')
    const id2 = await subscriptionDecisionId(USER_ID, 'netflix|INR')
    const idOtherCurrency = await subscriptionDecisionId(USER_ID, 'netflix|USD')
    expect(id1).toBe(id2)
    expect(id1).not.toBe(idOtherCurrency)
  })

  it('queues snake_case outbox snapshot, round-trips mapper, and supports Undo restoration', async () => {
    const { previous: p1, current: c1 } = await subscriptionDecisionRepo.setDecision({
      userId: USER_ID,
      fingerprint: 'spotify|INR',
      payeeNorm: 'spotify',
      decision: 'ignored',
      lastAmountMinor: 11900,
      currency: 'INR',
    })
    expect(p1).toBeNull()

    const outbox = await db.outbox.where('[table+rowId]').equals(['subscription_decisions', c1.id]).first()
    expect(outbox).toBeDefined()
    expect(outbox?.snapshot['user_id']).toBe(USER_ID)
    expect(outbox?.snapshot['fingerprint']).toBe('spotify|INR')
    expect(outbox?.snapshot['payee_norm']).toBe('spotify')
    expect(outbox?.snapshot['decision']).toBe('ignored')
    expect(outbox?.snapshot['last_amount_minor']).toBe(11900)
    expect(outbox?.snapshot['currency']).toBe('INR')

    const roundTrip = fromServer(outbox!.snapshot)
    expect(roundTrip['payeeNorm']).toBe('spotify')
    expect(roundTrip['lastAmountMinor']).toBe(11900)

    // Change decision to not_subscription, then Undo -> back to ignored
    const { previous: p2, current: c2 } = await subscriptionDecisionRepo.setDecision({
      userId: USER_ID,
      fingerprint: 'spotify|INR',
      payeeNorm: 'spotify',
      decision: 'not_subscription',
      lastAmountMinor: 11900,
      currency: 'INR',
    })
    expect(c2.id).toBe(c1.id)
    expect(p2?.decision).toBe('ignored')

    await subscriptionDecisionRepo.restoreDecision(p2, c2.id)
    const afterUndo1 = await subscriptionDecisionRepo.getByFingerprint(USER_ID, 'spotify|INR')
    expect(afterUndo1?.decision).toBe('ignored')

    // Undo initial creation -> soft-deleted
    await subscriptionDecisionRepo.restoreDecision(p1, c1.id)
    const afterUndo2 = await subscriptionDecisionRepo.getByFingerprint(USER_ID, 'spotify|INR')
    expect(afterUndo2).toBeUndefined()
  })

  it('includes subscriptionDecisions in backup/restore and accepts legacy backups missing them', async () => {
    await accountRepo.create({
      userId: USER_ID,
      name: 'Main Bank',
      kind: 'bank',
      currency: 'INR',
      openingBalanceMinor: 0,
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

    await subscriptionDecisionRepo.setDecision({
      userId: USER_ID,
      fingerprint: 'prime|INR',
      payeeNorm: 'prime',
      decision: 'not_subscription',
      lastAmountMinor: 149900,
      currency: 'INR',
    })

    const payload = await collectFullBackupPayload()
    expect(payload.subscriptionDecisions).toHaveLength(1)
    expect(summarizeBackupPayload(payload).totalRows).toBe(2)

    await db.wipeAll()
    await restoreBackupPayload(payload, USER_ID)
    const restored = await subscriptionDecisionRepo.getByFingerprint(USER_ID, 'prime|INR')
    expect(restored?.decision).toBe('not_subscription')
    expect(restored?.lastAmountMinor).toBe(149900)

    // Legacy backup without subscriptionDecisions field must still restore cleanly
    const legacyPayload = { ...payload }
    delete legacyPayload.subscriptionDecisions
    await db.wipeAll()
    const summary = await restoreBackupPayload(legacyPayload, USER_ID)
    expect(summary.accounts).toBe(1)
  })
})
