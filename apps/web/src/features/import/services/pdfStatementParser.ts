/**
 * features/import/services/pdfStatementParser.ts
 *
 * 100% on-device PDF bank statement parser using lazy-loaded `pdfjs-dist`.
 * - Runs strictly locally in the browser/WebView; nothing is uploaded and the
 *   PDF.js worker is bundled locally (`?url`), never fetched from a CDN.
 * - Password-protected PDFs are supported; passwords exist only in memory
 *   while unlocking and are never persisted.
 * - Scanned or image-only PDFs with little/no selectable text fail cleanly.
 * - Verified with synthetic fixtures only; real bank statement layouts vary.
 */

import type { Transaction } from '@sanchay/shared'

export type PdfParseErrorCode =
  | 'password_required'
  | 'invalid_password'
  | 'scanned_or_unreadable'
  | 'corrupt_pdf'

export class PdfStatementError extends Error {
  readonly code: PdfParseErrorCode
  constructor(code: PdfParseErrorCode, message: string) {
    super(message)
    this.code = code
    this.name = 'PdfStatementError'
  }
}

export interface StatementLine {
  id: string
  date: string // YYYY-MM-DD
  description: string
  amountMinor: number // positive minor units
  direction: 'debit' | 'credit'
  balanceMinor: number | null
  rawLine: string
  possibleDuplicate?: boolean
}

export interface PdfColumnMapping {
  dateCol: string // column index as string, '' for unmapped
  descriptionCol: string
  amountCol: string
  debitCol: string
  creditCol: string
  directionCol: string
  balanceCol: string
}

export interface PdfTableExtraction {
  headers: string[]
  rows: string[][]
  detectedMapping: PdfColumnMapping
  hasHeaderRow: boolean
}

export interface PdfTextItemLike {
  str: string
  transform?: number[]
}

export interface PdfPageLike {
  getTextContent: () => Promise<{ items: Array<PdfTextItemLike | Record<string, unknown>> }>
}

export interface PdfDocumentLike {
  numPages: number
  getPage: (pageNum: number) => Promise<PdfPageLike>
  cleanup?: () => Promise<void> | void
  loadingTask?: { destroy?: () => Promise<void> }
}

export type PdfJsLoader = () => Promise<{
  GlobalWorkerOptions?: { workerSrc: string }
  workerSrc?: string
  getDocument: (params: {
    data: Uint8Array
    password?: string | undefined
    disableFontFace?: boolean
    useSystemFonts?: boolean
  }) => { promise: Promise<PdfDocumentLike>; destroy?: () => Promise<void> }
}>

const MONTH_MAP: Record<string, string> = {
  jan: '01',
  feb: '02',
  mar: '03',
  apr: '04',
  may: '05',
  jun: '06',
  jul: '07',
  aug: '08',
  sep: '09',
  oct: '10',
  nov: '11',
  dec: '12',
}

export function normalizeDateToken(token: string): string | null {
  const clean = token.trim()
  let m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(clean)
  if (m) return `${m[1]}-${m[2]}-${m[3]}`

  m = /^(\d{1,2})[/-](\d{1,2})[/-](\d{2,4})$/.exec(clean)
  if (m) {
    const day = m[1]!.padStart(2, '0')
    const month = m[2]!.padStart(2, '0')
    const yearRaw = m[3]!
    const year = yearRaw.length === 2 ? `20${yearRaw}` : yearRaw
    const dNum = Number(day)
    const mNum = Number(month)
    if (dNum >= 1 && dNum <= 31 && mNum >= 1 && mNum <= 12) {
      return `${year}-${month}-${day}`
    }
  }

  m = /^(\d{1,2})[-\s/]([A-Za-z]{3})[-\s/](\d{2,4})$/.exec(clean)
  if (m) {
    const day = m[1]!.padStart(2, '0')
    const month = MONTH_MAP[m[2]!.toLowerCase()]
    const yearRaw = m[3]!
    const year = yearRaw.length === 2 ? `20${yearRaw}` : yearRaw
    if (month) return `${year}-${month}-${day}`
  }

  return null
}

