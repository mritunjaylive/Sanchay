import { describe, it, expect } from 'vitest'
import { unzipSync, strFromU8 } from 'fflate'
import type { Account, Category, Transaction } from '@sanchay/shared'
import {
  buildExportDataset,
  generateCsvBytes,
  generateXlsxBytes,
  generatePdfBytes,
} from '../services/exportService'

const sampleAccounts: Account[] = [
  {
    id: 'acc-1',
    userId: 'u1',
    name: 'HDFC Bank',
    kind: 'bank',
    currency: 'INR',
    openingBalanceMinor: 100000,
    openingDate: '2026-01-01',
    creditLimitMinor: null,
    statementDay: null,
    dueDay: null,
    excludeFromNetWorth: false,
    icon: null,
    color: null,
    sortOrder: 0,
    archivedAt: null,
    note: null,
    createdAt: '2026-01-01T00:00:00Z',
    updatedAt: '2026-01-01T00:00:00Z',
    deletedAt: null,
    serverSeq: null,
    version: 1,
  },
]

const sampleCategories: Category[] = [
  {
    id: 'cat-1',
    userId: 'u1',
    name: 'Food & Dining',
    kind: 'expense',
    parentId: null,
    icon: 'Utensils',
    color: '#0F766E',
    sortOrder: 0,
    archivedAt: null,
    systemKey: null,
    createdAt: '2026-01-01T00:00:00Z',
    updatedAt: '2026-01-01T00:00:00Z',
    deletedAt: null,
    serverSeq: null,
    version: 1,
  },
]

const sampleTransactions: Transaction[] = [
  {
    id: 'tx-1',
    userId: 'u1',
    type: 'expense',
    accountId: 'acc-1',
    toAccountId: null,
    amountMinor: 45050,
    toAmountMinor: null,
    baseAmountMinor: 45050,
    fxRate: null,
    occurredOn: '2026-03-01',
    occurredTime: '12:30',
    categoryId: 'cat-1',
    payee: 'Swiggy, Corp',
    note: 'Lunch "box"',
    paymentMethod: null,
    adjustmentSign: null,
    recurringRuleId: null,
    recurringOccurrenceDate: null,
    source: 'manual',
    createdAt: '2026-03-01T12:30:00Z',
    updatedAt: '2026-03-01T12:30:00Z',
    deletedAt: null,
    serverSeq: null,
    version: 1,
  },
]

describe('exportService (CSV, TSV, XLSX, PDF)', () => {
  it('generates RFC 4180 CSV and TSV with BOM and proper quote escaping', () => {
    const dataset = buildExportDataset(sampleTransactions, sampleAccounts, sampleCategories, {
      baseCurrency: 'INR',
    })
    const rawBytes = generateCsvBytes(dataset, ',')
    expect(Array.from(rawBytes.slice(0, 3))).toEqual([0xef, 0xbb, 0xbf])
    const csv = new TextDecoder('utf-8', { ignoreBOM: true }).decode(rawBytes)
    expect(csv.startsWith('\uFEFFDate,Time,Type')).toBe(true)
    expect(csv).toContain('"Swiggy, Corp"')
    expect(csv).toContain('"Lunch ""box"""')
    expect(csv).toContain('-450.50')

    const tsv = new TextDecoder().decode(generateCsvBytes(dataset, '\t'))
    expect(tsv).toContain('Date\tTime\tType')
  })

  it('neutralizes spreadsheet formulas in untrusted exported text fields', () => {
    const dataset = buildExportDataset(sampleTransactions, sampleAccounts, sampleCategories, {
      baseCurrency: 'INR',
    })
    dataset.rows[0]!.payee = ' \t=HYPERLINK("https://example.invalid","open")'
    dataset.rows[0]!.note = '@SUM(1,2)'
    const csv = new TextDecoder().decode(generateCsvBytes(dataset))

    expect(csv).toContain(`"' \t=HYPERLINK(""https://example.invalid"",""open"")"`)
    expect(csv).toContain(`"'@SUM(1,2)"`)
    expect(csv).toContain(',-450.50,')
  })

  it('generates valid multi-sheet OOXML .xlsx zip archive', () => {
    const dataset = buildExportDataset(sampleTransactions, sampleAccounts, sampleCategories, {
      baseCurrency: 'INR',
    })
    const xlsxBytes = generateXlsxBytes(dataset)
    const files = unzipSync(xlsxBytes)

    expect(Object.keys(files)).toContain('[Content_Types].xml')
    expect(Object.keys(files)).toContain('xl/workbook.xml')
    expect(Object.keys(files)).toContain('xl/worksheets/sheet1.xml')
    expect(Object.keys(files)).toContain('xl/worksheets/sheet2.xml')

    const sheet1 = strFromU8(files['xl/worksheets/sheet1.xml']!)
    expect(sheet1).toContain('Food &amp; Dining')
    expect(sheet1).toContain('-450.50')

    const sheet2 = strFromU8(files['xl/worksheets/sheet2.xml']!)
    expect(sheet2).toContain('HDFC Bank')
  })

  it('generates valid PDF 1.4 statement with xref table and pagination', () => {
    const manyTxs: Transaction[] = Array.from({ length: 45 }, (_, i) => ({
      ...sampleTransactions[0]!,
      id: `tx-${i}`,
      payee: `Merchant ${i + 1}`,
    }))
    const dataset = buildExportDataset(manyTxs, sampleAccounts, sampleCategories, {
      baseCurrency: 'INR',
    })
    const pdfBytes = generatePdfBytes(dataset, {
      title: 'Sanchay Test Statement',
      rangeLabel: 'Mar 2026',
    })
    const pdfStr = strFromU8(pdfBytes)

    expect(pdfStr.startsWith('%PDF-1.4')).toBe(true)
    expect(pdfStr).toContain('/Count 2')
    expect(pdfStr).toContain('Page 1 of 2')
    expect(pdfStr).toContain('Page 2 of 2')
    expect(pdfStr).toContain('xref')
    expect(pdfStr.trim().endsWith('%%EOF')).toBe(true)
  })
})
