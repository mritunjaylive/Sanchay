import Dexie, { type Table } from 'dexie'
import type {
  Profile, Account, LoanTerms, Category, Tag, CategorizationRule, Person, PersonEntry, Transaction,
  TransactionTag, TransactionSplit, Attachment, Budget, RecurringRule, RecurringOverride,
  Goal, GoalContribution, SavedFilter, Notification, SubscriptionDecision,
} from '@sanchay/shared'
import type { OutboxEntry, SyncState } from '@sanchay/shared'
import { toServer } from './mapper'

/**
 * Local-only types (not in shared package)
 */
export interface PendingUpload {
  id?: number
  attachmentId: string
  blob: Blob
  storagePath: string
  mimeType: string
  attempt: number
  createdAt: string
}

export interface KVEntry {
  key: string
  value: unknown
}

type TransactionsClearListener = () => void
let _onTransactionsClear: TransactionsClearListener | null = null

/** Registers a listener invoked after `db.transactions.clear()` or `db.wipeAll()`. */
export function registerTransactionsClearListener(listener: TransactionsClearListener | null): void {
  _onTransactionsClear = listener
}

/**
 * Sanchay local database.
 * All synced tables mirror the server schema in camelCase.
 * Sync-specific tables (outbox, syncState, pendingUploads, kv) are local-only.
 *
 * @see Sanchay_spec.md section 7.5
 */
class SanchayDB extends Dexie {
  profiles!: Table<Profile>
  accounts!: Table<Account>
  loanTerms!: Table<LoanTerms>
  categories!: Table<Category>
  tags!: Table<Tag>
  categorizationRules!: Table<CategorizationRule>
  people!: Table<Person>
  personEntries!: Table<PersonEntry>
  transactions!: Table<Transaction>
  transactionTags!: Table<TransactionTag>
  transactionSplits!: Table<TransactionSplit>
  attachments!: Table<Attachment>
  budgets!: Table<Budget>
  recurringRules!: Table<RecurringRule>
  recurringOverrides!: Table<RecurringOverride>
  goals!: Table<Goal>
  goalContributions!: Table<GoalContribution>
  savedFilters!: Table<SavedFilter>
  notifications!: Table<Notification>
  subscriptionDecisions!: Table<SubscriptionDecision>
  fxRates!: Table<{ date: string; quote: string; ratePerUsd: number }>

  // Local-only tables
  outbox!: Table<OutboxEntry>
  syncState!: Table<SyncState>
  pendingUploads!: Table<PendingUpload>
  kv!: Table<KVEntry>

