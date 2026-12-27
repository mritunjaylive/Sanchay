/**
 * db/repositories/subscriptionDecisionRepo.ts — Repository for synced
 * subscription detection decisions (`ignored` / `not_subscription`).
 *
 * Uses a deterministic UUIDv5 primary key derived from `userId` and
 * `fingerprint` so concurrent offline dismissals on two devices converge on
 * the same row during sync instead of creating duplicates.
 */

import { db } from '../db'
import { upsertWithOutbox, softDeleteWithOutbox } from '../outboxHelper'
import { uuidv5 } from '../../lib/ids'
import type { SubscriptionDecision, SubscriptionDecisionKind } from '@sanchay/shared'

export async function subscriptionDecisionId(userId: string, fingerprint: string): Promise<string> {
  return uuidv5(`subscription_decision:${userId}:${fingerprint}`)
}

export interface SetDecisionInput {
  userId: string
  fingerprint: string
  payeeNorm: string
  decision: SubscriptionDecisionKind
  lastAmountMinor?: number | null
  currency?: string | null
}

export const subscriptionDecisionRepo = {
  async getAllActive(): Promise<SubscriptionDecision[]> {
    return db.subscriptionDecisions.filter((d) => !d.deletedAt).toArray()
  },

  async getByFingerprint(userId: string, fingerprint: string): Promise<SubscriptionDecision | undefined> {
    const id = await subscriptionDecisionId(userId, fingerprint)
    const byId = await db.subscriptionDecisions.get(id)
    if (byId && !byId.deletedAt) return byId
    const byIdx = await db.subscriptionDecisions
      .where('fingerprint')
      .equals(fingerprint)
      .and((d) => d.userId === userId && !d.deletedAt)
      .first()
    return byIdx
  },

  async setDecision(input: SetDecisionInput): Promise<{
    previous: SubscriptionDecision | null
    current: SubscriptionDecision
  }> {
    const id = await subscriptionDecisionId(input.userId, input.fingerprint)
    const existing = await db.subscriptionDecisions.get(id)
    const previous = existing && !existing.deletedAt ? { ...existing } : null
    const now = new Date().toISOString()

    const current: SubscriptionDecision = {
      id,
      userId: input.userId,
      fingerprint: input.fingerprint.slice(0, 200),
      payeeNorm: input.payeeNorm.slice(0, 160),
      decision: input.decision,
      lastAmountMinor: input.lastAmountMinor ?? null,
      currency: input.currency ?? null,
      createdAt: existing?.createdAt ?? now,
      updatedAt: now,
      deletedAt: null,
      serverSeq: existing?.serverSeq ?? null,
      version: existing ? (existing.version ?? 1) + 1 : 1,
    }

    await upsertWithOutbox(db.subscriptionDecisions, 'subscription_decisions', current)
    return { previous, current }
  },

  async removeDecision(id: string): Promise<void> {
    await softDeleteWithOutbox(db.subscriptionDecisions, 'subscription_decisions', id)
  },

  async restoreDecision(previous: SubscriptionDecision | null, currentId: string): Promise<void> {
    if (previous && !previous.deletedAt) {
      const existing = await db.subscriptionDecisions.get(previous.id)
      const now = new Date().toISOString()
      const restored: SubscriptionDecision = {
        ...previous,
        updatedAt: now,
        deletedAt: null,
        version: (existing?.version ?? previous.version ?? 1) + 1,
      }
      await upsertWithOutbox(db.subscriptionDecisions, 'subscription_decisions', restored)
      return
    }
    await softDeleteWithOutbox(db.subscriptionDecisions, 'subscription_decisions', currentId)
  },
}
