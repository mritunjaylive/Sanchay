/**
 * lib/backup.ts — Full JSON & PBKDF2/AES-GCM encrypted (.sanchay.enc) backup helpers.
 *
 * Uses crypto.worker.ts via encryptWithPassphrase/decryptWithPassphrase (600k PBKDF2),
 * validates restored records against @sanchay/shared Zod schemas, clears stale serverSeq,
 * and writes inside a single atomic Dexie transaction via bulkUpsertWithOutbox.
 */

import { db } from '../db/db'
import { bulkUpsertWithOutbox, notifyOutboxWrite, type SyncableEntity } from '../db/outboxHelper'
import {
  BACKUP_MIN_PASSPHRASE_LENGTH,
  BACKUP_PBKDF2_ITERATIONS,
  decryptWithPassphrase,
  encryptWithCryptoKey,
  encryptWithPassphrase,
} from './crypto'
import type { Table } from 'dexie'
import {
  accountSchema,
  attachmentSchema,
  budgetSchema,
  categorizationRuleSchema,
  categorySchema,
  goalContributionSchema,
  goalSchema,
  loanTermsSchema,
  personEntrySchema,
  personSchema,
  profileSchema,
  recurringOverrideSchema,
  recurringRuleSchema,
  savedFilterSchema,
  subscriptionDecisionSchema,
  tagSchema,
  transactionSchema,
  transactionSplitSchema,
  transactionTagSchema,
  type Attachment,
} from '@sanchay/shared'
import type { TableName } from '@sanchay/shared/tables'
import type { ZodTypeAny } from 'zod'

export interface SanchayBackupPayload {
  format?: string
  exportedAt: string
  version: number
  profiles?: Array<Record<string, unknown>>
  accounts?: Array<Record<string, unknown>>
  loanTerms?: Array<Record<string, unknown>>
  categories?: Array<Record<string, unknown>>
  tags?: Array<Record<string, unknown>>
  categorizationRules?: Array<Record<string, unknown>>
  people?: Array<Record<string, unknown>>
  personEntries?: Array<Record<string, unknown>>
  transactions?: Array<Record<string, unknown>>
  transactionTags?: Array<Record<string, unknown>>
  transactionSplits?: Array<Record<string, unknown>>
  attachments?: Array<Record<string, unknown>>
  budgets?: Array<Record<string, unknown>>
  recurringRules?: Array<Record<string, unknown>>
  recurringOverrides?: Array<Record<string, unknown>>
  subscriptionDecisions?: Array<Record<string, unknown>>
  goals?: Array<Record<string, unknown>>
  goalContributions?: Array<Record<string, unknown>>
  savedFilters?: Array<Record<string, unknown>>
}

