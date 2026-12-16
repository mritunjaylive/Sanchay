/**
 * db/repositories/categoryRepo.ts — Category and Tag repository.
 *
 * Supports hierarchical categories (up to 2 levels), merge, reassignment on delete,
 * duplicate cleanup, and idempotent default category seeding per spec section 20.
 *
 * @see Sanchay_spec.md section 7.2, 7.5, 20
 */

import Dexie from 'dexie'
import { db } from '../db'
import { upsertWithOutbox, softDeleteWithOutbox } from '../outboxHelper'
import { uuidv7 } from '../../lib/ids'
import type { Category, CategoryKind, Tag } from '@sanchay/shared'

export interface CategorySeedItem {
  name: string
  kind: CategoryKind
  icon: string
  color: string
}

export const DEFAULT_EXPENSE_CATEGORY_SEEDS: CategorySeedItem[] = [
  { name: 'Transport', kind: 'expense', icon: 'Car', color: '#3b82f6' },
  { name: 'Food', kind: 'expense', icon: 'Utensils', color: '#f97316' },
  { name: 'Other', kind: 'expense', icon: 'CircleEllipsis', color: '#64748b' },
  { name: 'Recharge', kind: 'expense', icon: 'Smartphone', color: '#8b5cf6' },
  { name: 'Vegetables', kind: 'expense', icon: 'ShoppingCart', color: '#10b981' },
  { name: 'Education', kind: 'expense', icon: 'GraduationCap', color: '#14b8a6' },
  { name: 'Lending', kind: 'expense', icon: 'HandCoins', color: '#6366f1' },
  { name: 'Groceries', kind: 'expense', icon: 'ShoppingBag', color: '#22c55e' },
  { name: 'Social Life', kind: 'expense', icon: 'Coffee', color: '#f59e0b' },
  { name: 'Health', kind: 'expense', icon: 'HeartPulse', color: '#ef4444' },
  { name: 'EMI', kind: 'expense', icon: 'Landmark', color: '#d946ef' },
  { name: 'Apparel', kind: 'expense', icon: 'Shirt', color: '#ec4899' },
  { name: 'Rent', kind: 'expense', icon: 'Home', color: '#6366f1' },
  { name: 'Beauty', kind: 'expense', icon: 'Sparkles', color: '#06b6d4' },
  { name: 'Electronics', kind: 'expense', icon: 'Laptop', color: '#3b82f6' },
]

export const DEFAULT_INCOME_CATEGORY_SEEDS: CategorySeedItem[] = [
  { name: 'Cashback', kind: 'income', icon: 'Gift', color: '#a855f7' },
  { name: 'Other', kind: 'income', icon: 'Coins', color: '#64748b' },
  { name: 'Petty cash', kind: 'income', icon: 'Banknote', color: '#10b981' },
  { name: 'Refund', kind: 'income', icon: 'RotateCcw', color: '#06b6d4' },
  { name: 'Salary', kind: 'income', icon: 'Briefcase', color: '#22c55e' },
  { name: 'Interest', kind: 'income', icon: 'Percent', color: '#eab308' },
  { name: 'Lending', kind: 'income', icon: 'HandCoins', color: '#3b82f6' },
  { name: 'Borrowing', kind: 'income', icon: 'Landmark', color: '#f97316' },
  { name: 'Allowance', kind: 'income', icon: 'Wallet', color: '#ec4899' },
  { name: 'Savings', kind: 'income', icon: 'PiggyBank', color: '#0F766E' },
  { name: 'Voucher', kind: 'income', icon: 'Tag', color: '#d946ef' },
  { name: 'Balance Adjustment', kind: 'income', icon: 'Coins', color: '#64748b' },
]

