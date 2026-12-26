/**
 * features/import/services/iouEntriesImporter.ts — Generic IOU entries CSV importer.
 *
 * Imports account-less `person_entries` (for migrating personal Khatabook history)
 * with strict India-style date validation, person matching, idempotent keys,
 * expected_balance verification, atomic single-transaction writes, and batch undo.
 */
import type { Person, PersonEntry, PersonEntryDirection } from '@sanchay/shared'
import { db } from '../../../db/db'
import { toServer } from '../../../db/mapper'
import { notifyOutboxWrite } from '../../../db/outboxHelper'
import { uuidv7 } from '../../../lib/ids'
import { parseAmountToMinor } from '../../../lib/money'
import { parseCsvText } from './csvImporter'

export const IOU_ENTRIES_TEMPLATE_CSV = [
  'person,date,direction,amount,note,phone,time,expected_balance',
  'Rahul,2026-11-01,gave,500.00,Tea & snacks,+91 9876543210,10:30,500.00',
  'Rahul,15/11/2026,got,200.00,Partial cash,,18:15,300.00',
  'Priya,02-12-2026,got,1000.00,Borrowed for cab,,, -1000.00',
].join('\n')

export function normalizePersonName(name: string): string {
  return name.trim().toLowerCase().replace(/\s+/g, ' ')
}

export function normalizeNote(note: string | null | undefined): string {
  return (note ?? '').trim().toLowerCase().replace(/\s+/g, ' ')
}

function isValidCalendarDate(year: number, month: number, day: number): boolean {
  if (month < 1 || month > 12 || day < 1 || day > 31) return false
  const dt = new Date(Date.UTC(year, month - 1, day))
  return (
    dt.getUTCFullYear() === year &&
    dt.getUTCMonth() === month - 1 &&
    dt.getUTCDate() === day
  )
}

/** Strictly parses YYYY-MM-DD, DD/MM/YYYY, or DD-MM-YYYY (day first). Never guesses. */
export function parseIouDate(raw: string): string | null {
  const s = raw.trim()
  let y: number
  let m: number
  let d: number

  const iso = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s)
  const dmy = /^(\d{2})[/-](\d{2})[/-](\d{4})$/.exec(s)

  if (iso) {
    y = Number(iso[1])
    m = Number(iso[2])
    d = Number(iso[3])
  } else if (dmy) {
    d = Number(dmy[1])
    m = Number(dmy[2])
    y = Number(dmy[3])
  } else {
    return null
  }

  if (!isValidCalendarDate(y, m, d)) return null
  return `${String(y).padStart(4, '0')}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`
}

export function parseIouDirection(raw: string): PersonEntryDirection | null {
  const normalized = raw.trim().toLowerCase().replace(/\s+/g, ' ')
  if (normalized === 'gave' || normalized === 'you gave') return 'gave'
  if (normalized === 'got' || normalized === 'you got') return 'got'
  return null
}

export function parseIouPositiveAmount(raw: string, baseCurrency: string): number | null {
  const cleaned = raw.trim().replace(/,/g, '')
  if (!/^\d+(\.\d+)?$/.test(cleaned)) return null
  const minor = parseAmountToMinor(cleaned, baseCurrency)
  if (!Number.isFinite(minor) || minor <= 0) return null
  return minor
}

export function parseIouSignedAmount(raw: string, baseCurrency: string): number | null {
  const cleaned = raw.trim().replace(/,/g, '')
  if (!cleaned) return null
  if (!/^[+-]?\d+(\.\d+)?$/.test(cleaned)) return null
  const isNeg = cleaned.startsWith('-')
  const abs = cleaned.replace(/^[+-]/, '')
  const minor = parseAmountToMinor(abs, baseCurrency)
  if (!Number.isFinite(minor)) return null
  return isNeg ? -minor : minor
}

export function parseIouTime(raw: string): string | null | 'invalid' {
  const s = raw.trim()
  if (!s) return null
  const match = /^(\d{2}):(\d{2})$/.exec(s)
  if (!match) return 'invalid'
  const h = Number(match[1])
  const min = Number(match[2])
  if (h < 0 || h > 23 || min < 0 || min > 59) return 'invalid'
  return s
}

export interface ParsedIouRow {
  lineNumber: number
  personName: string
  normalizedPerson: string
  occurredOn: string
  occurredTime: string | null
  direction: PersonEntryDirection
  amountMinor: number
  note: string | null
  phone: string | null
  expectedBalanceMinor: number | null
}

