import { zipSync, strToU8 } from 'fflate'
import type { Account, Category, Transaction } from '@sanchay/shared'
import { accountBalance } from '../../../domain/balance'
import { todayLocal } from '../../../domain/dates'
import { formatMoney, getCurrencyExponent, minorToDecimalString } from '../../../lib/money'
import { saveExportedFile } from '../../../lib/platform'

export interface ExportFilterOptions {
  dateFrom?: string
  dateTo?: string
  accountId?: string
  type?: 'all' | 'income' | 'expense' | 'transfer' | 'adjustment'
  baseCurrency: string
  locale?: string
}

export interface ExportRow {
  date: string
  time: string
  type: string
  accountName: string
  toAccountName: string
  categoryName: string
  payee: string
  amountMinor: number
  amountDecimal: string
  currency: string
  baseAmountMinor: number
  baseAmountDecimal: string
  baseCurrency: string
  note: string
}

export interface ExportAccountSummary {
  name: string
  kind: string
  currency: string
  balanceMinor: number
  balanceDecimal: string
  lastReconciledAt: string | null
}

export interface ExportDataset {
  rows: ExportRow[]
  accountsSummary: ExportAccountSummary[]
  totalIncomeBaseMinor: number
  totalExpenseBaseMinor: number
  netBaseMinor: number
  baseCurrency: string
}

export function buildExportDataset(
  transactions: Transaction[],
  accounts: Account[],
  categories: Category[],
  options: ExportFilterOptions,
): ExportDataset {
  const accountMap = new Map<string, Account>()
  accounts.forEach((a) => accountMap.set(a.id, a))

  const categoryMap = new Map<string, Category>()
  categories.forEach((c) => categoryMap.set(c.id, c))

  const filtered = transactions
    .filter((tx) => {
      if (tx.deletedAt) return false
      if (options.dateFrom && tx.occurredOn < options.dateFrom) return false
      if (options.dateTo && tx.occurredOn > options.dateTo) return false
      if (options.type && options.type !== 'all' && tx.type !== options.type) return false
      if (
        options.accountId &&
        options.accountId !== 'all' &&
        tx.accountId !== options.accountId &&
        tx.toAccountId !== options.accountId
      ) {
        return false
      }
      return true
    })
    .sort((a, b) => {
      const cmp = b.occurredOn.localeCompare(a.occurredOn)
      if (cmp !== 0) return cmp
      return (b.occurredTime ?? '').localeCompare(a.occurredTime ?? '')
    })

  let totalIncomeBaseMinor = 0
  let totalExpenseBaseMinor = 0

  const rows: ExportRow[] = filtered.map((tx) => {
    const acc = accountMap.get(tx.accountId)
    const toAcc = tx.toAccountId ? accountMap.get(tx.toAccountId) : undefined
    const cat = tx.categoryId ? categoryMap.get(tx.categoryId) : undefined
    const curr = acc?.currency ?? options.baseCurrency
    const baseMinor = tx.baseAmountMinor ?? tx.amountMinor

    if (tx.type === 'income') totalIncomeBaseMinor += baseMinor
    else if (tx.type === 'expense') totalExpenseBaseMinor += baseMinor

    const signedMinor =
      tx.type === 'expense' || (tx.type === 'adjustment' && tx.adjustmentSign === '-')
        ? -tx.amountMinor
        : tx.amountMinor

    const signedBaseMinor =
      tx.type === 'expense' || (tx.type === 'adjustment' && tx.adjustmentSign === '-')
        ? -baseMinor
        : baseMinor

    return {
      date: tx.occurredOn,
      time: tx.occurredTime ?? '',
      type: tx.type,
      accountName: acc?.name ?? '',
      toAccountName: toAcc?.name ?? '',
      categoryName: cat?.name ?? '',
      payee: tx.payee ?? '',
      amountMinor: signedMinor,
      amountDecimal: minorToDecimalString(signedMinor, curr),
      currency: curr,
      baseAmountMinor: signedBaseMinor,
      baseAmountDecimal: minorToDecimalString(signedBaseMinor, options.baseCurrency),
      baseCurrency: options.baseCurrency,
      note: tx.note ?? '',
    }
  })

  const accountsSummary: ExportAccountSummary[] = accounts
    .filter((a) => !a.deletedAt && !a.archivedAt)
    .map((a) => {
      const bal = accountBalance(a, transactions)
      return {
        name: a.name,
        kind: a.kind,
        currency: a.currency,
        balanceMinor: bal,
        balanceDecimal: minorToDecimalString(bal, a.currency),
        lastReconciledAt: a.lastReconciledAt ?? null,
      }
    })

  return {
    rows,
    accountsSummary,
    totalIncomeBaseMinor,
    totalExpenseBaseMinor,
    netBaseMinor: totalIncomeBaseMinor - totalExpenseBaseMinor,
    baseCurrency: options.baseCurrency,
  }
}