export function parseAmountToken(raw: string): number | null {
  const trimmed = raw.trim()
  if (!trimmed) return null
  const cleaned = trimmed
    .replace(/[₹$,\s]/g, '')
    .replace(/^(INR|Rs\.?)/i, '')
    .replace(/(Dr|Cr)\.?$/i, '')
  if (!/^-?\d+(\.\d{1,2})?$/.test(cleaned)) return null
  const num = Number(cleaned)
  if (!Number.isFinite(num)) return null
  return Math.round(Math.abs(num) * 100)
}

function defaultPdfJsLoader(): ReturnType<PdfJsLoader> {
  return Promise.all([
    import('pdfjs-dist'),
    import('pdfjs-dist/build/pdf.worker.min.mjs?url'),
  ]).then(([pdfjs, workerModule]) => ({
    GlobalWorkerOptions: pdfjs.GlobalWorkerOptions,
    workerSrc: workerModule.default,
    getDocument: pdfjs.getDocument as unknown as Awaited<ReturnType<PdfJsLoader>>['getDocument'],
  }))
}

/**
 * Lazy-loads `pdfjs-dist` on demand, extracts text items grouped by row
 * baseline (`y`) and sorted left-to-right (`x`), and preserves column spacing
 * when items have noticeable horizontal gaps so column mapping can auto-detect
 * table columns.
 */
export async function extractPdfLines(
  data: ArrayBuffer,
  password?: string,
  loader: PdfJsLoader = defaultPdfJsLoader,
): Promise<string[]> {
  const pdfjs = await loader()
  if (pdfjs.GlobalWorkerOptions && pdfjs.workerSrc) {
    pdfjs.GlobalWorkerOptions.workerSrc = pdfjs.workerSrc
  }

  let doc: PdfDocumentLike
  let loadingTask: { promise: Promise<PdfDocumentLike>; destroy?: () => Promise<void> }
  try {
    loadingTask = pdfjs.getDocument({
      data: new Uint8Array(data),
      password: password || undefined,
    })
    doc = await loadingTask.promise
  } catch (err) {
    const name = (err as { name?: string; code?: number })?.name
    const code = (err as { code?: number })?.code
    if (name === 'PasswordException') {
      if (code === 2) {
        throw new PdfStatementError('invalid_password', 'Incorrect PDF password. Please try again.')
      }
      throw new PdfStatementError('password_required', 'This PDF is password-protected.')
    }
    throw new PdfStatementError(
      'corrupt_pdf',
      'Could not read this PDF file. Check that it is valid.',
    )
  }

  const allLines: string[] = []
  let totalChars = 0

  try {
    for (let pageNum = 1; pageNum <= doc.numPages; pageNum++) {
      const page = await doc.getPage(pageNum)
      const textContent = await page.getTextContent()
      const byRow = new Map<number, Array<{ x: number; endX: number; str: string }>>()

      for (const rawItem of textContent.items) {
        if (!('str' in rawItem) || typeof rawItem.str !== 'string' || !rawItem.str.trim()) continue
        const transform = Array.isArray((rawItem as PdfTextItemLike).transform)
          ? (rawItem as PdfTextItemLike).transform!
          : [1, 0, 0, 1, 0, 0]
        const x = Number(transform[4] ?? 0)
        const y = Math.round(Number(transform[5] ?? 0) / 3) * 3
        const width = typeof (rawItem as { width?: number }).width === 'number'
          ? (rawItem as { width: number }).width
          : rawItem.str.length * 4
        const bucket = byRow.get(y) ?? []
        bucket.push({ x, endX: x + width, str: rawItem.str.trim() })
        byRow.set(y, bucket)
        totalChars += rawItem.str.trim().length
      }

      const sortedRows = Array.from(byRow.entries()).sort((a, b) => b[0] - a[0])
      for (const [, items] of sortedRows) {
        items.sort((a, b) => a.x - b.x)
        let line = ''
        for (let i = 0; i < items.length; i++) {
          const item = items[i]!
          if (i === 0) {
            line = item.str
          } else {
            const gap = item.x - items[i - 1]!.endX
            // Preserve column boundaries using double-space when items are spaced apart.
            line += gap > 8 ? `  ${item.str}` : ` ${item.str}`
          }
        }
        if (line.trim()) allLines.push(line.trim())
      }
    }
  } finally {
    await Promise.resolve(doc.cleanup?.()).catch(() => {})
    await Promise.resolve(doc.loadingTask?.destroy?.() ?? loadingTask.destroy?.()).catch(() => {})
  }

  if (totalChars < 20) {
    throw new PdfStatementError(
      'scanned_or_unreadable',
      'This PDF appears to be scanned or contains no selectable text. Use a text-based PDF or CSV statement instead.',
    )
  }

  return allLines
}