  constructor() {
    super('sanchay')

    /**
     * Version 1: initial schema
     * Format: "primaryKey, [compound], *multiEntry"
     * @see Sanchay_spec.md section 7.5
     */
    this.version(1).stores({
      // Synced tables
      profiles: 'id, userId, updatedAt',
      accounts: 'id, userId, kind, updatedAt, archivedAt, sortOrder',
      loanTerms: 'id, accountId, userId, updatedAt',
      categories: 'id, userId, kind, parentId, updatedAt, archivedAt, sortOrder',
      tags: 'id, userId, updatedAt',
      transactions: [
        'id',
        'userId',
        'occurredOn',
        'updatedAt',
        '[accountId+occurredOn]',
        '[categoryId+occurredOn]',
        '[type+occurredOn]',
        'payee',
        'recurringRuleId',
        'deletedAt',
      ].join(', '),
      transactionTags: 'id, transactionId, tagId, updatedAt',
      attachments: 'id, transactionId, uploadState, updatedAt',
      budgets: 'id, categoryId, effectiveFrom, userId, updatedAt',
      recurringRules: 'id, userId, mode, updatedAt',
      recurringOverrides: 'id, ruleId, occurrenceDate, updatedAt',
      goals: 'id, userId, updatedAt, completedAt',
      goalContributions: 'id, goalId, occurredOn, updatedAt',
      savedFilters: 'id, userId, updatedAt',
      notifications: 'id, userId, readAt, dedupeKey, updatedAt',
      fxRates: '[date+quote], date, quote',

      // Local-only tables
      outbox: '++id, table, rowId, updatedAt, attempt',
      syncState: 'table',
      pendingUploads: '++id, attachmentId, attempt',
      kv: 'key',
    })

    /**
     * Version 2: P0-B — Fix broken profile rows where id !== userId.
     *
     * The previous profileRepo.update() created profiles with id = uuidv7(),
     * which violated the server FK (profiles.id references auth.users.id).
     * This migration re-keys such rows to id = userId and removes/rewrites
     * their outbox entries.
     */
    this.version(2)
      .stores({
        // Same schema — no structural changes, just data migration
        profiles: 'id, userId, updatedAt',
        accounts: 'id, userId, kind, updatedAt, archivedAt, sortOrder',
        loanTerms: 'id, accountId, userId, updatedAt',
        categories: 'id, userId, kind, parentId, updatedAt, archivedAt, sortOrder',
        tags: 'id, userId, updatedAt',
        transactions: [
          'id',
          'userId',
          'occurredOn',
          'updatedAt',
          '[accountId+occurredOn]',
          '[categoryId+occurredOn]',
          '[type+occurredOn]',
          'payee',
          'recurringRuleId',
          'deletedAt',
        ].join(', '),
        transactionTags: 'id, transactionId, tagId, updatedAt',
        attachments: 'id, transactionId, uploadState, updatedAt',
        budgets: 'id, categoryId, effectiveFrom, userId, updatedAt',
        recurringRules: 'id, userId, mode, updatedAt',
        recurringOverrides: 'id, ruleId, occurrenceDate, updatedAt',
        goals: 'id, userId, updatedAt, completedAt',
        goalContributions: 'id, goalId, occurredOn, updatedAt',
        savedFilters: 'id, userId, updatedAt',
        notifications: 'id, userId, readAt, dedupeKey, updatedAt',
        fxRates: '[date+quote], date, quote',
        outbox: '++id, table, rowId, updatedAt, attempt',
        syncState: 'table',
        pendingUploads: '++id, attachmentId, attempt',
        kv: 'key',
      })
      .upgrade(async (tx) => {
        // Find profiles where id !== userId (the broken ones)
        const broken = await tx.table('profiles').filter((p: Profile) => p.id !== p.userId).toArray() as Profile[]

        for (const profile of broken) {
          const correctId = profile.userId

          // Check if a correct row already exists (e.g. created after a previous fix attempt)
          const existing = await tx.table('profiles').get(correctId) as Profile | undefined
          if (!existing) {
            // Re-key the profile
            await tx.table('profiles').delete(profile.id)
            await tx.table('profiles').put({ ...profile, id: correctId })
          } else {
            // Keep the one with a later updatedAt or higher version
            const winner =
              existing.version >= profile.version ? existing : { ...profile, id: correctId }
            await tx.table('profiles').delete(profile.id)
            await tx.table('profiles').put(winner)
          }

          // Remove stale outbox entries for the old (wrong) id and add a corrected one
          await tx.table('outbox')
            .where('table').equals('profiles')
            .filter((e: OutboxEntry) => e.rowId === profile.id)
            .delete()

          // ...and queue the re-keyed profile so it actually reaches the server.
          const rekeyed = await tx.table('profiles').get(correctId) as Profile | undefined
          if (rekeyed) {
            await tx.table('outbox').add({
              table: 'profiles',
              rowId: correctId,
              op: 'upsert',
              snapshot: toServer(rekeyed as unknown as Record<string, unknown>),
              updatedAt: rekeyed.updatedAt,
              attempt: 0,
              attempts: 0,
              lastError: null,
              lastAttemptAt: null,
              status: 'pending',
            })
          }
        }
      })

    /**
     * Version 3: P0-E — Outbox quarantine schema.
     * Adds status index and fields (attempts, lastError, lastAttemptAt, status)
     * so failed/poison rows can be isolated without blocking sync.
     */
    this.version(3)
      .stores({
        profiles: 'id, userId, updatedAt',
        accounts: 'id, userId, kind, updatedAt, archivedAt, sortOrder',
        loanTerms: 'id, accountId, userId, updatedAt',
        categories: 'id, userId, kind, parentId, updatedAt, archivedAt, sortOrder',
        tags: 'id, userId, updatedAt',
        transactions: [
          'id',
          'userId',
          'occurredOn',
          'updatedAt',
          '[accountId+occurredOn]',
          '[categoryId+occurredOn]',
          '[type+occurredOn]',
          'payee',
          'recurringRuleId',
          'deletedAt',
        ].join(', '),
        transactionTags: 'id, transactionId, tagId, updatedAt',
        attachments: 'id, transactionId, uploadState, updatedAt',
        budgets: 'id, categoryId, effectiveFrom, userId, updatedAt',
        recurringRules: 'id, userId, mode, updatedAt',
        recurringOverrides: 'id, ruleId, occurrenceDate, updatedAt',
        goals: 'id, userId, updatedAt, completedAt',
        goalContributions: 'id, goalId, occurredOn, updatedAt',
        savedFilters: 'id, userId, updatedAt',
        notifications: 'id, userId, readAt, dedupeKey, updatedAt',
        fxRates: '[date+quote], date, quote',
        outbox: '++id, table, rowId, updatedAt, attempt, status',
        syncState: 'table',
        pendingUploads: '++id, attachmentId, attempt',
        kv: 'key',
      })
      .upgrade(async (tx) => {
        await tx.table('outbox').toCollection().modify((entry: OutboxEntry) => {
          if (!entry.status) entry.status = 'pending'
          if (entry.attempts === undefined) entry.attempts = entry.attempt || 0
          if (entry.lastError === undefined) entry.lastError = null
          if (entry.lastAttemptAt === undefined) entry.lastAttemptAt = null
        })
      })

    /**
     * Version 4: Add `transactionSplits` store for granular split transactions (ADR-0004).
     */
    this.version(4).stores({
      profiles: 'id, userId, updatedAt',
      accounts: 'id, userId, kind, updatedAt, archivedAt, sortOrder',
      loanTerms: 'id, accountId, userId, updatedAt',
      categories: 'id, userId, kind, parentId, updatedAt, archivedAt, sortOrder',
      tags: 'id, userId, updatedAt',
      transactions: [
        'id',
        'userId',
        'occurredOn',
        'updatedAt',
        '[accountId+occurredOn]',
        '[categoryId+occurredOn]',
        '[type+occurredOn]',
        'payee',
        'recurringRuleId',
        'deletedAt',
      ].join(', '),
      transactionTags: 'id, transactionId, tagId, updatedAt',
      transactionSplits: 'id, transactionId, categoryId, updatedAt, deletedAt',
      attachments: 'id, transactionId, uploadState, updatedAt',
      budgets: 'id, categoryId, effectiveFrom, userId, updatedAt',
      recurringRules: 'id, userId, mode, updatedAt',
      recurringOverrides: 'id, ruleId, occurrenceDate, updatedAt',
      goals: 'id, userId, updatedAt, completedAt',
      goalContributions: 'id, goalId, occurredOn, updatedAt',
      savedFilters: 'id, userId, updatedAt',
      notifications: 'id, userId, readAt, dedupeKey, updatedAt',
      fxRates: '[date+quote], date, quote',
      outbox: '++id, table, rowId, updatedAt, attempt, status',
      syncState: 'table',
      pendingUploads: '++id, attachmentId, attempt',
      kv: 'key',
    })

    /**
     * Version 5: Add `categorizationRules` store for auto-categorization rules.
     */
    this.version(5).stores({
      profiles: 'id, userId, updatedAt',
      accounts: 'id, userId, kind, updatedAt, archivedAt, sortOrder',
      loanTerms: 'id, accountId, userId, updatedAt',
      categories: 'id, userId, kind, parentId, updatedAt, archivedAt, sortOrder',
      tags: 'id, userId, updatedAt',
      categorizationRules: 'id, userId, priority, enabled, updatedAt',
      transactions: [
        'id',
        'userId',
        'occurredOn',
        'updatedAt',
        '[accountId+occurredOn]',
        '[categoryId+occurredOn]',
        '[type+occurredOn]',
        'payee',
        'recurringRuleId',
        'deletedAt',
      ].join(', '),
      transactionTags: 'id, transactionId, tagId, updatedAt',
      transactionSplits: 'id, transactionId, categoryId, updatedAt, deletedAt',
      attachments: 'id, transactionId, uploadState, updatedAt',
      budgets: 'id, categoryId, effectiveFrom, userId, updatedAt',
      recurringRules: 'id, userId, mode, updatedAt',
      recurringOverrides: 'id, ruleId, occurrenceDate, updatedAt',
      goals: 'id, userId, updatedAt, completedAt',
      goalContributions: 'id, goalId, occurredOn, updatedAt',
      savedFilters: 'id, userId, updatedAt',
      notifications: 'id, userId, readAt, dedupeKey, updatedAt',
      fxRates: '[date+quote], date, quote',
      outbox: '++id, table, rowId, updatedAt, attempt, status',
      syncState: 'table',
      pendingUploads: '++id, attachmentId, attempt',
      kv: 'key',
    })

    /**
     * Version 6: Add `people` store and `personId` index on `transactions` for People/IOU ledger.
     */
    this.version(6).stores({
      profiles: 'id, userId, updatedAt',
      accounts: 'id, userId, kind, updatedAt, archivedAt, sortOrder',
      loanTerms: 'id, accountId, userId, updatedAt',
      categories: 'id, userId, kind, parentId, updatedAt, archivedAt, sortOrder',
      tags: 'id, userId, updatedAt',
      categorizationRules: 'id, userId, priority, enabled, updatedAt',
      people: 'id, userId, updatedAt, deletedAt',
      transactions: [
        'id',
        'userId',
        'occurredOn',
        'updatedAt',
        '[accountId+occurredOn]',
        '[categoryId+occurredOn]',
        '[type+occurredOn]',
        'payee',
        'recurringRuleId',
        'personId',
        'deletedAt',
      ].join(', '),
      transactionTags: 'id, transactionId, tagId, updatedAt',
      transactionSplits: 'id, transactionId, categoryId, updatedAt, deletedAt',
      attachments: 'id, transactionId, uploadState, updatedAt',
      budgets: 'id, categoryId, effectiveFrom, userId, updatedAt',
      recurringRules: 'id, userId, mode, updatedAt',
      recurringOverrides: 'id, ruleId, occurrenceDate, updatedAt',
      goals: 'id, userId, updatedAt, completedAt',
      goalContributions: 'id, goalId, occurredOn, updatedAt',
      savedFilters: 'id, userId, updatedAt',
      notifications: 'id, userId, readAt, dedupeKey, updatedAt',
      fxRates: '[date+quote], date, quote',
      outbox: '++id, table, rowId, updatedAt, attempt, status',
      syncState: 'table',
      pendingUploads: '++id, attachmentId, attempt',
      kv: 'key',
    })

    /**
     * Version 7: Add `[table+rowId]` compound index on `outbox` for O(1) coalescing lookups.
     */
    // Register version 7...
    this.version(7).stores({
      profiles: 'id, userId, updatedAt',
      accounts: 'id, userId, kind, updatedAt, archivedAt, sortOrder',
      loanTerms: 'id, accountId, userId, updatedAt',
      categories: 'id, userId, kind, parentId, updatedAt, archivedAt, sortOrder',
      tags: 'id, userId, updatedAt',
      categorizationRules: 'id, userId, priority, enabled, updatedAt',
      people: 'id, userId, updatedAt, deletedAt',
      transactions: [
        'id',
        'userId',
        'occurredOn',
        'updatedAt',
        '[accountId+occurredOn]',
        '[categoryId+occurredOn]',
        '[type+occurredOn]',
        'payee',
        'recurringRuleId',
        'personId',
        'deletedAt',
      ].join(', '),
      transactionTags: 'id, transactionId, tagId, updatedAt',
      transactionSplits: 'id, transactionId, categoryId, updatedAt, deletedAt',
      attachments: 'id, transactionId, uploadState, updatedAt',
      budgets: 'id, categoryId, effectiveFrom, userId, updatedAt',
      recurringRules: 'id, userId, mode, updatedAt',
      recurringOverrides: 'id, ruleId, occurrenceDate, updatedAt',
      goals: 'id, userId, updatedAt, completedAt',
      goalContributions: 'id, goalId, occurredOn, updatedAt',
      savedFilters: 'id, userId, updatedAt',
      notifications: 'id, userId, readAt, dedupeKey, updatedAt',
      fxRates: '[date+quote], date, quote',
      outbox: '++id, table, rowId, [table+rowId], updatedAt, attempt, status',
      syncState: 'table',
      pendingUploads: '++id, attachmentId, attempt',
      kv: 'key',
    })

    /**
     * Version 8: Add `[deletedAt+id]` compound index on `transactions` for keyset-paged
     * Trash queries and chunked bulk operations (additive index only; IndexedDB ignores null keys).
     */
    this.version(8).stores({
      profiles: 'id, userId, updatedAt',
      accounts: 'id, userId, kind, updatedAt, archivedAt, sortOrder',
      loanTerms: 'id, accountId, userId, updatedAt',
      categories: 'id, userId, kind, parentId, updatedAt, archivedAt, sortOrder',
      tags: 'id, userId, updatedAt',
      categorizationRules: 'id, userId, priority, enabled, updatedAt',
      people: 'id, userId, updatedAt, deletedAt',
      transactions: [
        'id',
        'userId',
        'occurredOn',
        'updatedAt',
        '[accountId+occurredOn]',
        '[categoryId+occurredOn]',
        '[type+occurredOn]',
        'payee',
        'recurringRuleId',
        'personId',
        'deletedAt',
        '[deletedAt+id]',
      ].join(', '),
      transactionTags: 'id, transactionId, tagId, updatedAt',
      transactionSplits: 'id, transactionId, categoryId, updatedAt, deletedAt',
      attachments: 'id, transactionId, uploadState, updatedAt',
      budgets: 'id, categoryId, effectiveFrom, userId, updatedAt',
      recurringRules: 'id, userId, mode, updatedAt',
      recurringOverrides: 'id, ruleId, occurrenceDate, updatedAt',
      goals: 'id, userId, updatedAt, completedAt',
      goalContributions: 'id, goalId, occurredOn, updatedAt',
      savedFilters: 'id, userId, updatedAt',
      notifications: 'id, userId, readAt, dedupeKey, updatedAt',
      fxRates: '[date+quote], date, quote',
      outbox: '++id, table, rowId, [table+rowId], updatedAt, attempt, status',
      syncState: 'table',
      pendingUploads: '++id, attachmentId, attempt',
      kv: 'key',
    })

    /**
     * Version 9: Add `personEntries` store for account-less IOU entries.
     */
    this.version(9).stores({
      profiles: 'id, userId, updatedAt',
      accounts: 'id, userId, kind, updatedAt, archivedAt, sortOrder',
      loanTerms: 'id, accountId, userId, updatedAt',
      categories: 'id, userId, kind, parentId, updatedAt, archivedAt, sortOrder',
      tags: 'id, userId, updatedAt',
      categorizationRules: 'id, userId, priority, enabled, updatedAt',
      people: 'id, userId, updatedAt, deletedAt',
      personEntries: 'id, userId, personId, occurredOn, updatedAt, deletedAt, importKey, importBatchId',
      transactions: [
        'id',
        'userId',
        'occurredOn',
        'updatedAt',
        '[accountId+occurredOn]',
        '[categoryId+occurredOn]',
        '[type+occurredOn]',
        'payee',
        'recurringRuleId',
        'personId',
        'deletedAt',
        '[deletedAt+id]',
      ].join(', '),
      transactionTags: 'id, transactionId, tagId, updatedAt',
      transactionSplits: 'id, transactionId, categoryId, updatedAt, deletedAt',
      attachments: 'id, transactionId, uploadState, updatedAt',
      budgets: 'id, categoryId, effectiveFrom, userId, updatedAt',
      recurringRules: 'id, userId, mode, updatedAt',
      recurringOverrides: 'id, ruleId, occurrenceDate, updatedAt',
      goals: 'id, userId, updatedAt, completedAt',
      goalContributions: 'id, goalId, occurredOn, updatedAt',
      savedFilters: 'id, userId, updatedAt',
      notifications: 'id, userId, readAt, dedupeKey, updatedAt',
      fxRates: '[date+quote], date, quote',
      outbox: '++id, table, rowId, [table+rowId], updatedAt, attempt, status',
      syncState: 'table',
      pendingUploads: '++id, attachmentId, attempt',
      kv: 'key',
    })

    /**
     * Version 10: Optional `lastReconciledAt` field on accounts.
     * Deliberately leaves existing rows untouched (undefined instead of null) so an
     * offline client that upgrades from v9 and edits an account before pulling does
     * not send `last_reconciled_at: null` and overwrite the server's value.
     */
    this.version(10).stores({
      profiles: 'id, userId, updatedAt',
      accounts: 'id, userId, kind, updatedAt, archivedAt, sortOrder',
      loanTerms: 'id, accountId, userId, updatedAt',
      categories: 'id, userId, kind, parentId, updatedAt, archivedAt, sortOrder',
      tags: 'id, userId, updatedAt',
      categorizationRules: 'id, userId, priority, enabled, updatedAt',
      people: 'id, userId, updatedAt, deletedAt',
      personEntries: 'id, userId, personId, occurredOn, updatedAt, deletedAt, importKey, importBatchId',
      transactions: [
        'id',
        'userId',
        'occurredOn',
        'updatedAt',
        '[accountId+occurredOn]',
        '[categoryId+occurredOn]',
        '[type+occurredOn]',
        'payee',
        'recurringRuleId',
        'personId',
        'deletedAt',
        '[deletedAt+id]',
      ].join(', '),
      transactionTags: 'id, transactionId, tagId, updatedAt',
      transactionSplits: 'id, transactionId, categoryId, updatedAt, deletedAt',
      attachments: 'id, transactionId, uploadState, updatedAt',
      budgets: 'id, categoryId, effectiveFrom, userId, updatedAt',
      recurringRules: 'id, userId, mode, updatedAt',
      recurringOverrides: 'id, ruleId, occurrenceDate, updatedAt',
      goals: 'id, userId, updatedAt, completedAt',
      goalContributions: 'id, goalId, occurredOn, updatedAt',
      savedFilters: 'id, userId, updatedAt',
      notifications: 'id, userId, readAt, dedupeKey, updatedAt',
      fxRates: '[date+quote], date, quote',
      outbox: '++id, table, rowId, [table+rowId], updatedAt, attempt, status',
      syncState: 'table',
      pendingUploads: '++id, attachmentId, attempt',
      kv: 'key',
    })

    /**
     * Version 11: Add `subscriptionDecisions` store for synced Ignore /
     * Not-a-subscription decisions from subscription detection.
     */
    this.version(11).stores({
      profiles: 'id, userId, updatedAt',
      accounts: 'id, userId, kind, updatedAt, archivedAt, sortOrder',
      loanTerms: 'id, accountId, userId, updatedAt',
      categories: 'id, userId, kind, parentId, updatedAt, archivedAt, sortOrder',
      tags: 'id, userId, updatedAt',
      categorizationRules: 'id, userId, priority, enabled, updatedAt',
      people: 'id, userId, updatedAt, deletedAt',
      personEntries: 'id, userId, personId, occurredOn, updatedAt, deletedAt, importKey, importBatchId',
      transactions: [
        'id',
        'userId',
        'occurredOn',
        'updatedAt',
        '[accountId+occurredOn]',
        '[categoryId+occurredOn]',
        '[type+occurredOn]',
        'payee',
        'recurringRuleId',
        'personId',
        'deletedAt',
        '[deletedAt+id]',
      ].join(', '),
      transactionTags: 'id, transactionId, tagId, updatedAt',
      transactionSplits: 'id, transactionId, categoryId, updatedAt, deletedAt',
      attachments: 'id, transactionId, uploadState, updatedAt',
      budgets: 'id, categoryId, effectiveFrom, userId, updatedAt',
      recurringRules: 'id, userId, mode, updatedAt',
      recurringOverrides: 'id, ruleId, occurrenceDate, updatedAt',
      subscriptionDecisions: 'id, userId, fingerprint, decision, updatedAt, deletedAt',
      goals: 'id, userId, updatedAt, completedAt',
      goalContributions: 'id, goalId, occurredOn, updatedAt',
      savedFilters: 'id, userId, updatedAt',
      notifications: 'id, userId, readAt, dedupeKey, updatedAt',
      fxRates: '[date+quote], date, quote',
      outbox: '++id, table, rowId, [table+rowId], updatedAt, attempt, status',
      syncState: 'table',
      pendingUploads: '++id, attachmentId, attempt',
      kv: 'key',
    })

    /**
     * Version 12: Synced profile avatar metadata (`avatarPath`, `avatarUpdatedAt`).
     * No schema index changes and no backfill — existing profiles keep `undefined`
     * so offline edits on freshly-upgraded clients cannot send `avatar_path: null`
     * and erase a server avatar.
     */
    this.version(12).stores({
      profiles: 'id, userId, updatedAt',
      accounts: 'id, userId, kind, updatedAt, archivedAt, sortOrder',
      loanTerms: 'id, accountId, userId, updatedAt',
      categories: 'id, userId, kind, parentId, updatedAt, archivedAt, sortOrder',
      tags: 'id, userId, updatedAt',
      categorizationRules: 'id, userId, priority, enabled, updatedAt',
      people: 'id, userId, updatedAt, deletedAt',
      personEntries: 'id, userId, personId, occurredOn, updatedAt, deletedAt, importKey, importBatchId',
      transactions: [
        'id',
        'userId',
        'occurredOn',
        'updatedAt',
        '[accountId+occurredOn]',
        '[categoryId+occurredOn]',
        '[type+occurredOn]',
        'payee',
        'recurringRuleId',
        'personId',
        'deletedAt',
        '[deletedAt+id]',
      ].join(', '),
      transactionTags: 'id, transactionId, tagId, updatedAt',
      transactionSplits: 'id, transactionId, categoryId, updatedAt, deletedAt',
      attachments: 'id, transactionId, uploadState, updatedAt',
      budgets: 'id, categoryId, effectiveFrom, userId, updatedAt',
      recurringRules: 'id, userId, mode, updatedAt',
      recurringOverrides: 'id, ruleId, occurrenceDate, updatedAt',
      subscriptionDecisions: 'id, userId, fingerprint, decision, updatedAt, deletedAt',
      goals: 'id, userId, updatedAt, completedAt',
      goalContributions: 'id, goalId, occurredOn, updatedAt',
      savedFilters: 'id, userId, updatedAt',
      notifications: 'id, userId, readAt, dedupeKey, updatedAt',
      fxRates: '[date+quote], date, quote',
      outbox: '++id, table, rowId, [table+rowId], updatedAt, attempt, status',
      syncState: 'table',
      pendingUploads: '++id, attachmentId, attempt',
      kv: 'key',
    })

    /**
     * Version 13: Server-managed profile usernames (`username`, `usernameChangedAt`).
     * No schema index changes and no backfill — existing profiles keep `undefined`
     * until synced from the server. Outbox/server sync strip these fields on push.
     */
    this.version(13).stores({
      profiles: 'id, userId, updatedAt',
      accounts: 'id, userId, kind, updatedAt, archivedAt, sortOrder',
      loanTerms: 'id, accountId, userId, updatedAt',
      categories: 'id, userId, kind, parentId, updatedAt, archivedAt, sortOrder',
      tags: 'id, userId, updatedAt',
      categorizationRules: 'id, userId, priority, enabled, updatedAt',
      people: 'id, userId, updatedAt, deletedAt',
      personEntries: 'id, userId, personId, occurredOn, updatedAt, deletedAt, importKey, importBatchId',
      transactions: [
        'id',
        'userId',
        'occurredOn',
        'updatedAt',
        '[accountId+occurredOn]',
        '[categoryId+occurredOn]',
        '[type+occurredOn]',
        'payee',
        'recurringRuleId',
        'personId',
        'deletedAt',
        '[deletedAt+id]',
      ].join(', '),
      transactionTags: 'id, transactionId, tagId, updatedAt',
      transactionSplits: 'id, transactionId, categoryId, updatedAt, deletedAt',
      attachments: 'id, transactionId, uploadState, updatedAt',
      budgets: 'id, categoryId, effectiveFrom, userId, updatedAt',
      recurringRules: 'id, userId, mode, updatedAt',
      recurringOverrides: 'id, ruleId, occurrenceDate, updatedAt',
      subscriptionDecisions: 'id, userId, fingerprint, decision, updatedAt, deletedAt',
      goals: 'id, userId, updatedAt, completedAt',
      goalContributions: 'id, goalId, occurredOn, updatedAt',
      savedFilters: 'id, userId, updatedAt',
      notifications: 'id, userId, readAt, dedupeKey, updatedAt',
      fxRates: '[date+quote], date, quote',
      outbox: '++id, table, rowId, [table+rowId], updatedAt, attempt, status',
      syncState: 'table',
      pendingUploads: '++id, attachmentId, attempt',
      kv: 'key',
    })

    // Watch for full-table transactions.clear() via DBCore deleteRange so the
    // in-memory transaction store resets cleanly even outside wipeAll().
    this.use({
      stack: 'dbcore',
      name: 'transactionsClearWatcher',
      create(downlevelDatabase) {
        return {
          ...downlevelDatabase,
          table(tableName: string) {
            const downlevelTable = downlevelDatabase.table(tableName)
            if (tableName !== 'transactions') return downlevelTable
            return {
              ...downlevelTable,
              mutate(req) {
                const promise = downlevelTable.mutate(req)
                if (req.type === 'deleteRange' && req.range.type === 3) {
                  return promise.then((res) => {
                    _onTransactionsClear?.()
                    return res
                  })
                }
                return promise
              },
            }
          },
        }
      },
    })
  }