function escapeDelimited(val: string, delim: ',' | '\t', untrustedText = false): string {
  const safeValue = untrustedText && /^\s*[=+\-@]/.test(val) ? `'${val}` : val
  const needsQuotes =
    safeValue.includes(delim) ||
    safeValue.includes('"') ||
    safeValue.includes('\n') ||
    safeValue.includes('\r')
  if (!needsQuotes) return safeValue
  return `"${safeValue.replace(/"/g, '""')}"`
}

export function generateCsvBytes(dataset: ExportDataset, delimiter: ',' | '\t' = ','): Uint8Array {
  const headers = [
    'Date',
    'Time',
    'Type',
    'Account',
    'To Account',
    'Category',
    'Payee',
    'Amount',
    'Currency',
    'Base Amount',
    'Base Currency',
    'Note',
  ]

  const lines = [
    headers.map((h) => escapeDelimited(h, delimiter)).join(delimiter),
    ...dataset.rows.map((r) =>
      [
        r.date,
        r.time,
        r.type,
        r.accountName,
        r.toAccountName,
        r.categoryName,
        r.payee,
        r.amountDecimal,
        r.currency,
        r.baseAmountDecimal,
        r.baseCurrency,
        r.note,
      ]
        .map((value, index) =>
          escapeDelimited(value, delimiter, [3, 4, 5, 6, 11].includes(index)),
        )
        .join(delimiter),
    ),
  ]

  // UTF-8 BOM preserves non-ASCII characters when opened in Microsoft Excel
  return strToU8('\uFEFF' + lines.join('\r\n'))
}

function escapeXml(str: string): string {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;')
}

function colLetters(colIndexZeroBased: number): string {
  let n = colIndexZeroBased + 1
  let result = ''
  while (n > 0) {
    const rem = (n - 1) % 26
    result = String.fromCharCode(65 + rem) + result
    n = Math.floor((n - 1) / 26)
  }
  return result
}

type SheetCell = { type: 's'; value: string } | { type: 'n'; value: string }

function buildWorksheetXml(
  rows: Array<{ styleIdx?: number; cells: SheetCell[] }>,
  colWidths: number[],
): string {
  const colsXml = colWidths
    .map(
      (w, idx) =>
        `<col min="${idx + 1}" max="${idx + 1}" width="${w}" customWidth="1"/>`,
    )
    .join('')

  const rowsXml = rows
    .map((row, rowIdx) => {
      const rNum = rowIdx + 1
      const styleAttr = row.styleIdx ? ` s="${row.styleIdx}"` : ''
      const cellsXml = row.cells
        .map((cell, colIdx) => {
          const ref = `${colLetters(colIdx)}${rNum}`
          if (cell.type === 'n') {
            return `<c r="${ref}" t="n"${styleAttr}><v>${escapeXml(cell.value)}</v></c>`
          }
          return `<c r="${ref}" t="inlineStr"${styleAttr}><is><t xml:space="preserve">${escapeXml(cell.value)}</t></is></c>`
        })
        .join('')
      return `<row r="${rNum}">${cellsXml}</row>`
    })
    .join('')

  return (
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
    `<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">` +
    `<cols>${colsXml}</cols>` +
    `<sheetData>${rowsXml}</sheetData>` +
    `</worksheet>`
  )
}