function splitRowColumns(line: string): string[] {
  if (line.includes('\t')) {
    return line.split('\t').map((c) => c.trim())
  }
  return line
    .trim()
    .split(/\s{2,}/)
    .map((c) => c.trim())
    .filter((c) => c.length > 0)
}

function detectMappingFromHeaders(headers: string[]): PdfColumnMapping {
  const mapping: PdfColumnMapping = {
    dateCol: '',
    descriptionCol: '',
    amountCol: '',
    debitCol: '',
    creditCol: '',
    directionCol: '',
    balanceCol: '',
  }

  headers.forEach((h, idx) => {
    const key = h.toLowerCase()
    const col = String(idx)
    if (!mapping.dateCol && /\b(date|txn\s*date|value\s*date)\b/.test(key)) {
      mapping.dateCol = col
    } else if (!mapping.descriptionCol && /\b(desc|narration|particulars|details|merchant|payee|remarks)\b/.test(key)) {
      mapping.descriptionCol = col
    } else if (!mapping.debitCol && /\b(debit|withdrawal|dr|spent)\b/.test(key)) {
      mapping.debitCol = col
    } else if (!mapping.creditCol && /\b(credit|deposit|cr|received)\b/.test(key)) {
      mapping.creditCol = col
    } else if (!mapping.balanceCol && /\b(balance|bal|closing)\b/.test(key)) {
      mapping.balanceCol = col
    } else if (!mapping.directionCol && /\b(type|dr\/cr|direction)\b/.test(key)) {
      mapping.directionCol = col
    } else if (!mapping.amountCol && /\b(amount|amt|value)\b/.test(key)) {
      mapping.amountCol = col
    }
  })

  return mapping
}

function detectHeaderRow(cells: string[]): boolean {
  const joined = cells.join(' ').toLowerCase()
  const keywords = ['date', 'description', 'narration', 'particulars', 'debit', 'credit', 'amount', 'balance', 'withdrawal', 'deposit']
  let hits = 0
  for (const kw of keywords) {
    if (joined.includes(kw)) hits += 1
  }
  return hits >= 2
}

/**
 * Splits extracted PDF lines into a tabular preview when lines contain
 * multi-space or tab-delimited columns, enabling editable column mapping.
 */