export const DEFAULT_TRANSFER_CATEGORY_SEEDS: CategorySeedItem[] = [
  { name: 'CC Bill', kind: 'transfer', icon: 'CreditCard', color: '#0F766E' },
  { name: 'Self Transfer', kind: 'transfer', icon: 'ArrowLeftRight', color: '#3b82f6' },
  { name: 'Wallet Top-up', kind: 'transfer', icon: 'Wallet', color: '#8b5cf6' },
  { name: 'Investment', kind: 'transfer', icon: 'TrendingUp', color: '#10b981' },
  { name: 'Loan EMI', kind: 'transfer', icon: 'Landmark', color: '#ef4444' },
]

export const DEFAULT_CATEGORY_SEEDS: CategorySeedItem[] = [
  ...DEFAULT_EXPENSE_CATEGORY_SEEDS,
  ...DEFAULT_INCOME_CATEGORY_SEEDS,
  ...DEFAULT_TRANSFER_CATEGORY_SEEDS,
]

/**
 * Strips leading emojis / pictographs / variation selectors and collapses whitespace.
 */
export function cleanEntityName(raw: string): string {
  return raw
    .replace(/^(?:\p{Extended_Pictographic}|\p{Emoji_Presentation}|\u200d|\ufe0f|\s)+/gu, '')
    .replace(/\s+/g, ' ')
    .trim()
}

