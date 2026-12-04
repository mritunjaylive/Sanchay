import type { AccountKind, CategoryKind, TransactionType } from '@sanchay/shared'
import { db } from '../../../db/db'
import { accountRepo } from '../../../db/repositories/accountRepo'
import { categoryRepo, tagRepo, cleanEntityName } from '../../../db/repositories/categoryRepo'
import { transactionRepo } from '../../../db/repositories/transactionRepo'
import { fxService } from '../../fx/services/fxService'
import { parseAmountToMinor } from '../../../lib/money'
import { todayLocal } from '../../../domain/dates'

export interface CsvColumnMapping {
  dateCol: string
  timeCol: string
  typeCol: string
  amountCol: string
  currencyCol: string
  accountCol: string
  toAccountCol: string
  categoryCol: string
  payeeCol: string
  noteCol: string
  tagCol: string
}

export interface CsvParseResult {
  headers: string[]
  rows: string[][]
  detectedMapping: CsvColumnMapping
}

export interface CsvImportSummary {
  batchId: string
  createdCount: number
  createdAccounts: number
  createdCategories: number
  createdTags: number
}

/**
 * Splits a single CSV line following RFC 4180 quoting rules (supports commas & "" escapes).
 */
export function parseCsvLine(line: string): string[] {
  const cols: string[] = []
  let current = ''
  let inQuotes = false

  for (let i = 0; i < line.length; i++) {
    const ch = line[i]!
    if (inQuotes) {
      if (ch === '"') {
        if (line[i + 1] === '"') {
          current += '"'
          i++
        } else {
          inQuotes = false
        }
      } else {
        current += ch
      }
    } else if (ch === '"') {
      inQuotes = true
    } else if (ch === ',') {
      cols.push(current.trim())
      current = ''
    } else {
      current += ch
    }
  }
  cols.push(current.trim())
  return cols
}

export function parseCsvText(rawText: string): CsvParseResult {
  const text = rawText.replace(/^\uFEFF/, '')
  const lines = text
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean)

  if (lines.length === 0) {
    return {
      headers: [],
      rows: [],
      detectedMapping: detectCsvColumns([]),
    }
  }

  const headers = parseCsvLine(lines[0]!)
  const rows = lines.slice(1).map((line) => parseCsvLine(line))
  return {
    headers,
    rows,
    detectedMapping: detectCsvColumns(headers),
  }
}

export function detectCsvColumns(headers: string[]): CsvColumnMapping {
  const findCol = (aliases: string[]): string => {
    const idx = headers.findIndex((h) => aliases.includes(h.trim().toLowerCase()))
    return idx >= 0 ? String(idx) : ''
  }

  return {
    dateCol: findCol(['date', 'occurred_on', 'transaction date', 'tx date']) || (headers.length > 0 ? '0' : ''),
    timeCol: findCol(['time', 'occurred_time']),
    typeCol: findCol(['type', 'transaction type', 'tx type']),
    amountCol: findCol(['amount', 'value', 'amount_minor']) || (headers.length > 1 ? '1' : ''),
    currencyCol: findCol(['currency', 'curr']),
    accountCol: findCol(['account', 'from account', 'source account']),
    toAccountCol: findCol(['to account', 'to_account', 'destination account', 'dest account']),
    categoryCol: findCol(['category', 'cat']),
    payeeCol: findCol(['payee', 'merchant', 'description', 'title']),
    noteCol: findCol(['note', 'notes', 'memo', 'remarks']),
    tagCol: findCol(['tag', 'tags', 'label', 'labels']),
  }
}

export function normalizeCsvDate(raw: string, fallbackDate = todayLocal()): string {
  const s = raw.trim()
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return s
  const dmy = /^(\d{1,2})[/-](\d{1,2})[/-](\d{4})$/.exec(s)
  if (dmy) {
    const day = dmy[1]!.padStart(2, '0')
    const month = dmy[2]!.padStart(2, '0')
    const year = dmy[3]!
    return `${year}-${month}-${day}`
  }
  return fallbackDate
}

export function normalizeCsvTime(raw: string): string | null {
  const s = raw.trim()
  if (!s) return null
  const m = /^(\d{1,2}):(\d{2})(?::\d{2})?$/.exec(s)
  if (!m) return null
  const hh = parseInt(m[1]!, 10)
  const mm = parseInt(m[2]!, 10)
  if (hh < 0 || hh > 23 || mm < 0 || mm > 59) return null
  return `${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}`
}

