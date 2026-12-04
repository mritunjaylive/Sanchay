import type { Account, AccountKind, Category, CategoryKind, TransactionType } from '@sanchay/shared'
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

export interface DetectedCsvAccount {
  normKey: string
  name: string
  rowCount: number
  currency: string
  suggestedKind: AccountKind
  matchedAccountId: string | null
}

export interface CsvAccountOverride {
  targetAccountId: string // '__create__' or existing Account ID
  createKind: AccountKind
}

export interface DetectedCsvCategory {
  normKey: string // `${kind}:${normalizedName}`
  name: string
  kind: CategoryKind
  rowCount: number
  matchedCategoryId: string | null
}

export interface CsvCategoryOverride {
  targetCategoryId: string // '__create__' or existing Category ID
}

export interface CsvImportSummary {
  batchId: string
  createdCount: number
  createdAccounts: number
  createdCategories: number
  createdTags: number
}

function detectCsvDelimiter(headerLine: string): ',' | ';' | '\t' {
  const counts: Record<',' | ';' | '\t', number> = {
    ',': (headerLine.match(/,/g) ?? []).length,
    ';': (headerLine.match(/;/g) ?? []).length,
    '\t': (headerLine.match(/\t/g) ?? []).length,
  }
  if (counts['\t'] > counts[','] && counts['\t'] >= counts[';']) return '\t'
  if (counts[';'] > counts[',']) return ';'
  return ','
}

/**
 * Splits a single CSV/TSV line following RFC 4180 quoting rules (supports delimiter & "" escapes).
 */
export function parseCsvLine(line: string, delimiter: ',' | ';' | '\t' = ','): string[] {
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
    } else if (ch === delimiter) {
      cols.push(current.trim())
      current = ''
    } else {
      current += ch
    }
  }
  cols.push(current.trim())
  return cols
}

/**
 * Splits full CSV/TSV text into records following RFC 4180 quoting rules,
 * preserving newlines inside quoted fields.
 */