export interface IouRowIssue {
  lineNumber: number
  message: string
}

export interface IouParseResult {
  rows: ParsedIouRow[]
  errors: IouRowIssue[]
  warnings: IouRowIssue[]
  headerError: string | null
  unmatchedNames: Array<{ normalizedName: string; displayName: string; phone: string | null }>
}

export type PersonMappingChoice =
  | { kind: 'create' }
  | { kind: 'existing'; personId: string }

export interface IouPersonVerification {
  key: string
  displayName: string
  rowCount: number
  computedNetMinor: number
  expectedBalanceMinor: number | null
  diffMinor: number | null
  hasMismatch: boolean
  existingPersonId: string | null
  existingBalanceMinor: number | null
}

export interface IouImportSummary {
  batchId: string
  createdPeopleCount: number
  createdPersonIds: string[]
  createdEntriesCount: number
  skippedDuplicatesCount: number
  skippedInvalidCount: number
  skippedCutoffCount: number
}

export function parseIouEntriesCsv(rawText: string, baseCurrency: string): IouParseResult {
  const parsed = parseCsvText(rawText)
  if (parsed.headers.length === 0) {
    return {
      rows: [],
      errors: [],
      warnings: [],
      headerError: 'CSV file is empty or missing a header row.',
      unmatchedNames: [],
    }
  }

  const headerIndex = new Map<string, number>()
  parsed.headers.forEach((h, idx) => {
    const key = h.trim().toLowerCase()
    if (!headerIndex.has(key)) headerIndex.set(key, idx)
  })

  const required = ['person', 'date', 'direction', 'amount']
  const missing = required.filter((col) => !headerIndex.has(col))
  if (missing.length > 0) {
    return {
      rows: [],
      errors: [],
      warnings: [],
      headerError: `Missing required column(s): ${missing.join(', ')}`,
      unmatchedNames: [],
    }
  }

  const idxOf = (col: string): number | undefined => headerIndex.get(col)
  const colPerson = idxOf('person')!
  const colDate = idxOf('date')!
  const colDirection = idxOf('direction')!
  const colAmount = idxOf('amount')!
  const colNote = idxOf('note')
  const colPhone = idxOf('phone')
  const colTime = idxOf('time')
  const colExpected = idxOf('expected_balance')

  const rows: ParsedIouRow[] = []
  const errors: IouRowIssue[] = []
  const warnings: IouRowIssue[] = []
  const seenNames = new Map<string, { displayName: string; phone: string | null }>()

  parsed.rows.forEach((cols, rowIdx) => {
    const lineNumber = rowIdx + 2 // header is line 1
    if (cols.every((c) => !c.trim())) return

    const personName = (cols[colPerson] ?? '').trim()
    if (!personName) {
      errors.push({ lineNumber, message: 'Missing person name.' })
      return
    }

    const occurredOn = parseIouDate(cols[colDate] ?? '')
    if (!occurredOn) {
      errors.push({
        lineNumber,
        message: `Invalid date "${(cols[colDate] ?? '').trim()}". Use YYYY-MM-DD, DD/MM/YYYY, or DD-MM-YYYY.`,
      })
      return
    }

    const direction = parseIouDirection(cols[colDirection] ?? '')
    if (!direction) {
      errors.push({
        lineNumber,
        message: `Invalid direction "${(cols[colDirection] ?? '').trim()}". Use gave or got.`,
      })
      return
    }

    const amountMinor = parseIouPositiveAmount(cols[colAmount] ?? '', baseCurrency)
    if (amountMinor === null) {
      errors.push({
        lineNumber,
        message: `Invalid amount "${(cols[colAmount] ?? '').trim()}". Must be a positive number.`,
      })
      return
    }

    let occurredTime: string | null = null
    if (colTime !== undefined) {
      const parsedTime = parseIouTime(cols[colTime] ?? '')
      if (parsedTime === 'invalid') {
        errors.push({
          lineNumber,
          message: `Invalid time "${(cols[colTime] ?? '').trim()}". Use HH:MM (24-hour).`,
        })
        return
      }
      occurredTime = parsedTime
    }

    let expectedBalanceMinor: number | null = null
    if (colExpected !== undefined) {
      const rawExpected = (cols[colExpected] ?? '').trim()
      if (rawExpected) {
        const parsedExpected = parseIouSignedAmount(rawExpected, baseCurrency)
        if (parsedExpected === null) {
          errors.push({
            lineNumber,
            message: `Invalid expected_balance "${rawExpected}".`,
          })
          return
        }
        expectedBalanceMinor = parsedExpected
      }
    }

    let note: string | null = null
    if (colNote !== undefined) {
      const rawNote = (cols[colNote] ?? '').trim()
      if (rawNote.length > 500) {
        note = rawNote.slice(0, 500)
        warnings.push({
          lineNumber,
          message: 'Note exceeded 500 characters and was truncated.',
        })
      } else {
        note = rawNote || null
      }
    }

    const phone = colPhone !== undefined ? (cols[colPhone] ?? '').trim().slice(0, 40) || null : null
    const normalizedPerson = normalizePersonName(personName)

    if (!seenNames.has(normalizedPerson)) {
      seenNames.set(normalizedPerson, { displayName: personName.slice(0, 80), phone })
    } else if (phone && !seenNames.get(normalizedPerson)!.phone) {
      seenNames.get(normalizedPerson)!.phone = phone
    }

    rows.push({
      lineNumber,
      personName: personName.slice(0, 80),
      normalizedPerson,
      occurredOn,
      occurredTime,
      direction,
      amountMinor,
      note,
      phone,
      expectedBalanceMinor,
    })
  })

  const unmatchedNames = Array.from(seenNames.entries()).map(([normalizedName, info]) => ({
    normalizedName,
    displayName: info.displayName,
    phone: info.phone,
  }))

  return { rows, errors, warnings, headerError: null, unmatchedNames }
}