function normalizeCsvType(raw: string): TransactionType {
  const lower = raw.trim().toLowerCase()
  if (lower === 'income' || lower === 'credit' || lower === 'cr') return 'income'
  if (lower === 'transfer' || lower === 'trf') return 'transfer'
  return 'expense'
}

function inferAccountKind(name: string, isCreditPaymentTarget = false): AccountKind {
  const lower = name.toLowerCase()
  if (lower.includes('paylater') || lower.includes('pay later') || lower.includes('simpl') || lower.includes('lazypay')) {
    return 'pay_later'
  }
  if (isCreditPaymentTarget || lower.includes('credit card') || lower.includes('card') || /\bcc\b/.test(lower)) {
    return 'credit_card'
  }
  if (lower.includes('cash')) return 'cash'
  if (lower.includes('wallet') || lower.includes('paytm') || lower.includes('upi')) return 'wallet'
  if (lower.includes('saving')) return 'savings'
  if (lower.includes('invest') || lower.includes('demat') || lower.includes('mf')) return 'investment'
  if (lower.includes('loan') || lower.includes('emi')) return 'loan'
  return 'bank'
}

function colIndex(colStr: string): number | null {
  if (colStr === '') return null
  const parsed = parseInt(colStr, 10)
  return Number.isNaN(parsed) || parsed < 0 ? null : parsed
}