export interface BackupRestoreSummary {
  exportedAt: string
  profiles: number
  accounts: number
  categories: number
  transactions: number
  budgets: number
  goals: number
  totalRows: number
  skippedCrossAccountAttachments?: number
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const VALIDATION_PLACEHOLDER_UUID = '00000000-0000-4000-8000-000000000000'

function isLocalOnlyAttachmentPath(path: unknown): boolean {
  return String(path ?? '').startsWith('local-only/')
}

function isCrossAccountRemoteAttachmentPath(
  path: unknown,
  currentUserId: string | undefined,
): boolean {
  if (!currentUserId) return false
  const storagePath = String(path ?? '').trim()
  if (!storagePath || isLocalOnlyAttachmentPath(storagePath)) return false
  const slashIdx = storagePath.indexOf('/')
  if (slashIdx <= 0) return false
  const ownerPrefix = storagePath.slice(0, slashIdx)
  return UUID_RE.test(ownerPrefix) && ownerPrefix.toLowerCase() !== currentUserId.toLowerCase()
}

export async function collectFullBackupPayload(): Promise<SanchayBackupPayload> {
  return {
    format: 'sanchay-backup',
    exportedAt: new Date().toISOString(),
    version: 2,
    profiles: (await db.profiles.toArray()) as unknown as Array<Record<string, unknown>>,
    accounts: (await db.accounts.toArray()) as unknown as Array<Record<string, unknown>>,
    loanTerms: (await db.loanTerms.toArray()) as unknown as Array<Record<string, unknown>>,
    categories: (await db.categories.toArray()) as unknown as Array<Record<string, unknown>>,
    tags: (await db.tags.toArray()) as unknown as Array<Record<string, unknown>>,
    categorizationRules: (await db.categorizationRules.toArray()) as unknown as Array<Record<string, unknown>>,
    people: (await db.people.toArray()) as unknown as Array<Record<string, unknown>>,
    personEntries: (await db.personEntries.toArray()) as unknown as Array<Record<string, unknown>>,
    transactions: (await db.transactions.toArray()) as unknown as Array<Record<string, unknown>>,
    transactionTags: (await db.transactionTags.toArray()) as unknown as Array<Record<string, unknown>>,
    transactionSplits: (await db.transactionSplits.toArray()) as unknown as Array<Record<string, unknown>>,
    attachments: (await db.attachments.toArray()).filter(
      (a) => !isLocalOnlyAttachmentPath(a.storagePath),
    ) as unknown as Array<Record<string, unknown>>,
    budgets: (await db.budgets.toArray()) as unknown as Array<Record<string, unknown>>,
    recurringRules: (await db.recurringRules.toArray()) as unknown as Array<Record<string, unknown>>,
    recurringOverrides: (await db.recurringOverrides.toArray()) as unknown as Array<Record<string, unknown>>,
    subscriptionDecisions: (await db.subscriptionDecisions.toArray()) as unknown as Array<Record<string, unknown>>,
    goals: (await db.goals.toArray()) as unknown as Array<Record<string, unknown>>,
    goalContributions: (await db.goalContributions.toArray()) as unknown as Array<Record<string, unknown>>,
    savedFilters: (await db.savedFilters.toArray()) as unknown as Array<Record<string, unknown>>,
  }
}

export async function createEncryptedBackup(passphrase: string): Promise<string> {
  if (passphrase.length < BACKUP_MIN_PASSPHRASE_LENGTH) {
    throw new Error(`Passphrase must be at least ${BACKUP_MIN_PASSPHRASE_LENGTH} characters`)
  }
  const payload = await collectFullBackupPayload()
  return encryptWithPassphrase(JSON.stringify(payload), passphrase, BACKUP_PBKDF2_ITERATIONS)
}

/**
 * Creates a `.sanchay.enc` backup using a pre-derived non-extractable CryptoKey.
 * The output uses the standard v1 envelope so it remains restorable with the password alone.
 */
export async function createEncryptedBackupWithKey(
  key: CryptoKey,
  salt: Uint8Array,
  iterations: number,
): Promise<string> {
  const payload = await collectFullBackupPayload()
  return encryptWithCryptoKey(JSON.stringify(payload), key, salt, iterations)
}

export function summarizeBackupPayload(payload: SanchayBackupPayload): BackupRestoreSummary {
  const tables = [
    payload.profiles,
    payload.accounts,
    payload.loanTerms,
    payload.categories,
    payload.tags,
    payload.categorizationRules,
    payload.people,
    payload.personEntries,
    payload.recurringRules,
    payload.recurringOverrides,
    payload.subscriptionDecisions,
    payload.goals,
    payload.transactions,
    payload.transactionTags,
    payload.transactionSplits,
    payload.attachments,
    payload.budgets,
    payload.goalContributions,
    payload.savedFilters,
  ]
  const totalRows = tables.reduce(
    (sum, list) => sum + (Array.isArray(list) ? list.filter((r) => r && typeof r['id'] === 'string').length : 0),
    0,
  )
  return {
    exportedAt: payload.exportedAt || '',
    profiles: Array.isArray(payload.profiles) ? payload.profiles.length : 0,
    accounts: Array.isArray(payload.accounts) ? payload.accounts.length : 0,
    categories: Array.isArray(payload.categories) ? payload.categories.length : 0,
    transactions: Array.isArray(payload.transactions) ? payload.transactions.length : 0,
    budgets: Array.isArray(payload.budgets) ? payload.budgets.length : 0,
    goals: Array.isArray(payload.goals) ? payload.goals.length : 0,
    totalRows,
  }
}

export function parseJsonBackup(jsonText: string): SanchayBackupPayload {
  const parsed = JSON.parse(jsonText) as SanchayBackupPayload
  if (
    !parsed ||
    typeof parsed !== 'object' ||
    typeof parsed.version !== 'number' ||
    (!Array.isArray(parsed.accounts) &&
      !Array.isArray(parsed.transactions) &&
      !Array.isArray(parsed.categories))
  ) {
    throw new Error('File is not a valid Sanchay JSON backup')
  }
  return parsed
}

export async function parseEncryptedBackup(
  encryptedText: string,
  passphrase: string,
): Promise<SanchayBackupPayload> {
  const plaintext = await decryptWithPassphrase(encryptedText, passphrase)
  const parsed = JSON.parse(plaintext) as SanchayBackupPayload
  if (!parsed || typeof parsed !== 'object' || typeof parsed.version !== 'number') {
    throw new Error('Decrypted file is not a valid Sanchay backup')
  }
  return parsed
}

function validateAndNormalizeRow(
  rawRow: Record<string, unknown>,
  schema: ZodTypeAny,
  tableName: TableName,
  currentUserId: string | undefined,
  now: string,
): SyncableEntity & Record<string, unknown> {
  if (!rawRow || typeof rawRow !== 'object' || typeof rawRow['id'] !== 'string') {
    throw new Error(`Invalid row in ${tableName}: missing string id`)
  }
  const resolvedUserId =
    currentUserId || (typeof rawRow['userId'] === 'string' ? rawRow['userId'] : '')
  const normalizedId =
    tableName === 'profiles'
      ? UUID_RE.test(resolvedUserId)
        ? resolvedUserId
        : VALIDATION_PLACEHOLDER_UUID
      : rawRow['id']

  // Normalize sync metadata: strip untrusted/stale serverSeq and preserve valid timestamps
  const candidate: Record<string, unknown> = {
    ...rawRow,
    id: normalizedId,
    userId: UUID_RE.test(resolvedUserId) ? resolvedUserId : VALIDATION_PLACEHOLDER_UUID,
    createdAt: typeof rawRow['createdAt'] === 'string' ? rawRow['createdAt'] : now,
    updatedAt: now,
    deletedAt: typeof rawRow['deletedAt'] === 'string' ? rawRow['deletedAt'] : null,
    serverSeq: null,
    version: typeof rawRow['version'] === 'number' && Number.isInteger(rawRow['version'])
      ? Math.max(1, (rawRow['version'] as number) + 1)
      : 1,
  }

  const parsed = schema.safeParse(candidate)
  if (!parsed.success) {
    const issue = parsed.error.issues[0]
    throw new Error(
      `Invalid ${tableName} record (${String(rawRow['id'])}): ${issue?.path.join('.') || 'schema'} ${issue?.message ?? 'validation failed'}`,
    )
  }

  // Re-attach the resolved runtime userId cleanly (and enforce Profile ID === User ID invariant)
  return {
    ...(parsed.data as SyncableEntity & Record<string, unknown>),
    ...(tableName === 'profiles' && resolvedUserId ? { id: resolvedUserId } : {}),
    userId: resolvedUserId,
    serverSeq: null,
  }
}

export async function restoreBackupPayload(
  payload: SanchayBackupPayload,
  currentUserId?: string,
): Promise<BackupRestoreSummary> {
  const now = new Date().toISOString()

  const mappings: Array<{
    rows: Array<Record<string, unknown>> | undefined
    table: Table<SyncableEntity, string>
    tableName: TableName
    schema: ZodTypeAny
  }> = [
    { rows: payload.profiles, table: db.profiles as unknown as Table<SyncableEntity, string>, tableName: 'profiles', schema: profileSchema },
    { rows: payload.accounts, table: db.accounts as unknown as Table<SyncableEntity, string>, tableName: 'accounts', schema: accountSchema },
    { rows: payload.loanTerms, table: db.loanTerms as unknown as Table<SyncableEntity, string>, tableName: 'loan_terms', schema: loanTermsSchema },
    { rows: payload.categories, table: db.categories as unknown as Table<SyncableEntity, string>, tableName: 'categories', schema: categorySchema },
    { rows: payload.tags, table: db.tags as unknown as Table<SyncableEntity, string>, tableName: 'tags', schema: tagSchema },
    { rows: payload.categorizationRules, table: db.categorizationRules as unknown as Table<SyncableEntity, string>, tableName: 'categorization_rules', schema: categorizationRuleSchema },
    { rows: payload.people, table: db.people as unknown as Table<SyncableEntity, string>, tableName: 'people', schema: personSchema },
    { rows: payload.personEntries, table: db.personEntries as unknown as Table<SyncableEntity, string>, tableName: 'person_entries', schema: personEntrySchema },
    { rows: payload.recurringRules, table: db.recurringRules as unknown as Table<SyncableEntity, string>, tableName: 'recurring_rules', schema: recurringRuleSchema },
    { rows: payload.recurringOverrides, table: db.recurringOverrides as unknown as Table<SyncableEntity, string>, tableName: 'recurring_overrides', schema: recurringOverrideSchema },
    { rows: payload.subscriptionDecisions, table: db.subscriptionDecisions as unknown as Table<SyncableEntity, string>, tableName: 'subscription_decisions', schema: subscriptionDecisionSchema },
    { rows: payload.goals, table: db.goals as unknown as Table<SyncableEntity, string>, tableName: 'goals', schema: goalSchema },
    { rows: payload.transactions, table: db.transactions as unknown as Table<SyncableEntity, string>, tableName: 'transactions', schema: transactionSchema },
    { rows: payload.transactionTags, table: db.transactionTags as unknown as Table<SyncableEntity, string>, tableName: 'transaction_tags', schema: transactionTagSchema },
    { rows: payload.transactionSplits, table: db.transactionSplits as unknown as Table<SyncableEntity, string>, tableName: 'transaction_splits', schema: transactionSplitSchema },
    { rows: payload.attachments, table: db.attachments as unknown as Table<SyncableEntity, string>, tableName: 'attachments', schema: attachmentSchema },
    { rows: payload.budgets, table: db.budgets as unknown as Table<SyncableEntity, string>, tableName: 'budgets', schema: budgetSchema },
    { rows: payload.goalContributions, table: db.goalContributions as unknown as Table<SyncableEntity, string>, tableName: 'goal_contributions', schema: goalContributionSchema },
    { rows: payload.savedFilters, table: db.savedFilters as unknown as Table<SyncableEntity, string>, tableName: 'saved_filters', schema: savedFilterSchema },
  ]

  // Phase 1: Validate and normalize every row up front before mutating IndexedDB
  const prepared: Array<{
    table: Table<SyncableEntity, string>
    tableName: TableName
    rows: Array<SyncableEntity & Record<string, unknown>>
  }> = []

  for (const m of mappings) {
    if (!Array.isArray(m.rows) || m.rows.length === 0) continue
    const validatedRows: Array<SyncableEntity & Record<string, unknown>> = []
    for (const rawRow of m.rows) {
      validatedRows.push(
        validateAndNormalizeRow(rawRow, m.schema, m.tableName, currentUserId, now),
      )
    }
    prepared.push({ table: m.table, tableName: m.tableName, rows: validatedRows })
  }

  // Phase 2: Write all validated tables + outbox in a single atomic Dexie transaction
  const allRestoreTables = [
    ...mappings.map((m) => m.table),
    db.pendingUploads,
    db.outbox,
  ]

  let totalRows = 0
  let skippedCrossAccountAttachments = 0
  await db.transaction('rw', allRestoreTables, async () => {
    for (const batch of prepared) {
      if (batch.tableName === 'attachments') {
        const syncedAttachments: Array<SyncableEntity & Record<string, unknown>> = []
        const localAttachments: Attachment[] = []

        for (const row of batch.rows) {
          if (isLocalOnlyAttachmentPath(row['storagePath'])) {
            const hasLocalBlob =
              (await db.pendingUploads.where('attachmentId').equals(row.id).count()) > 0
            if (hasLocalBlob) {
              localAttachments.push(row as unknown as Attachment)
            }
          } else if (isCrossAccountRemoteAttachmentPath(row['storagePath'], currentUserId)) {
            skippedCrossAccountAttachments++
          } else {
            syncedAttachments.push(row)
          }
        }

        if (localAttachments.length > 0) {
          await db.attachments.bulkPut(localAttachments)
          totalRows += localAttachments.length
        }
        if (syncedAttachments.length > 0) {
          await bulkUpsertWithOutbox(batch.table, batch.tableName, syncedAttachments, true)
          totalRows += syncedAttachments.length
        }
      } else if (batch.rows.length > 0) {
        await bulkUpsertWithOutbox(batch.table, batch.tableName, batch.rows, true)
        totalRows += batch.rows.length
      }
    }
  })

  if (totalRows > 0) {
    notifyOutboxWrite()
  }

  return {
    exportedAt: payload.exportedAt,
    profiles: payload.profiles?.length ?? 0,
    accounts: payload.accounts?.length ?? 0,
    categories: payload.categories?.length ?? 0,
    transactions: payload.transactions?.length ?? 0,
    budgets: payload.budgets?.length ?? 0,
    goals: payload.goals?.length ?? 0,
    totalRows,
    ...(skippedCrossAccountAttachments > 0 ? { skippedCrossAccountAttachments } : {}),
  }
}