function parseCsvRecords(text: string, delimiter: ',' | ';' | '\t'): string[][] {
  const records: string[][] = []
  let row: string[] = []
  let current = ''
  let inQuotes = false

  for (let i = 0; i < text.length; i++) {
    const ch = text[i]!
    if (inQuotes) {
      if (ch === '"') {
        if (text[i + 1] === '"') {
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
    } else if (ch === delimiter) {
      row.push(current.trim())
      current = ''
    } else if (ch === '\r' || ch === '\n') {
      if (ch === '\r' && text[i + 1] === '\n') i++
      row.push(current.trim())
      current = ''
      if (row.some((cell) => cell !== '')) {
        records.push(row)
      }
      row = []
    } else {
      current += ch
    }
  }

  if (current !== '' || row.length > 0) {
    row.push(current.trim())
    if (row.some((cell) => cell !== '')) {
      records.push(row)
    }
  }

  return records
}

function isLikelyDateCell(val: string): boolean {
  const s = val.trim().split(/\s+/)[0] ?? ''
  return (
    /^\d{4}[-/]\d{1,2}[-/]\d{1,2}$/.test(s) ||
    /^\d{1,2}[-/]\d{1,2}[-/]\d{4}$/.test(s)
  )
}

function isLikelyTimeCell(val: string): boolean {
  return /^\d{1,2}:\d{2}(?::\d{2})?(?:\s*(?:AM|PM))?$/i.test(val.trim())
}

/**
 * Recovers rows concatenated onto a single line when trailing optional columns
 * (such as an empty Tag column) lost their newline separator between records.
 */
function recoverConcatenatedRow(cells: string[], headerCount: number): string[][] {
  if (headerCount < 4 || cells.length <= headerCount) return [cells]

  const recovered: string[][] = []
  let current: string[] = []

  for (let i = 0; i < cells.length; i++) {
    const cell = cells[i]!
    const nextCell = i + 1 < cells.length ? cells[i + 1]! : ''
    const hasBoundaryTokens =
      isLikelyDateCell(cell) &&
      (isLikelyTimeCell(nextCell) || current.length >= headerCount - 1)

    if (current.length >= headerCount - 2 && hasBoundaryTokens) {
      while (current.length < headerCount) current.push('')
      recovered.push(current)
      current = []
    }
    current.push(cell)
  }

  if (current.length > 0) {
    while (current.length < headerCount) current.push('')
    recovered.push(current)
  }

  return recovered
}

export function parseCsvText(rawText: string): CsvParseResult {
  const text = rawText.replace(/^\uFEFF/, '')
  const firstLine = text.split(/\r?\n/).find((l) => l.trim().length > 0)
  if (!firstLine) {
    return {
      headers: [],
      rows: [],
      detectedMapping: detectCsvColumns([]),
    }
  }

  const delimiter = detectCsvDelimiter(firstLine)
  const rawRecords = parseCsvRecords(text, delimiter)
  if (rawRecords.length === 0) {
    return {
      headers: [],
      rows: [],
      detectedMapping: detectCsvColumns([]),
    }
  }

  const headers = rawRecords[0]!
  const rows = rawRecords
    .slice(1)
    .flatMap((record) => recoverConcatenatedRow(record, headers.length))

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
    dateCol: findCol(['date', 'occurred_on', 'transaction date', 'tx date', 'period']) || (headers.length > 0 ? '0' : ''),
    timeCol: findCol(['time', 'occurred_time']),
    typeCol: findCol(['type', 'transaction type', 'tx type', 'income/expense']),
    amountCol: findCol(['amount', 'value', 'amount_minor', 'inr']) || (headers.length > 1 ? '1' : ''),
    currencyCol: findCol(['currency', 'curr']),
    accountCol: findCol(['account', 'accounts', 'from account', 'source account', 'account name']),
    toAccountCol: findCol(['to account', 'to_account', 'destination account', 'dest account']),
    categoryCol: findCol(['category', 'cat']),
    payeeCol: findCol(['payee', 'merchant', 'description', 'title', 'subcategory']),
    noteCol: findCol(['note', 'notes', 'memo', 'remarks']),
    tagCol: findCol(['tag', 'tags', 'label', 'labels']),
  }
}

export function normalizeCsvDate(raw: string, fallbackDate = todayLocal()): string {
  const s = raw.trim().split(/\s+/)[0] ?? ''
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return s
  const ymdSlash = /^(\d{4})[/-](\d{1,2})[/-](\d{1,2})$/.exec(s)
  if (ymdSlash) {
    return `${ymdSlash[1]!}-${ymdSlash[2]!.padStart(2, '0')}-${ymdSlash[3]!.padStart(2, '0')}`
  }
  const dmy = /^(\d{1,2})[/-](\d{1,2})[/-](\d{4})$/.exec(s)
  if (dmy) {
    const day = dmy[1]!.padStart(2, '0')
    const month = dmy[2]!.padStart(2, '0')
    const year = dmy[3]!
    return `${year}-${month}-${day}`
  }
  return fallbackDate
}

export function normalizeCsvTime(raw: string, rawDateWithTime?: string): string | null {
  const candidates = [raw.trim(), rawDateWithTime?.trim().split(/\s+/).slice(1).join(' ') ?? '']
  for (const s of candidates) {
    if (!s) continue
    const m12 = /^(\d{1,2}):(\d{2})(?::\d{2})?\s*(AM|PM)$/i.exec(s)
    if (m12) {
      let hh = parseInt(m12[1]!, 10)
      const mm = parseInt(m12[2]!, 10)
      const meridiem = m12[3]!.toUpperCase()
      if (hh >= 1 && hh <= 12 && mm >= 0 && mm <= 59) {
        if (meridiem === 'AM' && hh === 12) hh = 0
        else if (meridiem === 'PM' && hh !== 12) hh += 12
        return `${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}`
      }
    }
    const m24 = /^(\d{1,2}):(\d{2})(?::\d{2})?$/.exec(s)
    if (m24) {
      const hh = parseInt(m24[1]!, 10)
      const mm = parseInt(m24[2]!, 10)
      if (hh >= 0 && hh <= 23 && mm >= 0 && mm <= 59) {
        return `${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}`
      }
    }
  }
  return null
}

function normalizeCsvType(raw: string): TransactionType {
  const lower = raw.trim().toLowerCase()
  if (lower === 'income' || lower === 'credit' || lower === 'cr' || lower === 'transfer-in') return 'income'
  if (lower === 'transfer' || lower === 'trf' || lower === 'transfer-out') return 'transfer'
  return 'expense'
}

export function inferAccountKind(name: string, isCreditPaymentTarget = false): AccountKind {
  const lower = name.trim().toLowerCase()
  if (
    lower.includes('paylater') ||
    lower.includes('pay later') ||
    lower.includes('simpl') ||
    lower.includes('lazypay') ||
    /\bpl$/.test(lower)
  ) {
    return 'pay_later'
  }
  if (lower.includes('cash')) return 'cash'
  if (
    lower.includes('credit card') ||
    /\bcc\b/.test(lower) ||
    lower.includes('rupay') ||
    lower.includes('visa') ||
    lower.includes('mastercard') ||
    lower.includes('amex') ||
    lower.includes('diners') ||
    lower.includes('coral') ||
    lower.includes('sapphiro') ||
    lower.includes('rubyx') ||
    lower.includes('millennia') ||
    lower.includes('regalia') ||
    lower.includes('icici amazon') ||
    lower.includes('amazon icici') ||
    (lower.includes('card') && !lower.includes('gift card'))
  ) {
    return 'credit_card'
  }
  if (
    lower.includes('wallet') ||
    lower.includes('amazonpay') ||
    lower.includes('amazon pay') ||
    lower.includes('bajaj pay') ||
    lower === 'cred' ||
    lower.includes('cred ') ||
    lower.includes('paytm') ||
    lower.includes('phonepe') ||
    lower.includes('mobikwik') ||
    lower.includes('gift card') ||
    lower.includes('upi')
  ) {
    return 'wallet'
  }
  if (isCreditPaymentTarget) {
    return 'credit_card'
  }
  if (lower.includes('saving')) return 'savings'
  if (lower.includes('invest') || lower.includes('demat') || lower.includes('mutual') || /\bmf\b/.test(lower)) {
    return 'investment'
  }
  if (lower.includes('loan') || lower.includes('emi')) return 'loan'
  return 'bank'
}

function colIndex(colStr: string): number | null {
  if (colStr === '') return null
  const parsed = parseInt(colStr, 10)
  return Number.isNaN(parsed) || parsed < 0 ? null : parsed
}

/**
 * Inspects all CSV rows to discover unique Source/Destination accounts,
 * count their occurrences, infer accurate AccountKind across all rows
 * (e.g. detecting CC targets even if first seen as expense), and match existing accounts.
 */
export function inspectCsvAccounts(params: {
  rows: string[][]
  mapping: CsvColumnMapping
  existingAccounts: Account[]
  baseCurrency: string
}): { accounts: DetectedCsvAccount[]; hasBlankSourceAccountRows: boolean } {
  const { rows, mapping, existingAccounts, baseCurrency } = params
  const accIdx = colIndex(mapping.accountCol)
  const toAccIdx = colIndex(mapping.toAccountCol)
  const typeIdx = colIndex(mapping.typeCol)
  const curIdx = colIndex(mapping.currencyCol)
  const catIdx = colIndex(mapping.categoryCol)

  const existingByNorm = new Map(
    existingAccounts.filter((a) => !a.deletedAt).map((a) => [cleanEntityName(a.name).toLowerCase(), a]),
  )

  const map = new Map<
    string,
    {
      name: string
      rowCount: number
      currency: string
      isCreditTarget: boolean
    }
  >()

  let hasBlankSourceAccountRows = false

  const touch = (rawName: string, currency: string, creditTarget = false) => {
    const cleaned = cleanEntityName(rawName)
    if (!cleaned) return
    const norm = cleaned.toLowerCase()
    const prev = map.get(norm)
    if (prev) {
      prev.rowCount += 1
      if (creditTarget) prev.isCreditTarget = true
      if (!prev.currency && currency) prev.currency = currency
    } else {
      map.set(norm, {
        name: cleaned,
        rowCount: 1,
        currency: currency || baseCurrency,
        isCreditTarget: creditTarget,
      })
    }
  }

  for (const row of rows) {
    const rawCurrency = curIdx !== null ? (row[curIdx] ?? '').trim().toUpperCase() : ''
    const txType = typeIdx !== null ? normalizeCsvType(row[typeIdx] ?? '') : 'expense'
    const cat = catIdx !== null ? cleanEntityName(row[catIdx] ?? '').toLowerCase() : ''

    const rawAccount = accIdx !== null ? row[accIdx] ?? '' : ''
    if (accIdx !== null && !cleanEntityName(rawAccount)) {
      hasBlankSourceAccountRows = true
    } else if (accIdx !== null) {
      touch(rawAccount, rawCurrency || baseCurrency, false)
    }

    if (txType === 'transfer' && toAccIdx !== null) {
      const rawTo = row[toAccIdx] ?? ''
      if (cleanEntityName(rawTo)) {
        const destIsCredit = cat === 'cc bill' || cat === 'credit card bill'
        touch(rawTo, rawCurrency || baseCurrency, destIsCredit)
      }
    }
  }

  const accounts: DetectedCsvAccount[] = Array.from(map.entries())
    .map(([normKey, info]) => {
      const matched = existingByNorm.get(normKey)
      const suggestedKind = inferAccountKind(info.name, info.isCreditTarget)
      return {
        normKey,
        name: info.name,
        rowCount: info.rowCount,
        currency: info.currency || baseCurrency,
        suggestedKind,
        matchedAccountId: matched?.id ?? null,
      }
    })
    .sort((a, b) => b.rowCount - a.rowCount || a.name.localeCompare(b.name))

  return { accounts, hasBlankSourceAccountRows }
}

export function inspectCsvCategories(params: {
  rows: string[][]
  mapping: CsvColumnMapping
  existingCategories: Category[]
}): DetectedCsvCategory[] {
  const { rows, mapping, existingCategories } = params
  const catIdx = colIndex(mapping.categoryCol)
  const typeIdx = colIndex(mapping.typeCol)
  const accIdx = colIndex(mapping.accountCol)
  const toAccIdx = colIndex(mapping.toAccountCol)
  if (catIdx === null) return []

  const existingByKey = new Map(
    existingCategories
      .filter((c) => !c.deletedAt)
      .map((c) => [`${c.kind}:${cleanEntityName(c.name).toLowerCase()}`, c]),
  )

  const map = new Map<string, { name: string; kind: CategoryKind; rowCount: number }>()

  for (const row of rows) {
    const cleaned = cleanEntityName(row[catIdx] ?? '')
    if (!cleaned) continue

    let txType = typeIdx !== null ? normalizeCsvType(row[typeIdx] ?? '') : 'expense'
    if (txType === 'transfer') {
      const fromAcc = accIdx !== null ? cleanEntityName(row[accIdx] ?? '').toLowerCase() : ''
      const toAcc = toAccIdx !== null ? cleanEntityName(row[toAccIdx] ?? '').toLowerCase() : ''
      if (!toAcc || (fromAcc && fromAcc === toAcc)) {
        txType = 'expense'
      }
    }
    if (txType !== 'expense' && txType !== 'income' && txType !== 'transfer') continue

    const kind = txType as CategoryKind
    const normKey = `${kind}:${cleaned.toLowerCase()}`
    const prev = map.get(normKey)
    if (prev) {
      prev.rowCount += 1
    } else {
      map.set(normKey, { name: cleaned, kind, rowCount: 1 })
    }
  }

  return Array.from(map.entries())
    .map(([normKey, info]) => ({
      normKey,
      name: info.name,
      kind: info.kind,
      rowCount: info.rowCount,
      matchedCategoryId: existingByKey.get(normKey)?.id ?? null,
    }))
    .sort((a, b) => b.rowCount - a.rowCount || a.name.localeCompare(b.name))
}

export async function importCsvBatch(params: {
  rows: string[][]
  mapping: CsvColumnMapping
  userId: string
  baseCurrency: string
  fallbackAccountId?: string
  accountOverrides?: Record<string, CsvAccountOverride>
  categoryOverrides?: Record<string, CsvCategoryOverride>
}): Promise<CsvImportSummary> {
  const { rows, mapping, userId, baseCurrency, fallbackAccountId, accountOverrides, categoryOverrides } = params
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
  const { accounts: inspectedAccounts } = inspectCsvAccounts({
    rows,
    mapping,
    existingAccounts,
    baseCurrency,
  })
  const suggestedKindByNorm = new Map(inspectedAccounts.map((item) => [item.normKey, item.suggestedKind]))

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

    // Explicit per-CSV-account user mapping takes top priority
    const override = accountOverrides?.[norm]
    if (override && override.targetAccountId && override.targetAccountId !== '__create__') {
      const explicitTarget = accountById.get(override.targetAccountId)
      if (explicitTarget) return explicitTarget
    }

    // Check existing or already-resolved accounts (unless user explicitly requested a new create override)
    if (!override || override.targetAccountId !== '__create__') {
      const found = accountByNorm.get(norm)
      if (found) return found
    } else {
      // Even under __create__, reuse if already created earlier inside this import batch
      const alreadyCreated = accountByNorm.get(norm)
      if (alreadyCreated && !existingAccounts.some((e) => e.id === alreadyCreated.id)) {
        return alreadyCreated
      }
    }

    const chosenKind: AccountKind =
      override?.createKind ??
      suggestedKindByNorm.get(norm) ??
      inferAccountKind(cleaned, isCreditTarget)

    const created = await accountRepo.create({
      userId,
      name: cleaned,
      kind: chosenKind,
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

  // Snapshot counts and memoize categories/tags across thousands of imported rows
  const beforeCatCount = await db.categories.filter((c) => !c.deletedAt).count()
  const beforeTagCount = await db.tags.filter((tg) => !tg.deletedAt).count()
  const categoryCache = new Map<string, string>()
  const tagCache = new Map<string, string>()

  const createdIds: string[] = []
  const overrideFallbackId = fallbackAccountId && fallbackAccountId !== '__auto__' ? fallbackAccountId : undefined

  for (const row of rows) {
    const rawDate = dIdx !== null ? row[dIdx] ?? '' : ''
    const occurredOn = normalizeCsvDate(rawDate, fallbackToday)
    const occurredTime = tmIdx !== null ? normalizeCsvTime(row[tmIdx] ?? '', rawDate) : normalizeCsvTime('', rawDate)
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
      const cacheKey = `${txType}:${cleanedCatName.toLowerCase()}`
      const catOverride = categoryOverrides?.[cacheKey]
      if (catOverride && catOverride.targetCategoryId && catOverride.targetCategoryId !== '__create__') {
        categoryId = catOverride.targetCategoryId
      } else {
        const cachedCatId = categoryCache.get(cacheKey)
        if (cachedCatId) {
          categoryId = cachedCatId
        } else {
          const cat = await categoryRepo.findOrCreate(userId, txType as CategoryKind, cleanedCatName)
          categoryId = cat.id
          categoryCache.set(cacheKey, cat.id)
        }
      }
    }

    const rawTagVal = tagIdx !== null ? row[tagIdx] ?? '' : ''
    const tagIds: string[] = []
    if (rawTagVal.trim()) {
      const parts = rawTagVal
        .split(/[,;|]/)
        .map((p) => cleanEntityName(p))
        .filter(Boolean)
      for (const tagName of parts) {
        const tagKey = tagName.toLowerCase()
        let tagId = tagCache.get(tagKey)
        if (!tagId) {
          const tag = await tagRepo.findOrCreate(userId, tagName)
          tagId = tag.id
          tagCache.set(tagKey, tagId)
        }
        if (!tagIds.includes(tagId)) tagIds.push(tagId)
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