export function generateXlsxBytes(dataset: ExportDataset): Uint8Array {
  const txSheetRows: Array<{ styleIdx?: number; cells: SheetCell[] }> = [
    {
      styleIdx: 1,
      cells: [
        'Date',
        'Time',
        'Type',
        'Account',
        'To Account',
        'Category',
        'Payee',
        'Amount',
        'Currency',
        'Base Amount',
        'Base Currency',
        'Note',
      ].map((v) => ({ type: 's', value: v })),
    },
    ...dataset.rows.map((r) => ({
      cells: [
        { type: 's' as const, value: r.date },
        { type: 's' as const, value: r.time },
        { type: 's' as const, value: r.type },
        { type: 's' as const, value: r.accountName },
        { type: 's' as const, value: r.toAccountName },
        { type: 's' as const, value: r.categoryName },
        { type: 's' as const, value: r.payee },
        { type: 'n' as const, value: r.amountDecimal },
        { type: 's' as const, value: r.currency },
        { type: 'n' as const, value: r.baseAmountDecimal },
        { type: 's' as const, value: r.baseCurrency },
        { type: 's' as const, value: r.note },
      ],
    })),
  ]

  const summaryRows: Array<{ styleIdx?: number; cells: SheetCell[] }> = [
    {
      styleIdx: 1,
      cells: [
        { type: 's', value: 'Sanchay Financial Summary' },
        { type: 's', value: 'Value' },
        { type: 's', value: 'Currency' },
      ],
    },
    {
      cells: [
        { type: 's', value: 'Transactions Count' },
        { type: 'n', value: String(dataset.rows.length) },
        { type: 's', value: '' },
      ],
    },
    {
      cells: [
        { type: 's', value: 'Total Income' },
        { type: 'n', value: minorToDecimalString(dataset.totalIncomeBaseMinor, dataset.baseCurrency) },
        { type: 's', value: dataset.baseCurrency },
      ],
    },
    {
      cells: [
        { type: 's', value: 'Total Expenses' },
        { type: 'n', value: minorToDecimalString(dataset.totalExpenseBaseMinor, dataset.baseCurrency) },
        { type: 's', value: dataset.baseCurrency },
      ],
    },
    {
      cells: [
        { type: 's', value: 'Net Total' },
        { type: 'n', value: minorToDecimalString(dataset.netBaseMinor, dataset.baseCurrency) },
        { type: 's', value: dataset.baseCurrency },
      ],
    },
    { cells: [{ type: 's', value: '' }] },
    {
      styleIdx: 1,
      cells: [
        { type: 's', value: 'Account Name' },
        { type: 's', value: 'Balance' },
        { type: 's', value: 'Currency' },
        { type: 's', value: 'Kind' },
      ],
    },
    ...dataset.accountsSummary.map((a) => ({
      cells: [
        { type: 's' as const, value: a.name },
        { type: 'n' as const, value: a.balanceDecimal },
        { type: 's' as const, value: a.currency },
        { type: 's' as const, value: a.kind },
      ],
    })),
  ]

  const sheet1Xml = buildWorksheetXml(
    txSheetRows,
    [12, 8, 11, 18, 18, 18, 22, 14, 10, 14, 14, 28],
  )
  const sheet2Xml = buildWorksheetXml(summaryRows, [28, 16, 12, 16])

  const contentTypes =
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
    `<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">` +
    `<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>` +
    `<Default Extension="xml" ContentType="application/xml"/>` +
    `<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>` +
    `<Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>` +
    `<Override PartName="/xl/worksheets/sheet2.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>` +
    `<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>` +
    `</Types>`

  const rootRels =
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
    `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">` +
    `<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>` +
    `</Relationships>`

  const workbookXml =
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
    `<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">` +
    `<sheets>` +
    `<sheet name="Transactions" sheetId="1" r:id="rId1"/>` +
    `<sheet name="Summary" sheetId="2" r:id="rId2"/>` +
    `</sheets>` +
    `</workbook>`

  const workbookRels =
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
    `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">` +
    `<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/>` +
    `<Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet2.xml"/>` +
    `<Relationship Id="rId3" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>` +
    `</Relationships>`

  const stylesXml =
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
    `<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">` +
    `<fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><name val="Calibri"/></font></fonts>` +
    `<fills count="3"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill><fill><patternFill patternType="solid"><fgColor rgb="FFE2E8F0"/></patternFill></fill></fills>` +
    `<borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders>` +
    `<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>` +
    `<cellXfs count="2"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/><xf numFmtId="0" fontId="1" fillId="2" borderId="0" xfId="0" applyFont="1" applyFill="1"/></cellXfs>` +
    `</styleSheet>`

  return zipSync({
    '[Content_Types].xml': strToU8(contentTypes),
    '_rels/.rels': strToU8(rootRels),
    'xl/workbook.xml': strToU8(workbookXml),
    'xl/_rels/workbook.xml.rels': strToU8(workbookRels),
    'xl/styles.xml': strToU8(stylesXml),
    'xl/worksheets/sheet1.xml': strToU8(sheet1Xml),
    'xl/worksheets/sheet2.xml': strToU8(sheet2Xml),
  })
}