export function buildIouImportKey(
  personId: string,
  row: Pick<ParsedIouRow, 'occurredOn' | 'occurredTime' | 'direction' | 'amountMinor' | 'note'>,
  occurrenceIndex: number,
): string {
  const base = [
    personId,
    row.occurredOn,
    row.occurredTime ?? '',
    row.direction,
    String(row.amountMinor),
    normalizeNote(row.note),
    String(occurrenceIndex),
  ].join('|')
  return base.slice(0, 200)
}

export function computeIouVerification(
  rows: ParsedIouRow[],
  existingPeople: Person[],
  personBalances: Map<string, number>,
  mappings: Record<string, PersonMappingChoice>,
  cutoffDate?: string | undefined,
): IouPersonVerification[] {
  const existingByNorm = new Map<string, Person>()
  for (const p of existingPeople) {
    if (!p.deletedAt) existingByNorm.set(normalizePersonName(p.name), p)
  }

  const agg = new Map<string, IouPersonVerification>()

  for (const row of rows) {
    if (cutoffDate && row.occurredOn > cutoffDate) continue
    const matched = existingByNorm.get(row.normalizedPerson)
    const choice = mappings[row.normalizedPerson]
    const resolvedExistingId =
      choice?.kind === 'existing'
        ? choice.personId
        : !choice && matched
          ? matched.id
          : null

    const key = resolvedExistingId ? `existing:${resolvedExistingId}` : `new:${row.normalizedPerson}`
    const resolvedPerson = resolvedExistingId
      ? existingPeople.find((p) => p.id === resolvedExistingId)
      : undefined
    const displayName = resolvedPerson?.name ?? row.personName

    let item = agg.get(key)
    if (!item) {
      item = {
        key,
        displayName,
        rowCount: 0,
        computedNetMinor: 0,
        expectedBalanceMinor: null,
        diffMinor: null,
        hasMismatch: false,
        existingPersonId: resolvedExistingId,
        existingBalanceMinor: resolvedExistingId ? (personBalances.get(resolvedExistingId) ?? 0) : null,
      }
      agg.set(key, item)
    }

    item.rowCount += 1
    item.computedNetMinor += row.direction === 'gave' ? row.amountMinor : -row.amountMinor
    if (row.expectedBalanceMinor !== null) {
      // Last row per person in file order
      item.expectedBalanceMinor = row.expectedBalanceMinor
    }
  }

  for (const item of agg.values()) {
    if (item.expectedBalanceMinor !== null) {
      item.diffMinor = item.computedNetMinor - item.expectedBalanceMinor
      item.hasMismatch = item.diffMinor !== 0
    }
  }

  return Array.from(agg.values())
}

