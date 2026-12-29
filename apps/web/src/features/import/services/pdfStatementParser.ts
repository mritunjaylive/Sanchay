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

interface PositionedRun {
  text: string
  startX: number
  endX: number
}

type HeaderRole =
  | 'date'
  | 'description'
  | 'debit'
  | 'credit'
  | 'amount'
  | 'balance'
  | 'direction'
  | 'other'

interface HeaderColumn {
  index: number
  label: string
  startX: number
  endX: number
  centerX: number
  role: HeaderRole
  isNumeric: boolean
}

const NUMERIC_VALUE_RE =
  /^[-+]?(?:₹|INR|Rs\.?\s*)?[\d,]+(?:\.\d{1,2})?(?:\s*(?:Dr|Cr)\.?)?$/i

const NON_CONTINUATION_LINE_RE =
  /^(page\s+\d+|opening\s+balance|closing\s+balance|brought\s+forward|carried\s+forward|b\/f\b|c\/f\b|statement\s+summary|total\b|grand\s+total|generated\s+on|end\s+of\s+statement|\*\*)/i

function classifyHeaderRole(label: string): HeaderRole {
  const key = label.toLowerCase()
  if (/\b(date|txn\s*date|value\s*date)\b/.test(key)) return 'date'
  if (/\b(desc|description|narration|particulars|details|merchant|payee|remarks)\b/.test(key)) return 'description'
  if (/\b(debit|withdrawal|dr|spent)\b/.test(key)) return 'debit'
  if (/\b(credit|deposit|cr|received)\b/.test(key)) return 'credit'
  if (/\b(balance|bal|closing)\b/.test(key)) return 'balance'
  if (/\b(type|dr\/cr|direction)\b/.test(key)) return 'direction'
  if (/\b(amount|amt|value)\b/.test(key)) return 'amount'
  return 'other'
}

function mergeRowItemsIntoRuns(
  items: Array<{ x: number; endX: number; str: string }>,
  gapThreshold = 8,
): PositionedRun[] {
  if (items.length === 0) return []
  const sorted = [...items].sort((a, b) => a.x - b.x)
  const runs: PositionedRun[] = []
  for (const item of sorted) {
    const prev = runs[runs.length - 1]
    if (prev && item.x - prev.endX <= gapThreshold) {
      prev.text = `${prev.text} ${item.str}`
      prev.endX = Math.max(prev.endX, item.endX)
    } else {
      runs.push({ text: item.str, startX: item.x, endX: item.endX })
    }
  }
  return runs
}

function buildHeaderColumns(runs: PositionedRun[]): HeaderColumn[] {
  const usedRoles = new Set<HeaderRole>()
  return runs.map((run, index) => {
    let role = classifyHeaderRole(run.text)
    if (role !== 'other' && usedRoles.has(role)) {
      role = 'other'
    } else if (role !== 'other') {
      usedRoles.add(role)
    }
    return {
      index,
      label: run.text.trim(),
      startX: run.startX,
      endX: run.endX,
      centerX: (run.startX + run.endX) / 2,
      role,
      isNumeric: role === 'debit' || role === 'credit' || role === 'amount' || role === 'balance',
    }
  })
}

function assignRunToColumn(run: PositionedRun, columns: HeaderColumn[]): number {
  const text = run.text.trim()
  const runCenter = (run.startX + run.endX) / 2

  // Date tokens strongly prefer the date column when reasonably aligned.
  if (normalizeDateToken(text) !== null) {
    const dateCol = columns.find((c) => c.role === 'date')
    if (dateCol) {
      const nextCol = columns[dateCol.index + 1]
      if (!nextCol || run.startX < nextCol.startX - 4) {
        return dateCol.index
      }
    }
  }

  // Numeric amounts (especially right-aligned Debit / Credit / Balance columns)
  // are matched by right-edge alignment + overlap with numeric header columns.
  if (NUMERIC_VALUE_RE.test(text)) {
    const numericCols = columns.filter((c) => c.isNumeric)
    let bestIdx = -1
    let bestScore = Infinity
    for (const col of numericCols) {
      const overlap = Math.max(0, Math.min(run.endX, col.endX) - Math.max(run.startX, col.startX))
      const rightDist = Math.abs(run.endX - col.endX)
      const centerDist = Math.abs(runCenter - col.centerX)
      const prevCol = columns[col.index - 1]
      const nextCol = columns[col.index + 1]
      const inBand =
        (prevCol ? run.endX > prevCol.endX + 4 : true) &&
        (nextCol ? run.startX < nextCol.startX - 4 : true)

      if (overlap > 0 || rightDist <= 45 || (inBand && rightDist <= 65)) {
        // Right-edge alignment dominates; overlap breaks near ties in favor of the column the value sits under.
        const score = rightDist - overlap * 0.5 + centerDist * 0.05
        if (score < bestScore) {
          bestScore = score
          bestIdx = col.index
        }
      }
    }
    if (bestIdx >= 0) return bestIdx
  }

  // Non-numeric text (or numeric ref sitting far left inside a description column)
  // matches by left-edge band / closest left edge.
  for (let i = 0; i < columns.length; i++) {
    const col = columns[i]!
    const prevCol = columns[i - 1]
    const nextCol = columns[i + 1]
    const bandLeft = prevCol ? Math.min(col.startX - 10, (prevCol.endX + col.startX) / 2) : -Infinity
    const bandRight = nextCol ? nextCol.startX - 6 : Infinity
    if (run.startX >= bandLeft && run.startX < bandRight) {
      return col.index
    }
  }

  let bestIdx = 0
  let bestDist = Infinity
  for (const col of columns) {
    const dist = Math.abs(run.startX - col.startX)
    if (dist < bestDist) {
      bestDist = dist
      bestIdx = col.index
    }
  }
  return bestIdx
}

