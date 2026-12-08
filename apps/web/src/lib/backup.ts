/**
 * lib/backup.ts — Full JSON & PBKDF2/AES-GCM encrypted (.sanchay.enc) backup helpers.
 *
 * Uses crypto.worker.ts via encryptWithPassphrase/decryptWithPassphrase and writes
 * restored rows via upsertWithOutbox so offline restores sync automatically.
 */

import { db } from '../db/db'
import { upsertWithOutbox, type SyncableEntity } from '../db/outboxHelper'
import {
  BACKUP_PBKDF2_ITERATIONS,
  decryptWithPassphrase,
  encryptWithPassphrase,
} from './crypto'
import type { Table } from 'dexie'
import type { Attachment } from '@sanchay/shared'
import type { TableName } from '@sanchay/shared/tables'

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
  transactions?: Array<Record<string, unknown>>
  transactionTags?: Array<Record<string, unknown>>
  transactionSplits?: Array<Record<string, unknown>>
  attachments?: Array<Record<string, unknown>>
  budgets?: Array<Record<string, unknown>>
  recurringRules?: Array<Record<string, unknown>>
  recurringOverrides?: Array<Record<string, unknown>>
  goals?: Array<Record<string, unknown>>
  goalContributions?: Array<Record<string, unknown>>
  savedFilters?: Array<Record<string, unknown>>
}

export interface BackupRestoreSummary {
  exportedAt: string
  accounts: number
  categories: number
  transactions: number
  budgets: number
  goals: number
  totalRows: number
}

function isLocalOnlyAttachmentPath(path: unknown): boolean {
  return String(path ?? '').startsWith('local-only/')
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
    transactions: (await db.transactions.toArray()) as unknown as Array<Record<string, unknown>>,
    transactionTags: (await db.transactionTags.toArray()) as unknown as Array<Record<string, unknown>>,
    transactionSplits: (await db.transactionSplits.toArray()) as unknown as Array<Record<string, unknown>>,
    attachments: (await db.attachments.toArray()).filter(
      (a) => !isLocalOnlyAttachmentPath(a.storagePath),
    ) as unknown as Array<Record<string, unknown>>,
    budgets: (await db.budgets.toArray()) as unknown as Array<Record<string, unknown>>,
    recurringRules: (await db.recurringRules.toArray()) as unknown as Array<Record<string, unknown>>,
    recurringOverrides: (await db.recurringOverrides.toArray()) as unknown as Array<Record<string, unknown>>,
    goals: (await db.goals.toArray()) as unknown as Array<Record<string, unknown>>,
    goalContributions: (await db.goalContributions.toArray()) as unknown as Array<Record<string, unknown>>,
    savedFilters: (await db.savedFilters.toArray()) as unknown as Array<Record<string, unknown>>,
  }
}

export async function createEncryptedBackup(passphrase: string): Promise<string> {
  if (passphrase.length < 8) {
    throw new Error('Passphrase must be at least 8 characters')
  }
  const payload = await collectFullBackupPayload()
  return encryptWithPassphrase(JSON.stringify(payload), passphrase, BACKUP_PBKDF2_ITERATIONS)
}

