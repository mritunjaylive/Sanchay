import { db } from '../db'
import { upsertWithOutbox, softDeleteWithOutbox } from '../outboxHelper'
import { uuidv7 } from '../../lib/ids'
import type { CategorizationRule } from '@sanchay/shared'

export type CreateRuleParams = Omit<
  CategorizationRule,
  'id' | 'createdAt' | 'updatedAt' | 'deletedAt' | 'serverSeq' | 'version'
>

export const ruleRepo = {
  async getAllActive(userId?: string): Promise<CategorizationRule[]> {
    const rows = await db.categorizationRules
      .filter((r) => !r.deletedAt && (!userId || r.userId === userId))
      .toArray()
    return rows.sort((a, b) => a.priority - b.priority || a.createdAt.localeCompare(b.createdAt))
  },

  async create(params: CreateRuleParams): Promise<CategorizationRule> {
    const now = new Date().toISOString()
    const rule: CategorizationRule = {
      ...params,
      id: uuidv7(),
      tagIds: params.tagIds ?? [],
      createdAt: now,
      updatedAt: now,
      deletedAt: null,
      serverSeq: null,
      version: 1,
    }
    await upsertWithOutbox(db.categorizationRules, 'categorization_rules', rule)
    return rule
  },

  async update(
    id: string,
    patch: Partial<Omit<CategorizationRule, 'id' | 'userId' | 'createdAt' | 'serverSeq'>>,
  ): Promise<CategorizationRule> {
    const existing = await db.categorizationRules.get(id)
    if (!existing) throw new Error(`Rule not found: ${id}`)
    const updated: CategorizationRule = {
      ...existing,
      ...patch,
      updatedAt: new Date().toISOString(),
      version: (existing.version ?? 1) + 1,
    }
    await upsertWithOutbox(db.categorizationRules, 'categorization_rules', updated)
    return updated
  },

  async toggleEnabled(id: string): Promise<CategorizationRule> {
    const existing = await db.categorizationRules.get(id)
    if (!existing) throw new Error(`Rule not found: ${id}`)
    return this.update(id, { enabled: !existing.enabled })
  },

  async delete(id: string): Promise<void> {
    await softDeleteWithOutbox(db.categorizationRules, 'categorization_rules', id)
  },
}