export const categoryRepo = {
  async getById(id: string): Promise<Category | undefined> {
    return db.categories.get(id)
  },

  async getAll(userId?: string): Promise<Category[]> {
    return db.categories
      .filter((c) => !c.deletedAt && (!userId || !c.userId || c.userId === userId))
      .sortBy('sortOrder')
  },

  async create(data: Omit<Category, 'id' | 'createdAt' | 'updatedAt' | 'deletedAt' | 'serverSeq' | 'version'>): Promise<Category> {
    const now = new Date().toISOString()
    const id = uuidv7()
    const category: Category = {
      ...data,
      id,
      createdAt: now,
      updatedAt: now,
      deletedAt: null,
      serverSeq: null,
      version: 1,
    }

    await upsertWithOutbox(db.categories, 'categories', category)
    return category
  },

  async update(id: string, patch: Partial<Omit<Category, 'id' | 'userId' | 'createdAt' | 'serverSeq'>>): Promise<Category> {
    const existing = await db.categories.get(id)
    if (!existing) throw new Error(`Category not found: ${id}`)

    const now = new Date().toISOString()
    const updated: Category = {
      ...existing,
      ...patch,
      updatedAt: now,
      version: (existing.version ?? 1) + 1,
    }

    await upsertWithOutbox(db.categories, 'categories', updated)
    return updated
  },

  /**
   * Re-points everything that references category `id` and soft-deletes nothing itself.
   * With a target: transactions, budgets, recurring rules and sub-categories move to it.
   * Without one: sub-categories become top-level, rules lose their category and budgets on the
   * category are removed (a budget on a deleted category is meaningless).
   */
  async _reassignReferences(id: string, targetId?: string): Promise<void> {
    await db.transaction(
      'rw',
      [
        db.categories,
        db.transactions,
        db.transactionSplits,
        db.budgets,
        db.recurringRules,
        db.categorizationRules,
        db.loanTerms,
        db.outbox,
      ],
      async () => {
        const now = new Date().toISOString()
        const existing = await db.categories.get(id)
        const target = targetId ? await db.categories.get(targetId) : undefined

        const txs = await db.transactions
          .where('[categoryId+occurredOn]')
          .between([id, Dexie.minKey], [id, Dexie.maxKey], true, true)
          .filter((tx) => !tx.deletedAt)
          .toArray()
        for (const tx of txs) {
          await upsertWithOutbox(db.transactions, 'transactions', {
            ...tx,
            categoryId: targetId ?? null,
            updatedAt: now,
            version: (tx.version ?? 1) + 1,
          })
        }

        const splits = await db.transactionSplits.filter((s) => !s.deletedAt && s.categoryId === id).toArray()
        for (const s of splits) {
          await upsertWithOutbox(db.transactionSplits, 'transaction_splits', {
            ...s,
            categoryId: targetId ?? null,
            updatedAt: now,
            version: (s.version ?? 1) + 1,
          })
        }

        const budgets = await db.budgets.filter((b) => !b.deletedAt && b.categoryId === id).toArray()
        for (const b of budgets) {
          if (targetId) {
            await upsertWithOutbox(db.budgets, 'budgets', {
              ...b,
              categoryId: targetId,
              updatedAt: now,
              version: (b.version ?? 1) + 1,
            })
          } else {
            await softDeleteWithOutbox(db.budgets, 'budgets', b.id)
          }
        }

        const rules = await db.recurringRules.filter((r) => !r.deletedAt && r.categoryId === id).toArray()
        for (const r of rules) {
          await upsertWithOutbox(db.recurringRules, 'recurring_rules', {
            ...r,
            categoryId: targetId ?? null,
            updatedAt: now,
            version: (r.version ?? 1) + 1,
          })
        }

        const catRules = await db.categorizationRules.filter((r) => !r.deletedAt && r.categoryId === id).toArray()
        for (const r of catRules) {
          if (targetId) {
            await upsertWithOutbox(db.categorizationRules, 'categorization_rules', {
              ...r,
              categoryId: targetId,
              updatedAt: now,
              version: (r.version ?? 1) + 1,
            })
          } else {
            await softDeleteWithOutbox(db.categorizationRules, 'categorization_rules', r.id)
          }
        }

        const loanTerms = await db.loanTerms.filter((lt) => !lt.deletedAt && lt.interestCategoryId === id).toArray()
        for (const lt of loanTerms) {
          await upsertWithOutbox(db.loanTerms, 'loan_terms', {
            ...lt,
            interestCategoryId: targetId ?? null,
            updatedAt: now,
            version: (lt.version ?? 1) + 1,
          })
        }

        // Guard against self-parenting when merging a parent category into its own child.
        let effectiveTargetParentId = target ? (target.parentId ?? target.id) : null
        if (target && target.parentId === id) {
          const promotedParentId = existing?.parentId ?? null
          await upsertWithOutbox(db.categories, 'categories', {
            ...target,
            parentId: promotedParentId,
            updatedAt: now,
            version: (target.version ?? 1) + 1,
          })
          effectiveTargetParentId = promotedParentId ?? target.id
        }

        // Sub-categories: keep the hierarchy at most 2 levels deep.
        const children = await db.categories.filter((c) => !c.deletedAt && c.parentId === id).toArray()
        for (const c of children) {
          if (c.id === targetId) continue
          await upsertWithOutbox(db.categories, 'categories', {
            ...c,
            parentId: effectiveTargetParentId,
            updatedAt: now,
            version: (c.version ?? 1) + 1,
          })
        }
      },
    )
  },

  async delete(id: string, reassignToCategoryId?: string): Promise<void> {
    await db.transaction(
      'rw',
      [
        db.categories,
        db.transactions,
        db.transactionSplits,
        db.budgets,
        db.recurringRules,
        db.categorizationRules,
        db.loanTerms,
        db.outbox,
      ],
      async () => {
        await this._reassignReferences(id, reassignToCategoryId)
        await softDeleteWithOutbox(db.categories, 'categories', id)
      },
    )
  },

  async merge(sourceId: string, targetId: string): Promise<void> {
    if (sourceId === targetId) return
    await this.delete(sourceId, targetId)
  },

  /**
   * Cleans up any duplicate category rows in IndexedDB.
   * Remaps transactions, budgets, and recurring rules from duplicate to canonical category.
   */
  async deduplicateCategories(userId?: string): Promise<void> {
    const all = await db.categories.filter((c) => !c.deletedAt).toArray()
    if (all.length === 0) return

    // Sort to prioritize keeping rows matching the active userId, then by sortOrder
    const sorted = [...all].sort((a, b) => {
      if (userId) {
        if (a.userId === userId && b.userId !== userId) return -1
        if (b.userId === userId && a.userId !== userId) return 1
      }
      return (a.sortOrder ?? 0) - (b.sortOrder ?? 0)
    })

    const canonicalMap = new Map<string, Category>()
    const duplicates: { duplicate: Category; canonical: Category }[] = []

    for (const cat of sorted) {
      const normName = cat.name.trim().toLowerCase()
      // If userId is provided, group per user if possible, or cross-user if one is orphan/offline
      // Sub-categories with the same name under different parents are NOT duplicates.
      const key = `${cat.kind}:${cat.parentId ?? ''}:${normName}`
      const existing = canonicalMap.get(key)
      if (!existing) {
        canonicalMap.set(key, cat)
      } else {
        duplicates.push({ duplicate: cat, canonical: existing })
      }
    }

    if (duplicates.length === 0) return

    for (const { duplicate, canonical } of duplicates) {
      // Moves transactions, budgets, rules and child categories onto the canonical row.
      await this._reassignReferences(duplicate.id, canonical.id)

      // Soft-delete (not a local hard delete): the server copy must receive the tombstone,
      // otherwise the duplicate would be pulled back on the next sync.
      await softDeleteWithOutbox(db.categories, 'categories', duplicate.id)
    }
  },

  /**
   * Seeds default categories (15 expense, 12 income, 5 transfer) for a new user.
   * Idempotent: matches case-insensitively by `${kind}:${normalizedName}` so duplicates are never created.
   */
  async seedDefaultCategories(userId: string): Promise<void> {
    const existing = await db.categories.filter((c) => !c.deletedAt).toArray()
    const existingKeys = new Set(
      existing.map((c) => `${c.kind}:${cleanEntityName(c.name).toLowerCase()}`),
    )

    let sortOrder = existing.length
    for (const item of DEFAULT_CATEGORY_SEEDS) {
      const key = `${item.kind}:${item.name.trim().toLowerCase()}`
      if (existingKeys.has(key)) continue
      existingKeys.add(key)
      await this.create({
        userId,
        name: item.name,
        kind: item.kind,
        parentId: null,
        icon: item.icon,
        color: item.color,
        sortOrder: sortOrder++,
        archivedAt: null,
        systemKey: null,
      })
    }
  },

  /**
   * Ensures default transfer categories (`CC Bill` etc.) exist idempotently.
   */
  async ensureTransferCategories(userId: string): Promise<void> {
    const existing = await db.categories.filter((c) => !c.deletedAt && c.kind === 'transfer').toArray()
    const existingKeys = new Set(
      existing.map((c) => cleanEntityName(c.name).toLowerCase()),
    )

    let sortOrder = existing.length
    for (const item of DEFAULT_TRANSFER_CATEGORY_SEEDS) {
      if (existingKeys.has(item.name.toLowerCase())) continue
      existingKeys.add(item.name.toLowerCase())
      await this.create({
        userId,
        name: item.name,
        kind: 'transfer',
        parentId: null,
        icon: item.icon,
        color: item.color,
        sortOrder: sortOrder++,
        archivedAt: null,
        systemKey: null,
      })
    }
  },

  /**
   * Finds an existing non-deleted category by kind + normalized name (stripping emojis)
   * or creates it with matching seed metadata / fallback styling.
   */
  async findOrCreate(
    userId: string,
    kind: CategoryKind,
    rawName: string,
    defaults?: { icon?: string | null; color?: string | null; parentId?: string | null },
  ): Promise<Category> {
    const cleanedName = cleanEntityName(rawName)
    if (!cleanedName) {
      throw new Error('Category name cannot be empty')
    }

    const normalized = cleanedName.toLowerCase()
    const existing = await db.categories
      .filter((c) => !c.deletedAt && c.kind === kind && cleanEntityName(c.name).toLowerCase() === normalized)
      .first()
    if (existing) return existing

    const seedMatch = DEFAULT_CATEGORY_SEEDS.find(
      (s) => s.kind === kind && s.name.toLowerCase() === normalized,
    )
    const count = await db.categories.count()

    return this.create({
      userId,
      name: cleanedName,
      kind,
      parentId: defaults?.parentId ?? null,
      icon: defaults?.icon ?? seedMatch?.icon ?? null,
      color: defaults?.color ?? seedMatch?.color ?? (kind === 'income' ? '#10b981' : kind === 'transfer' ? '#0F766E' : '#3b82f6'),
      sortOrder: count,
      archivedAt: null,
      systemKey: null,
    })
  },
}