  /** Wipe all local IndexedDB tables and app-level caches cleanly. */
  async wipeAll(): Promise<void> {
    await this.transaction('rw', this.tables, async () => {
      for (const table of this.tables) {
        await table.clear()
      }
    })
    _onTransactionsClear?.()
    if (typeof localStorage !== 'undefined') {
      try {
        const toRemove: string[] = []
        for (let i = 0; i < localStorage.length; i++) {
          const k = localStorage.key(i)
          if (k && k.startsWith('sanchay_home_cache_')) toRemove.push(k)
        }
        for (const k of toRemove) localStorage.removeItem(k)
      } catch {
        // Ignore storage errors
      }
    }
    if (typeof caches !== 'undefined') {
      await Promise.all([
        caches.delete('sanchay-receipts').catch(() => false),
        caches.delete('sanchay-avatars').catch(() => false),
        caches.delete('sanchay-share-target').catch(() => false),
      ])
    }
  }
}

export const db = new SanchayDB()

/** Get storage usage estimate. */
export async function getStorageEstimate(): Promise<{ usageBytes: number; quotaBytes: number }> {
  try {
    if (typeof navigator === 'undefined' || !navigator.storage?.estimate) return { usageBytes: 0, quotaBytes: 0 }
    const estimate = await navigator.storage.estimate()
    return {
      usageBytes: estimate.usage ?? 0,
      quotaBytes: estimate.quota ?? 0,
    }
  } catch {
    return { usageBytes: 0, quotaBytes: 0 }
  }
}