export async function importIouEntriesBatch(params: {
  parseResult: IouParseResult
  userId: string
  mappings: Record<string, PersonMappingChoice>
  cutoffDate?: string | undefined
}): Promise<IouImportSummary> {
  const { parseResult, userId, mappings, cutoffDate } = params
  const batchId = uuidv7()
  const now = new Date().toISOString()

  let createdPeopleCount = 0
  const createdPersonIds: string[] = []
  let createdEntriesCount = 0
  let skippedDuplicatesCount = 0
  let skippedCutoffCount = 0

  await db.transaction('rw', [db.people, db.personEntries, db.outbox], async () => {
    const existingPeople = await db.people.filter((p) => !p.deletedAt).toArray()
    const existingByNorm = new Map<string, Person>()
    for (const p of existingPeople) existingByNorm.set(normalizePersonName(p.name), p)

    const phoneByNorm = new Map<string, string | null>()
    for (const u of parseResult.unmatchedNames) {
      phoneByNorm.set(u.normalizedName, u.phone)
    }

    // Load active importKeys once for idempotency checks
    const activeEntries = await db.personEntries.filter((e) => !e.deletedAt && Boolean(e.importKey)).toArray()
    const existingKeysByPerson = new Map<string, Set<string>>()
    for (const e of activeEntries) {
      if (!e.importKey) continue
      let set = existingKeysByPerson.get(e.personId)
      if (!set) {
        set = new Set<string>()
        existingKeysByPerson.set(e.personId, set)
      }
      set.add(e.importKey)
    }

    const resolvedPersonIdByNorm = new Map<string, string>()
    const newPeopleToInsert: Person[] = []
    const entriesToInsert: PersonEntry[] = []
    const occurrenceCounter = new Map<string, number>()

    const getOrCreatePersonId = (row: ParsedIouRow): string => {
      const cached = resolvedPersonIdByNorm.get(row.normalizedPerson)
      if (cached) return cached

      const choice = mappings[row.normalizedPerson]
      if (choice?.kind === 'existing') {
        resolvedPersonIdByNorm.set(row.normalizedPerson, choice.personId)
        return choice.personId
      }

      const matched = existingByNorm.get(row.normalizedPerson)
      if (!choice && matched) {
        resolvedPersonIdByNorm.set(row.normalizedPerson, matched.id)
        return matched.id
      }

      const newPerson: Person = {
        id: uuidv7(),
        userId,
        name: row.personName,
        phone: phoneByNorm.get(row.normalizedPerson) ?? row.phone ?? null,
        note: null,
        createdAt: now,
        updatedAt: now,
        deletedAt: null,
        serverSeq: null,
        version: 1,
      }
      newPeopleToInsert.push(newPerson)
      createdPersonIds.push(newPerson.id)
      createdPeopleCount += 1
      existingByNorm.set(row.normalizedPerson, newPerson)
      resolvedPersonIdByNorm.set(row.normalizedPerson, newPerson.id)
      return newPerson.id
    }

    for (const row of parseResult.rows) {
      if (cutoffDate && row.occurredOn > cutoffDate) {
        skippedCutoffCount += 1
        continue
      }

      const personId = getOrCreatePersonId(row)
      const baseFingerprint = [
        personId,
        row.occurredOn,
        row.occurredTime ?? '',
        row.direction,
        String(row.amountMinor),
        normalizeNote(row.note),
      ].join('|')
      const occ = occurrenceCounter.get(baseFingerprint) ?? 0
      occurrenceCounter.set(baseFingerprint, occ + 1)

      const importKey = buildIouImportKey(personId, row, occ)
      const personKeys = existingKeysByPerson.get(personId)
      if (personKeys?.has(importKey)) {
        skippedDuplicatesCount += 1
        continue
      }

      entriesToInsert.push({
        id: uuidv7(),
        userId,
        personId,
        direction: row.direction,
        amountMinor: row.amountMinor,
        occurredOn: row.occurredOn,
        occurredTime: row.occurredTime,
        note: row.note,
        source: 'import',
        importKey,
        importBatchId: batchId,
        createdAt: now,
        updatedAt: now,
        deletedAt: null,
        serverSeq: null,
        version: 1,
      })
      createdEntriesCount += 1
    }

    if (newPeopleToInsert.length > 0) {
      await db.people.bulkPut(newPeopleToInsert)
      await db.outbox.bulkAdd(
        newPeopleToInsert.map((p) => ({
          table: 'people' as const,
          rowId: p.id,
          op: 'upsert' as const,
          snapshot: toServer(p as unknown as Record<string, unknown>),
          updatedAt: now,
          attempt: 0,
          attempts: 0,
          lastError: null,
          lastAttemptAt: null,
          status: 'pending' as const,
        })),
      )
    }

    if (entriesToInsert.length > 0) {
      await db.personEntries.bulkPut(entriesToInsert)
      await db.outbox.bulkAdd(
        entriesToInsert.map((e) => ({
          table: 'person_entries' as const,
          rowId: e.id,
          op: 'upsert' as const,
          snapshot: toServer(e as unknown as Record<string, unknown>),
          updatedAt: now,
          attempt: 0,
          attempts: 0,
          lastError: null,
          lastAttemptAt: null,
          status: 'pending' as const,
        })),
      )
    }
  })

  if (createdPeopleCount > 0 || createdEntriesCount > 0) {
    notifyOutboxWrite()
  }

  return {
    batchId,
    createdPeopleCount,
    createdPersonIds,
    createdEntriesCount,
    skippedDuplicatesCount,
    skippedInvalidCount: parseResult.errors.length,
    skippedCutoffCount,
  }
}