/**
 * Lazy-loads `pdfjs-dist` on demand, extracts text items grouped by row
 * baseline (`y`) and sorted left-to-right (`x`).
 *
 * When a header row is detected, every row's items are assigned to columns
 * using the header's x-positions (preserving blank cells verbatim as `\t`,
 * handling right-aligned amounts, and merging wrapped description lines into
 * the previous transaction row). Without a header row, items are joined using
 * double-space gaps.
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

  const allRowRuns: PositionedRun[][] = []
  let totalChars = 0

  try {
    for (let pageNum = 1; pageNum <= doc.numPages; pageNum++) {
      const page = await doc.getPage(pageNum)
      const textContent = await page.getTextContent()
      const byRow = new Map<number, Array<{ x: number; endX: number; str: string }>>()

      for (const rawItem of textContent.items) {
        if (!('str' in rawItem) || typeof rawItem.str !== 'string' || !rawItem.str.trim()) continue
        const trimmed = rawItem.str.trim()
        const transform = Array.isArray((rawItem as PdfTextItemLike).transform)
          ? (rawItem as PdfTextItemLike).transform!
          : [1, 0, 0, 1, 0, 0]
        const x = Number(transform[4] ?? 0)
        const y = Math.round(Number(transform[5] ?? 0) / 3) * 3
        const rawWidth = (rawItem as { width?: number }).width
        const width = typeof rawWidth === 'number' && rawWidth > 0 ? rawWidth : trimmed.length * 4
        const bucket = byRow.get(y) ?? []
        bucket.push({ x, endX: x + width, str: trimmed })
        byRow.set(y, bucket)
        totalChars += trimmed.length
      }

      const sortedRows = Array.from(byRow.entries()).sort((a, b) => b[0] - a[0])
      for (const [, items] of sortedRows) {
        const runs = mergeRowItemsIntoRuns(items)
        if (runs.length > 0) allRowRuns.push(runs)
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

  // Detect the first header row with >= 3 columns to anchor positional column assignment.
  const firstHeaderIdx = allRowRuns.findIndex(
    (runs) => runs.length >= 3 && detectHeaderRow(runs.map((r) => r.text)),
  )

  if (firstHeaderIdx < 0) {
    // No header row detected — preserve gap-based text formatting.
    return allRowRuns.map((runs) => runs.map((r) => r.text).join('  ').trim()).filter(Boolean)
  }

  let columns = buildHeaderColumns(allRowRuns[firstHeaderIdx]!)
  const headerLabels = columns.map((c) => c.label)
  const dateIdx = columns.find((c) => c.role === 'date')?.index ?? -1
  const descIdx = columns.find((c) => c.role === 'description')?.index ?? -1
  const numericIndices = columns.filter((c) => c.isNumeric).map((c) => c.index)

  const tableRows: string[][] = []
  let lastDataRowHasDate = false

  for (let rIdx = firstHeaderIdx + 1; rIdx < allRowRuns.length; rIdx++) {
    const runs = allRowRuns[rIdx]!
    // If the header repeats on later pages, refresh x-anchors (handles shifted margins) and skip emitting it.
    if (runs.length >= 3 && detectHeaderRow(runs.map((r) => r.text))) {
      const nextCols = buildHeaderColumns(runs)
      if (nextCols.length === columns.length) {
        columns = nextCols
      }
      lastDataRowHasDate = false
      continue
    }

    const cells = Array<string>(headerLabels.length).fill('')
    for (const run of runs) {
      const colIdx = assignRunToColumn(run, columns)
      if (colIdx >= 0 && colIdx < cells.length) {
        cells[colIdx] = cells[colIdx] ? `${cells[colIdx]} ${run.text}` : run.text
      }
    }

    const hasDate = dateIdx >= 0 && normalizeDateToken(cells[dateIdx] ?? '') !== null
    const hasNumeric = numericIndices.some((idx) => (cells[idx] ?? '').trim() !== '')
    const descText = descIdx >= 0 ? (cells[descIdx] ?? '').trim() : ''
    const nonEmptyCount = cells.filter((c) => c.trim() !== '').length
    const joinedLine = cells.filter(Boolean).join(' ').trim()

    if (!joinedLine) continue

    // Wrapped description continuation: no date, no numeric amount/balance, has description text,
    // and immediately follows a transaction row (not a footer/total/page marker).
    if (
      lastDataRowHasDate &&
      !hasDate &&
      !hasNumeric &&
      descText &&
      nonEmptyCount <= 2 &&
      !NON_CONTINUATION_LINE_RE.test(joinedLine) &&
      tableRows.length > 0 &&
      descIdx >= 0
    ) {
      const prevRow = tableRows[tableRows.length - 1]!
      prevRow[descIdx] = prevRow[descIdx] ? `${prevRow[descIdx]} ${descText}` : descText
      continue
    }

    if (NON_CONTINUATION_LINE_RE.test(joinedLine) && !hasDate) {
      lastDataRowHasDate = false
      continue
    }

    tableRows.push(cells)
    lastDataRowHasDate = hasDate
  }

  return [headerLabels.join('\t'), ...tableRows.map((row) => row.join('\t'))]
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