export function summarizeBackupPayload(payload: SanchayBackupPayload): BackupRestoreSummary {
  const tables = [
    payload.accounts,
    payload.loanTerms,
    payload.categories,
    payload.tags,
    payload.categorizationRules,
    payload.people,
    payload.recurringRules,
    payload.recurringOverrides,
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

export async function restoreBackupPayload(
  payload: SanchayBackupPayload,
  currentUserId?: string,
): Promise<BackupRestoreSummary> {
  const now = new Date().toISOString()

  const mappings: Array<{
    rows: Array<Record<string, unknown>> | undefined
    table: Table<SyncableEntity, string>
    tableName: TableName
  }> = [
    { rows: payload.accounts, table: db.accounts as unknown as Table<SyncableEntity, string>, tableName: 'accounts' },
    { rows: payload.loanTerms, table: db.loanTerms as unknown as Table<SyncableEntity, string>, tableName: 'loan_terms' },
    { rows: payload.categories, table: db.categories as unknown as Table<SyncableEntity, string>, tableName: 'categories' },
    { rows: payload.tags, table: db.tags as unknown as Table<SyncableEntity, string>, tableName: 'tags' },
    { rows: payload.categorizationRules, table: db.categorizationRules as unknown as Table<SyncableEntity, string>, tableName: 'categorization_rules' },
    { rows: payload.people, table: db.people as unknown as Table<SyncableEntity, string>, tableName: 'people' },
    { rows: payload.recurringRules, table: db.recurringRules as unknown as Table<SyncableEntity, string>, tableName: 'recurring_rules' },
    { rows: payload.recurringOverrides, table: db.recurringOverrides as unknown as Table<SyncableEntity, string>, tableName: 'recurring_overrides' },
    { rows: payload.goals, table: db.goals as unknown as Table<SyncableEntity, string>, tableName: 'goals' },
    { rows: payload.transactions, table: db.transactions as unknown as Table<SyncableEntity, string>, tableName: 'transactions' },
    { rows: payload.transactionTags, table: db.transactionTags as unknown as Table<SyncableEntity, string>, tableName: 'transaction_tags' },
    { rows: payload.transactionSplits, table: db.transactionSplits as unknown as Table<SyncableEntity, string>, tableName: 'transaction_splits' },
    { rows: payload.attachments, table: db.attachments as unknown as Table<SyncableEntity, string>, tableName: 'attachments' },
    { rows: payload.budgets, table: db.budgets as unknown as Table<SyncableEntity, string>, tableName: 'budgets' },
    { rows: payload.goalContributions, table: db.goalContributions as unknown as Table<SyncableEntity, string>, tableName: 'goal_contributions' },
    { rows: payload.savedFilters, table: db.savedFilters as unknown as Table<SyncableEntity, string>, tableName: 'saved_filters' },
  ]

  let totalRows = 0
  for (const m of mappings) {
    if (!Array.isArray(m.rows)) continue
    for (const rawRow of m.rows) {
      if (!rawRow || typeof rawRow['id'] !== 'string') continue
      const userId = currentUserId || (typeof rawRow['userId'] === 'string' ? rawRow['userId'] : '')
      const row: SyncableEntity & Record<string, unknown> = {
        ...rawRow,
        id: rawRow['id'],
        userId,
        createdAt: typeof rawRow['createdAt'] === 'string' ? rawRow['createdAt'] : now,
        updatedAt: now,
        deletedAt: typeof rawRow['deletedAt'] === 'string' ? rawRow['deletedAt'] : null,
        serverSeq: typeof rawRow['serverSeq'] === 'number' ? rawRow['serverSeq'] : null,
        version: typeof rawRow['version'] === 'number' ? (rawRow['version'] as number) + 1 : 1,
      }
      if (m.tableName === 'attachments' && isLocalOnlyAttachmentPath(row['storagePath'])) {
        // Local-only receipt blobs reside in db.pendingUploads; skip orphaned metadata without a local blob.
        const hasLocalBlob =
          (await db.pendingUploads.where('attachmentId').equals(row.id).count()) > 0
        if (!hasLocalBlob) continue
        await db.attachments.put(row as unknown as Attachment)
      } else {
        await upsertWithOutbox(m.table, m.tableName, row)
      }
      totalRows++
    }
  }

  return {
    exportedAt: payload.exportedAt,
    accounts: payload.accounts?.length ?? 0,
    categories: payload.categories?.length ?? 0,
    transactions: payload.transactions?.length ?? 0,
    budgets: payload.budgets?.length ?? 0,
    goals: payload.goals?.length ?? 0,
    totalRows,
  }
}