/**
 * Soft-deletes all non-deleted entries in `batchId`, plus any people created
 * by that run who now have zero remaining active entries or linked transactions.
 */
export async function undoIouEntriesImportBatch(
  batchId: string,
  createdPersonIds: string[],
): Promise<{ deletedEntriesCount: number; deletedPeopleCount: number }> {
  let deletedEntriesCount = 0
  let deletedPeopleCount = 0
  const now = new Date().toISOString()

  await db.transaction('rw', [db.people, db.personEntries, db.transactions, db.outbox], async () => {
    const batchEntries = await db.personEntries
      .where('importBatchId')
      .equals(batchId)
      .filter((e) => !e.deletedAt)
      .toArray()

    for (const entry of batchEntries) {
      const deleted: PersonEntry = {
        ...entry,
        deletedAt: now,
        updatedAt: now,
        version: (entry.version ?? 1) + 1,
      }
      await db.personEntries.put(deleted)
      const existingOutbox = await db.outbox
        .where('[table+rowId]')
        .equals(['person_entries', entry.id])
        .first()
      const snapshot = toServer(deleted as unknown as Record<string, unknown>)
      if (existingOutbox?.id) {
        await db.outbox.update(existingOutbox.id, {
          op: 'delete',
          snapshot,
          updatedAt: now,
          attempt: 0,
          attempts: 0,
          lastError: null,
          status: 'pending',
        })
      } else {
        await db.outbox.add({
          table: 'person_entries',
          rowId: entry.id,
          op: 'delete',
          snapshot,
          updatedAt: now,
          attempt: 0,
          attempts: 0,
          lastError: null,
          lastAttemptAt: null,
          status: 'pending',
        })
      }
      deletedEntriesCount += 1
    }

    for (const personId of createdPersonIds) {
      const person = await db.people.get(personId)
      if (!person || person.deletedAt) continue

      const remainingEntries = await db.personEntries
        .where('personId')
        .equals(personId)
        .filter((e) => !e.deletedAt)
        .count()
      if (remainingEntries > 0) continue

      const remainingTxs = await db.transactions
        .where('personId')
        .equals(personId)
        .filter((t) => !t.deletedAt)
        .count()
      if (remainingTxs > 0) continue

      const deletedPerson: Person = {
        ...person,
        deletedAt: now,
        updatedAt: now,
        version: (person.version ?? 1) + 1,
      }
      await db.people.put(deletedPerson)
      const existingOutbox = await db.outbox
        .where('[table+rowId]')
        .equals(['people', person.id])
        .first()
      const snapshot = toServer(deletedPerson as unknown as Record<string, unknown>)
      if (existingOutbox?.id) {
        await db.outbox.update(existingOutbox.id, {
          op: 'delete',
          snapshot,
          updatedAt: now,
          attempt: 0,
          attempts: 0,
          lastError: null,
          status: 'pending',
        })
      } else {
        await db.outbox.add({
          table: 'people',
          rowId: person.id,
          op: 'delete',
          snapshot,
          updatedAt: now,
          attempt: 0,
          attempts: 0,
          lastError: null,
          lastAttemptAt: null,
          status: 'pending',
        })
      }
      deletedPeopleCount += 1
    }
  })

  if (deletedEntriesCount > 0 || deletedPeopleCount > 0) {
    notifyOutboxWrite()
  }

  return { deletedEntriesCount, deletedPeopleCount }
}