function pdfAscii(text: string): string {
  // Replace common currency glyphs with ISO / ASCII-safe strings for PDF WinAnsi standard Helvetica
  const normalized = text
    .replace(/\u20B9/g, 'INR ')
    .replace(/\u20AC/g, 'EUR ')
    .replace(/\u00A3/g, 'GBP ')
    .replace(/[\u2013\u2014]/g, '-')
    .replace(/[^\x20-\x7E]/g, ' ')
  return normalized.replace(/\\/g, '\\\\').replace(/\(/g, '\\(').replace(/\)/g, '\\)')
}

function truncateText(text: string, maxChars: number): string {
  if (text.length <= maxChars) return text
  return text.slice(0, Math.max(0, maxChars - 3)) + '...'
}

function formatPdfMoney(minor: number, currency: string): string {
  const exp = getCurrencyExponent(currency)
  const val = Math.abs(minor) / Math.pow(10, exp)
  const sign = minor < 0 ? '-' : ''
  const numStr = val.toLocaleString('en-US', {
    minimumFractionDigits: exp,
    maximumFractionDigits: exp,
  })
  return `${sign}${currency} ${numStr}`
}

export function generatePdfBytes(
  dataset: ExportDataset,
  meta: { title?: string; rangeLabel?: string },
): Uint8Array {
  const pageWidth = 595
  const pageHeight = 842
  const marginX = 36
  const rowsPerPageFirst = 34
  const rowsPerPageNext = 41

  const pagesContent: string[] = []
  const totalRows = dataset.rows.length
  const pageSlices: Array<{ start: number; end: number; isFirst: boolean }> = []

  if (totalRows === 0) {
    pageSlices.push({ start: 0, end: 0, isFirst: true })
  } else {
    let cursor = 0
    let isFirst = true
    while (cursor < totalRows) {
      const cap = isFirst ? rowsPerPageFirst : rowsPerPageNext
      const next = Math.min(totalRows, cursor + cap)
      pageSlices.push({ start: cursor, end: next, isFirst })
      cursor = next
      isFirst = false
    }
  }

  const totalPages = pageSlices.length
  const titleText = meta.title || 'Sanchay Financial Statement'
  const rangeText = meta.rangeLabel || 'All Recorded Dates'
  const generatedText = `Generated ${todayLocal()}`

  for (let pIdx = 0; pIdx < totalPages; pIdx++) {
    const slice = pageSlices[pIdx]!
    const ops: string[] = []
    let y = pageHeight - 44

    if (slice.isFirst) {
      // Title & period
      ops.push(`BT /F2 16 Tf ${marginX} ${y} Td (${pdfAscii(titleText)}) Tj ET`)
      y -= 16
      ops.push(`BT /F1 9 Tf 0.45 0.48 0.52 rg ${marginX} ${y} Td (${pdfAscii(`${rangeText}   |   ${generatedText}`)}) Tj ET`)
      ops.push('0 0 0 rg')
      y -= 20

      // Summary box
      ops.push('0.95 0.96 0.98 rg')
      ops.push(`${marginX} ${y - 34} ${pageWidth - marginX * 2} 38 re f`)
      ops.push('0.84 0.86 0.90 RG 0.6 w')
      ops.push(`${marginX} ${y - 34} ${pageWidth - marginX * 2} 38 re S`)
      ops.push('0 0 0 rg')

      const incomeTxt = formatPdfMoney(dataset.totalIncomeBaseMinor, dataset.baseCurrency)
      const expenseTxt = formatPdfMoney(dataset.totalExpenseBaseMinor, dataset.baseCurrency)
      const netTxt = formatPdfMoney(dataset.netBaseMinor, dataset.baseCurrency)

      ops.push(`BT /F1 8 Tf 0.4 0.45 0.5 rg ${marginX + 12} ${y - 11} Td (RECORDS) Tj ET`)
      ops.push(`BT /F2 10 Tf 0 0 0 rg ${marginX + 12} ${y - 25} Td (${pdfAscii(String(totalRows))}) Tj ET`)

      ops.push(`BT /F1 8 Tf 0.4 0.45 0.5 rg ${marginX + 110} ${y - 11} Td (TOTAL INCOME) Tj ET`)
      ops.push(`BT /F2 10 Tf 0.1 0.35 0.78 rg ${marginX + 110} ${y - 25} Td (${pdfAscii(incomeTxt)}) Tj ET`)

      ops.push(`BT /F1 8 Tf 0.4 0.45 0.5 rg ${marginX + 265} ${y - 11} Td (TOTAL EXPENSES) Tj ET`)
      ops.push(`BT /F2 10 Tf 0.78 0.14 0.24 rg ${marginX + 265} ${y - 25} Td (${pdfAscii(expenseTxt)}) Tj ET`)

      ops.push(`BT /F1 8 Tf 0.4 0.45 0.5 rg ${marginX + 415} ${y - 11} Td (NET BALANCE) Tj ET`)
      ops.push(`BT /F2 10 Tf 0 0 0 rg ${marginX + 415} ${y - 25} Td (${pdfAscii(netTxt)}) Tj ET`)

      y -= 54
    } else {
      ops.push(`BT /F2 11 Tf 0.3 0.35 0.4 rg ${marginX} ${y} Td (${pdfAscii(`${titleText} (continued)`)}) Tj ET`)
      ops.push('0 0 0 rg')
      y -= 20
    }

    // Table header bar
    ops.push('0.91 0.93 0.96 rg')
    ops.push(`${marginX} ${y - 14} ${pageWidth - marginX * 2} 18 re f`)
    ops.push('0 0 0 rg')
    ops.push(`BT /F2 8.5 Tf ${marginX + 6} ${y - 9} Td (DATE) Tj ET`)
    ops.push(`BT /F2 8.5 Tf ${marginX + 68} ${y - 9} Td (TYPE) Tj ET`)
    ops.push(`BT /F2 8.5 Tf ${marginX + 122} ${y - 9} Td (ACCOUNT) Tj ET`)
    ops.push(`BT /F2 8.5 Tf ${marginX + 228} ${y - 9} Td (CATEGORY) Tj ET`)
    ops.push(`BT /F2 8.5 Tf ${marginX + 332} ${y - 9} Td (PAYEE / NOTE) Tj ET`)
    ops.push(`BT /F2 8.5 Tf ${marginX + 448} ${y - 9} Td (AMOUNT) Tj ET`)
    y -= 24

    if (totalRows === 0) {
      ops.push(`BT /F1 10 Tf 0.45 0.48 0.52 rg ${marginX + 6} ${y} Td (No transactions matched the selected filter range.) Tj ET`)
    } else {
      for (let i = slice.start; i < slice.end; i++) {
        const r = dataset.rows[i]!
        if (i % 2 === 1) {
          ops.push('0.97 0.98 0.99 rg')
          ops.push(`${marginX} ${y - 5} ${pageWidth - marginX * 2} 15 re f`)
        }
        ops.push('0.1 0.12 0.15 rg')
        const accCol = r.toAccountName ? `${r.accountName} -> ${r.toAccountName}` : r.accountName
        const payeeNote = [r.payee, r.note].filter(Boolean).join(' - ')
        const amtColor =
          r.type === 'income' || (r.type === 'adjustment' && r.amountMinor > 0)
            ? '0.1 0.35 0.78 rg'
            : r.type === 'expense' || r.amountMinor < 0
              ? '0.78 0.14 0.24 rg'
              : '0.2 0.22 0.26 rg'

        ops.push(`BT /F1 8 Tf ${marginX + 6} ${y} Td (${pdfAscii(r.date)}) Tj ET`)
        ops.push(`BT /F1 8 Tf ${marginX + 68} ${y} Td (${pdfAscii(truncateText(r.type, 10))}) Tj ET`)
        ops.push(`BT /F1 8 Tf ${marginX + 122} ${y} Td (${pdfAscii(truncateText(accCol, 19))}) Tj ET`)
        ops.push(`BT /F1 8 Tf ${marginX + 228} ${y} Td (${pdfAscii(truncateText(r.categoryName || '-', 18))}) Tj ET`)
        ops.push(`BT /F1 8 Tf ${marginX + 332} ${y} Td (${pdfAscii(truncateText(payeeNote || '-', 21))}) Tj ET`)
        ops.push(`BT /F2 8 Tf ${amtColor} ${marginX + 448} ${y} Td (${pdfAscii(formatPdfMoney(r.amountMinor, r.currency))}) Tj ET`)
        ops.push('0 0 0 rg')
        y -= 16
      }
    }

    // Footer
    ops.push(`BT /F1 8 Tf 0.5 0.52 0.56 rg ${marginX} 24 Td (${pdfAscii(`Sanchay Offline Ledger · Page ${pIdx + 1} of ${totalPages}`)}) Tj ET`)
    pagesContent.push(ops.join('\n'))
  }

  // Assemble PDF 1.4 objects cleanly
  const objects: string[] = []
  const addObj = (body: string): number => {
    objects.push(body)
    return objects.length
  }

  const fontRegularId = addObj('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>')
  const fontBoldId = addObj('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>')
  const pagesObjId = addObj('') // Placeholder for /Pages object
  const pageIds: number[] = []

  for (const streamBody of pagesContent) {
    const streamLen = strToU8(streamBody).length
    const contentId = addObj(`<< /Length ${streamLen} >>\nstream\n${streamBody}\nendstream`)
    const pageId = addObj(
      `<< /Type /Page /Parent ${pagesObjId} 0 R /MediaBox [0 0 ${pageWidth} ${pageHeight}] /Resources << /Font << /F1 ${fontRegularId} 0 R /F2 ${fontBoldId} 0 R >> >> /Contents ${contentId} 0 R >>`,
    )
    pageIds.push(pageId)
  }

  objects[pagesObjId - 1] = `<< /Type /Pages /Kids [${pageIds.map((id) => `${id} 0 R`).join(' ')}] /Count ${pageIds.length} >>`
  const catalogId = addObj(`<< /Type /Catalog /Pages ${pagesObjId} 0 R >>`)

  const chunks: string[] = ['%PDF-1.4\n']
  const offsets: number[] = [0]
  let currentByteOffset = strToU8(chunks[0]!).length

  for (let i = 0; i < objects.length; i++) {
    offsets.push(currentByteOffset)
    const entry = `${i + 1} 0 obj\n${objects[i]}\nendobj\n`
    chunks.push(entry)
    currentByteOffset += strToU8(entry).length
  }

  const xrefOffset = currentByteOffset
  let xref = `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`
  for (let i = 1; i <= objects.length; i++) {
    xref += `${String(offsets[i]).padStart(10, '0')} 00000 n \n`
  }
  xref += `trailer\n<< /Size ${objects.length + 1} /Root ${catalogId} 0 R >>\nstartxref\n${xrefOffset}\n%%EOF\n`
  chunks.push(xref)

  return strToU8(chunks.join(''))
}

export function triggerDownload(
  bytes: Uint8Array | string,
  filename: string,
  mimeType: string,
): Promise<void> {
  return saveExportedFile(bytes, filename, mimeType)
}

export { formatMoney }