export function extractPdfTableRows(lines: string[]): PdfTableExtraction | null {
  const entries = lines
    .map((line) => ({ line, cols: splitRowColumns(line) }))
    .filter((entry) => entry.cols.length >= 3)

  if (entries.length === 0) return null

  const headerIdx = entries.findIndex((e) => detectHeaderRow(e.cols))
  const hasHeaderRow = headerIdx >= 0
  const headerLen = hasHeaderRow ? entries[headerIdx]!.cols.length : 0

  const aligned = entries.map((entry, idx) => {
    if (
      hasHeaderRow &&
      idx !== headerIdx &&
      entry.cols.length < headerLen &&
      !entry.line.includes('\t')
    ) {
      const exact = entry.line
        .trim()
        .split(/\s{2}/)
        .map((c) => c.trim())
      if (exact.length === headerLen) {
        return exact
      }
    }
    return entry.cols
  })

  const maxCols = Math.max(...aligned.map((r) => r.length))
  const padRow = (row: string[]) =>
    row.length >= maxCols ? row.slice(0, maxCols) : [...row, ...Array(maxCols - row.length).fill('')]

  const headers = hasHeaderRow
    ? padRow(aligned[headerIdx]!).map((h, idx) => h || `Column ${idx + 1}`)
    : Array.from({ length: maxCols }, (_, idx) => `Column ${idx + 1}`)

  const dataRows = aligned
    .filter((_, idx) => idx !== headerIdx)
    .map(padRow)

  if (dataRows.length === 0) return null

  const detected = detectMappingFromHeaders(headers)
  // Heuristic fallback when no header keywords matched
  if (!detected.dateCol) {
    const dateIdx = dataRows[0]!.findIndex((cell) => normalizeDateToken(cell) !== null)
    if (dateIdx >= 0) detected.dateCol = String(dateIdx)
  }
  if (!detected.descriptionCol && detected.dateCol) {
    const nextIdx = Number(detected.dateCol) + 1
    if (nextIdx < maxCols) detected.descriptionCol = String(nextIdx)
  }
  if (!detected.amountCol && !detected.debitCol && !detected.creditCol) {
    for (let i = 0; i < maxCols; i++) {
      if (String(i) === detected.dateCol || String(i) === detected.descriptionCol) continue
      if (dataRows.some((r) => parseAmountToken(r[i] ?? '') !== null)) {
        detected.amountCol = String(i)
        break
      }
    }
  }

  return {
    headers,
    rows: dataRows,
    detectedMapping: detected,
    hasHeaderRow,
  }
}

function getCell(row: string[], col: string): string {
  if (col === '') return ''
  const idx = Number(col)
  if (!Number.isInteger(idx) || idx < 0 || idx >= row.length) return ''
  return (row[idx] ?? '').trim()
}

function inferDirection(
  rawAmount: string,
  directionCell: string,
  description: string,
): 'debit' | 'credit' {
  const dirLower = directionCell.trim().toLowerCase()
  const amtLower = rawAmount.trim().toLowerCase()
  if (dirLower === 'cr' || dirLower === 'credit' || dirLower === 'income' || amtLower.endsWith('cr') || amtLower.endsWith('cr.')) {
    return 'credit'
  }
  if (dirLower === 'dr' || dirLower === 'debit' || dirLower === 'expense' || amtLower.endsWith('dr') || amtLower.endsWith('dr.')) {
    return 'debit'
  }
  if (rawAmount.trim().startsWith('-')) return 'debit'
  if (/\b(salary|refund|cashback|credit|deposit|interest|dividend|neft cr|imps cr)\b/i.test(description)) {
    return 'credit'
  }
  return 'debit'
}

/**
 * Converts tabular PDF rows into `StatementLine[]` according to the user's
 * chosen column mapping. Supports either a single Amount column OR separate
 * Debit/Credit columns.
 */
export function parseStatementRowsWithMapping(
  rows: string[][],
  mapping: PdfColumnMapping,
): StatementLine[] {
  if (mapping.dateCol === '') return []
  const hasAmountCol = mapping.amountCol !== ''
  const hasDebitOrCredit = mapping.debitCol !== '' || mapping.creditCol !== ''
  if (!hasAmountCol && !hasDebitOrCredit) return []

  const results: StatementLine[] = []
  let idx = 0

  for (const row of rows) {
    const rawDate = getCell(row, mapping.dateCol)
    const isoDate = normalizeDateToken(rawDate)
    if (!isoDate) continue

    const description = getCell(row, mapping.descriptionCol) || 'Statement entry'
    const directionCell = getCell(row, mapping.directionCol)
    const balanceRaw = getCell(row, mapping.balanceCol)
    const balanceMinor = balanceRaw ? parseAmountToken(balanceRaw) : null

    let amountMinor: number | null = null
    let direction: 'debit' | 'credit' = 'debit'

    if (hasDebitOrCredit) {
      const debitRaw = getCell(row, mapping.debitCol)
      const creditRaw = getCell(row, mapping.creditCol)
      const debitMinor = debitRaw ? parseAmountToken(debitRaw) : null
      const creditMinor = creditRaw ? parseAmountToken(creditRaw) : null
      if (debitMinor && debitMinor > 0) {
        amountMinor = debitMinor
        direction = 'debit'
      } else if (creditMinor && creditMinor > 0) {
        amountMinor = creditMinor
        direction = 'credit'
      }
    }

    if ((amountMinor === null || amountMinor <= 0) && hasAmountCol) {
      const rawAmt = getCell(row, mapping.amountCol)
      const parsedAmt = parseAmountToken(rawAmt)
      if (parsedAmt && parsedAmt > 0) {
        amountMinor = parsedAmt
        direction = inferDirection(rawAmt, directionCell, description)
      }
    }

    if (!amountMinor || amountMinor <= 0) continue

    idx += 1
    results.push({
      id: `pdf-row-${idx}-${isoDate}-${amountMinor}`,
      date: isoDate,
      description,
      amountMinor,
      direction,
      balanceMinor,
      rawLine: row.filter(Boolean).join('  '),
    })
  }

  return results
}