export const tagRepo = {
  async getAll(): Promise<Tag[]> {
    return db.tags.filter((t) => !t.deletedAt).toArray()
  },

  async create(data: Omit<Tag, 'id' | 'createdAt' | 'updatedAt' | 'deletedAt' | 'serverSeq' | 'version'>): Promise<Tag> {
    const now = new Date().toISOString()
    const id = uuidv7()
    const tag: Tag = {
      ...data,
      id,
      createdAt: now,
      updatedAt: now,
      deletedAt: null,
      serverSeq: null,
      version: 1,
    }

    await upsertWithOutbox(db.tags, 'tags', tag)
    return tag
  },

  async update(id: string, patch: Partial<Omit<Tag, 'id' | 'userId' | 'createdAt' | 'serverSeq'>>): Promise<Tag> {
    const existing = await db.tags.get(id)
    if (!existing) throw new Error(`Tag not found: ${id}`)

    const now = new Date().toISOString()
    const updated: Tag = {
      ...existing,
      ...patch,
      updatedAt: now,
      version: (existing.version ?? 1) + 1,
    }

    await upsertWithOutbox(db.tags, 'tags', updated)
    return updated
  },

  async delete(id: string): Promise<void> {
    await softDeleteWithOutbox(db.tags, 'tags', id)
  },

  async findOrCreate(userId: string, rawName: string): Promise<Tag> {
    const cleanedName = cleanEntityName(rawName)
    if (!cleanedName) {
      throw new Error('Tag name cannot be empty')
    }
    const normalized = cleanedName.toLowerCase()
    const existing = await db.tags
      .filter((t) => !t.deletedAt && cleanEntityName(t.name).toLowerCase() === normalized)
      .first()
    if (existing) return existing

    return this.create({
      userId,
      name: cleanedName,
      color: null,
    })
  },

  async merge(sourceTagId: string, targetTagId: string): Promise<void> {
    if (sourceTagId === targetTagId) return
    const rows = await db.transactionTags.where('tagId').equals(sourceTagId).toArray()
    const now = new Date().toISOString()
    for (const r of rows) {
      if (r.deletedAt) continue

      const targetRows = await db.transactionTags
        .where('transactionId')
        .equals(r.transactionId)
        .and((x) => x.tagId === targetTagId)
        .toArray()
      const live = targetRows.find((x) => !x.deletedAt)
      const tombstone = targetRows.find((x) => !!x.deletedAt)

      if (live) {
        // Transaction already carries the target tag: just drop the source link.
        await softDeleteWithOutbox(db.transactionTags, 'transaction_tags', r.id)
      } else if (tombstone) {
        // Revive the old target link rather than creating a duplicate pair.
        await upsertWithOutbox(db.transactionTags, 'transaction_tags', {
          ...tombstone,
          deletedAt: null,
          updatedAt: now,
          version: (tombstone.version ?? 1) + 1,
        })
        await softDeleteWithOutbox(db.transactionTags, 'transaction_tags', r.id)
      } else {
        await upsertWithOutbox(db.transactionTags, 'transaction_tags', {
          ...r,
          tagId: targetTagId,
          updatedAt: now,
          version: (r.version ?? 1) + 1,
        })
      }
    }
    await this.delete(sourceTagId)
  },
}