export async function importCsvBatch(params: {
  rows: string[][]
  mapping: CsvColumnMapping
  userId: string
  baseCurrency: string
  fallbackAccountId?: string
}): Promise<CsvImportSummary> {
  const { rows, mapping, userId, baseCurrency, fallbackAccountId } = params
  const batchId = crypto.randomUUID()
  const fallbackToday = todayLocal()

  const dIdx = colIndex(mapping.dateCol)
  const tmIdx = colIndex(mapping.timeCol)
  const tIdx = colIndex(mapping.typeCol)
  const aIdx = colIndex(mapping.amountCol)
  const curIdx = colIndex(mapping.currencyCol)
  const accIdx = colIndex(mapping.accountCol)
  const toAccIdx = colIndex(mapping.toAccountCol)
  const catIdx = colIndex(mapping.categoryCol)
  const pIdx = colIndex(mapping.payeeCol)
  const nIdx = colIndex(mapping.noteCol)
  const tagIdx = colIndex(mapping.tagCol)

  // Compute earliest date in CSV so newly auto-created accounts include all historical rows
  let earliestDate = fallbackToday
  for (const row of rows) {
    const rawDate = dIdx !== null ? row[dIdx] ?? '' : ''
    const normDate = normalizeCsvDate(rawDate, '')
    if (normDate && normDate < earliestDate) {
      earliestDate = normDate
    }
  }

  const existingAccounts = await db.accounts.filter((a) => !a.deletedAt).toArray()
  const accountByNorm = new Map(existingAccounts.map((a) => [cleanEntityName(a.name).toLowerCase(), a]))
  const accountById = new Map(existingAccounts.map((a) => [a.id, a]))

  let createdAccounts = 0
  let createdCategories = 0
  let createdTags = 0

  const resolveAccount = async (
    rawName: string,
    currency: string,
    isCreditTarget = false,
  ) => {
    const cleaned = cleanEntityName(rawName)
    if (!cleaned) return undefined
    const norm = cleaned.toLowerCase()
    const found = accountByNorm.get(norm)
    if (found) return found

    const created = await accountRepo.create({
      userId,
      name: cleaned,
      kind: inferAccountKind(cleaned, isCreditTarget),
      currency: currency || baseCurrency,
      openingBalanceMinor: 0,
      openingDate: earliestDate,
      creditLimitMinor: null,
      statementDay: null,
      dueDay: null,
      note: null,
      excludeFromNetWorth: false,
      icon: null,
      color: null,
      sortOrder: accountById.size,
      archivedAt: null,
    })
    accountByNorm.set(norm, created)
    accountById.set(created.id, created)
    createdAccounts++
    return created
  }

  // Snapshot counts before resolving categories/tags to track newly created ones cleanly
  const beforeCatCount = await db.categories.filter((c) => !c.deletedAt).count()
  const beforeTagCount = await db.tags.filter((tg) => !tg.deletedAt).count()

  const createdIds: string[] = []
  const overrideFallbackId = fallbackAccountId && fallbackAccountId !== '__auto__' ? fallbackAccountId : undefined

  for (const row of rows) {
    const rawDate = dIdx !== null ? row[dIdx] ?? '' : ''
    const occurredOn = normalizeCsvDate(rawDate, fallbackToday)
    const occurredTime = tmIdx !== null ? normalizeCsvTime(row[tmIdx] ?? '') : null
    const rawType = tIdx !== null ? row[tIdx] ?? '' : 'expense'
    let txType: TransactionType = normalizeCsvType(rawType)
    const rawAmount = aIdx !== null ? row[aIdx] ?? '0' : '0'
    const rawCurrency = curIdx !== null ? (row[curIdx] ?? '').trim().toUpperCase() : ''

    const rawAccountName = accIdx !== null ? row[accIdx] ?? '' : ''
    let sourceAccount =
      rawAccountName.trim()
        ? await resolveAccount(rawAccountName, rawCurrency || baseCurrency)
        : overrideFallbackId
        ? accountById.get(overrideFallbackId)
        : undefined

    if (!sourceAccount && overrideFallbackId) {
      sourceAccount = accountById.get(overrideFallbackId)
    }
    if (!sourceAccount) continue

    const txCurrency = rawCurrency || sourceAccount.currency || baseCurrency

    let amountMinor = 0
    try {
      amountMinor = Math.abs(parseAmountToMinor(rawAmount, txCurrency))
    } catch {
      continue
    }
    if (amountMinor <= 0) continue

    const rawCatName = catIdx !== null ? row[catIdx] ?? '' : ''
    const cleanedCatName = cleanEntityName(rawCatName)
    const rawToAccountName = toAccIdx !== null ? row[toAccIdx] ?? '' : ''

    let destAccount = undefined
    if (txType === 'transfer') {
      const isCcBill = cleanedCatName.toLowerCase() === 'cc bill'
      destAccount = rawToAccountName.trim()
        ? await resolveAccount(rawToAccountName, txCurrency, isCcBill)
        : undefined
      if (!destAccount || destAccount.id === sourceAccount.id) {
        // Transfer requires a distinct destination account; fall back to expense if absent/identical
        txType = 'expense'
        destAccount = undefined
      }
    }

    let categoryId: string | null = null
    if (cleanedCatName && (txType === 'expense' || txType === 'income' || txType === 'transfer')) {
      const cat = await categoryRepo.findOrCreate(userId, txType as CategoryKind, cleanedCatName)
      categoryId = cat.id
    }

    const rawTagVal = tagIdx !== null ? row[tagIdx] ?? '' : ''
    const tagIds: string[] = []
    if (rawTagVal.trim()) {
      const parts = rawTagVal
        .split(/[,;|]/)
        .map((p) => cleanEntityName(p))
        .filter(Boolean)
      for (const tagName of parts) {
        const tag = await tagRepo.findOrCreate(userId, tagName)
        if (!tagIds.includes(tag.id)) tagIds.push(tag.id)
      }
    }

    const payeeVal = pIdx !== null ? cleanEntityName(row[pIdx] ?? '') : ''
    const noteVal = nIdx !== null ? (row[nIdx] ?? '').trim() : ''

    const { baseAmountMinor, rateUsed } = await fxService.convert(
      amountMinor,
      txCurrency,
      baseCurrency,
      occurredOn,
    )

    let toAmountMinor: number | null = null
    if (txType === 'transfer' && destAccount) {
      if (destAccount.currency !== txCurrency) {
        const conv = await fxService.convert(amountMinor, txCurrency, destAccount.currency, occurredOn)
        toAmountMinor = conv.baseAmountMinor
      } else {
        toAmountMinor = amountMinor
      }
    }

    const tx = await transactionRepo.create({
      userId,
      type: txType,
      accountId: sourceAccount.id,
      toAccountId: txType === 'transfer' && destAccount ? destAccount.id : null,
      amountMinor,
      toAmountMinor,
      baseAmountMinor,
      fxRate: rateUsed,
      occurredOn,
      occurredTime,
      categoryId,
      payee: payeeVal || null,
      note: noteVal || null,
      paymentMethod: null,
      recurringRuleId: null,
      recurringOccurrenceDate: null,
      adjustmentSign: null,
      source: 'import',
      tagIds,
    })

    createdIds.push(tx.id)
  }

  const afterCatCount = await db.categories.filter((c) => !c.deletedAt).count()
  const afterTagCount = await db.tags.filter((tg) => !tg.deletedAt).count()
  createdCategories = Math.max(0, afterCatCount - beforeCatCount)
  createdTags = Math.max(0, afterTagCount - beforeTagCount)

  await db.kv.put({
    key: `import_batch_${batchId}`,
    value: {
      batchId,
      createdAt: new Date().toISOString(),
      transactionIds: createdIds,
      source: 'csv',
    },
  })

  return {
    batchId,
    createdCount: createdIds.length,
    createdAccounts,
    createdCategories,
    createdTags,
  }
}