/**
 * Pure regex fallback parser converting single-space PDF text lines into
 * candidate `StatementLine` rows.
 */
export function parseStatementTextLines(lines: string[]): StatementLine[] {
  const results: StatementLine[] = []
  const dateStartRe =
    /^(\d{4}-\d{2}-\d{2}|\d{1,2}[/-]\d{1,2}[/-]\d{2,4}|\d{1,2}[-\s/][A-Za-z]{3}[-\s/]\d{2,4})\s+(.+)$/
  const amountRe =
    /((?:₹|INR|Rs\.?\s*)?-?\d{1,3}(?:,\d{2,3})*(?:\.\d{1,2})|-?\d+\.\d{1,2})(?:\s*(Dr|Cr)\.?)?/gi

  let idx = 0
  for (const rawLine of lines) {
    const trimmed = rawLine.trim().replace(/\s+/g, ' ')
    if (trimmed.length < 10) continue

    const dm = dateStartRe.exec(trimmed)
    if (!dm) continue
    const isoDate = normalizeDateToken(dm[1]!)
    if (!isoDate) continue

    const rest = dm[2]!
    const matches = Array.from(rest.matchAll(amountRe))
    if (matches.length === 0) continue

    const firstMatch = matches[0]!
    const amountMinor = parseAmountToken(firstMatch[1]!)
    if (!amountMinor || amountMinor <= 0) continue

    const marker = (firstMatch[2] ?? '').toLowerCase()
    const beforeAmount = rest.slice(0, firstMatch.index ?? rest.length).trim()
    const description = beforeAmount.replace(/[-|:]+$/, '').trim() || 'Statement entry'

    const direction = inferDirection(firstMatch[1]!, marker, description)

    let balanceMinor: number | null = null
    if (matches.length >= 2) {
      const last = matches[matches.length - 1]!
      balanceMinor = parseAmountToken(last[1]!)
    }

    idx += 1
    results.push({
      id: `pdf-line-${idx}-${isoDate}-${amountMinor}`,
      date: isoDate,
      description,
      amountMinor,
      direction,
      balanceMinor,
      rawLine: trimmed,
    })
  }

  return results
}

function dayDiff(a: string, b: string): number {
  const ta = Date.parse(`${a}T00:00:00Z`)
  const tb = Date.parse(`${b}T00:00:00Z`)
  if (!Number.isFinite(ta) || !Number.isFinite(tb)) return 999
  return Math.abs(Math.round((ta - tb) / 86400000))
}

export function flagDuplicateStatementLines(
  lines: StatementLine[],
  existingTransactions: Transaction[],
  windowDays = 3,
): StatementLine[] {
  const active = existingTransactions.filter((tx) => !tx.deletedAt)
  return lines.map((line) => {
    const expectedType = line.direction === 'credit' ? 'income' : 'expense'
    const dup = active.some(
      (tx) =>
        tx.type === expectedType &&
        (tx.baseAmountMinor ?? tx.amountMinor) === line.amountMinor &&
        dayDiff(tx.occurredOn, line.date) <= windowDays,
    )
    return { ...line, possibleDuplicate: dup }
  })
}
