import { describe, it, expect, vi } from 'vitest'
import type { Transaction } from '@sanchay/shared'
import {
  PdfStatementError,
  extractPdfLines,
  extractPdfTableRows,
  flagDuplicateStatementLines,
  parseStatementRowsWithMapping,
  parseStatementTextLines,
  type PdfJsLoader,
} from '../services/pdfStatementParser'

describe('pdfStatementParser — extractPdfLines', () => {
  it('groups text items by y baseline, sorts left-to-right, preserves columns, and cleans up', async () => {
    const cleanup = vi.fn()
    const destroy = vi.fn()
    const loader: PdfJsLoader = async () => ({
      GlobalWorkerOptions: { workerSrc: '' },
      workerSrc: '/assets/pdf.worker.min.mjs',
      getDocument: () => ({
        promise: Promise.resolve({
          numPages: 2,
          cleanup,
          loadingTask: { destroy },
          getPage: async (pageNum: number) => ({
            getTextContent: async () => ({
              items:
                pageNum === 1
                  ? [
                      // Deliberately out of order (rightmost item first)
                      { str: '450.00', width: 30, transform: [1, 0, 0, 1, 220, 700] },
                      { str: '05/12/2026', width: 50, transform: [1, 0, 0, 1, 40, 700] },
                      { str: 'SWIGGY', width: 40, transform: [1, 0, 0, 1, 110, 700] },
                    ]
                  : [{ str: '06/12/2026', width: 50, transform: [1, 0, 0, 1, 40, 700] },
                     { str: 'SALARY', width: 40, transform: [1, 0, 0, 1, 110, 700] },
                     { str: '50,000.00', width: 45, transform: [1, 0, 0, 1, 220, 700] }],
            }),
          }),
        }),
      }),
    })

    const lines = await extractPdfLines(new ArrayBuffer(8), undefined, loader)
    expect(lines).toEqual([
      '05/12/2026  SWIGGY  450.00',
      '06/12/2026  SALARY  50,000.00',
    ])
    expect(cleanup).toHaveBeenCalledTimes(1)
    expect(destroy).toHaveBeenCalledTimes(1)
  })

  it('assigns blank cells, right-aligned amounts, and wrapped descriptions by header x-position across pages', async () => {
    const loader: PdfJsLoader = async () => ({
      GlobalWorkerOptions: { workerSrc: '' },
      workerSrc: '/assets/pdf.worker.min.mjs',
      getDocument: () => ({
        promise: Promise.resolve({
          numPages: 2,
          getPage: async (pageNum: number) => ({
            getTextContent: async () => ({
              items:
                pageNum === 1
                  ? [
                      // Header: Date (40..70), Particulars (110..170), Debit (260..290), Credit (330..365), Balance (410..455)
                      { str: 'Date', width: 30, transform: [1, 0, 0, 1, 40, 750] },
                      { str: 'Particulars', width: 60, transform: [1, 0, 0, 1, 110, 750] },
                      { str: 'Debit', width: 30, transform: [1, 0, 0, 1, 260, 750] },
                      { str: 'Credit', width: 35, transform: [1, 0, 0, 1, 330, 750] },
                      { str: 'Balance', width: 45, transform: [1, 0, 0, 1, 410, 750] },

                      // Row 1: Debit-only, right-aligned amount ending at 290, Balance ending at 455
                      { str: '05/12/2026', width: 52, transform: [1, 0, 0, 1, 40, 725] },
                      { str: 'UPI/SWIGGY', width: 60, transform: [1, 0, 0, 1, 110, 725] },
                      { str: '450.00', width: 34, transform: [1, 0, 0, 1, 256, 725] },
                      { str: '12,340.50', width: 52, transform: [1, 0, 0, 1, 403, 725] },

                      // Row 2: Credit-only with BLANK Debit cell, wide RIGHT-ALIGNED credit (303..365) starting left of Credit header x=330!
                      { str: '06/12/2026', width: 52, transform: [1, 0, 0, 1, 40, 700] },
                      { str: 'NEFT SALARY FROM', width: 95, transform: [1, 0, 0, 1, 110, 700] },
                      { str: '1,25,000.00', width: 62, transform: [1, 0, 0, 1, 303, 700] },
                      { str: '1,37,340.50', width: 62, transform: [1, 0, 0, 1, 393, 700] },

                      // Wrapped description continuation lines right below Row 2 (text + numeric ref far left)
                      { str: 'ACME CORP PVT LTD', width: 100, transform: [1, 0, 0, 1, 110, 686] },
                      { str: '987654321', width: 52, transform: [1, 0, 0, 1, 110, 672] },

                      // Footer line should NOT be appended to Row 2
                      { str: 'Page 1 of 2', width: 50, transform: [1, 0, 0, 1, 110, 640] },
                    ]
                  : [
                      // Page 2 repeats header with slightly shifted margins (+10px)
                      { str: 'Date', width: 30, transform: [1, 0, 0, 1, 50, 750] },
                      { str: 'Particulars', width: 60, transform: [1, 0, 0, 1, 120, 750] },
                      { str: 'Debit', width: 30, transform: [1, 0, 0, 1, 270, 750] },
                      { str: 'Credit', width: 35, transform: [1, 0, 0, 1, 340, 750] },
                      { str: 'Balance', width: 45, transform: [1, 0, 0, 1, 420, 750] },

                      // Row 3: Credit-only row with blank Debit cell (neutral description — must NOT rely on keyword heuristics!)
                      { str: '07/12/2026', width: 52, transform: [1, 0, 0, 1, 50, 725] },
                      { str: 'VENDOR SETTLEMENT', width: 105, transform: [1, 0, 0, 1, 120, 725] },
                      { str: '2,500.00', width: 46, transform: [1, 0, 0, 1, 329, 725] },
                      { str: '1,39,840.50', width: 62, transform: [1, 0, 0, 1, 403, 725] },
                    ],
            }),
          }),
        }),
      }),
    })

    const lines = await extractPdfLines(new ArrayBuffer(8), undefined, loader)
    const table = extractPdfTableRows(lines)
    expect(table).not.toBeNull()
    expect(table!.hasHeaderRow).toBe(true)

    const mapped = parseStatementRowsWithMapping(table!.rows, table!.detectedMapping)
    expect(mapped).toHaveLength(3)
    expect(mapped[0]).toMatchObject({
      date: '2026-12-05',
      description: 'UPI/SWIGGY',
      amountMinor: 45000,
      direction: 'debit',
      balanceMinor: 1234050,
    })
    expect(mapped[1]).toMatchObject({
      date: '2026-12-06',
      description: 'NEFT SALARY FROM ACME CORP PVT LTD 987654321',
      amountMinor: 12500000,
      direction: 'credit',
      balanceMinor: 13734050,
    })
    // Neutral description proves Credit classification came from header x-position, NOT regex keywords!
    expect(mapped[2]).toMatchObject({
      date: '2026-12-07',
      description: 'VENDOR SETTLEMENT',
      amountMinor: 250000,
      direction: 'credit',
      balanceMinor: 13984050,
    })
  })

  it('throws password_required and invalid_password cleanly for PasswordException', async () => {
    const reqLoader: PdfJsLoader = async () => ({
      getDocument: () => ({
        promise: Promise.reject(Object.assign(new Error('need pw'), { name: 'PasswordException', code: 1 })),
      }),
    })
    await expect(extractPdfLines(new ArrayBuffer(4), undefined, reqLoader)).rejects.toMatchObject({
      name: 'PdfStatementError',
      code: 'password_required',
    })

    const badLoader: PdfJsLoader = async () => ({
      getDocument: () => ({
        promise: Promise.reject(Object.assign(new Error('bad pw'), { name: 'PasswordException', code: 2 })),
      }),
    })
    await expect(extractPdfLines(new ArrayBuffer(4), 'wrong', badLoader)).rejects.toMatchObject({
      code: 'invalid_password',
    })
  })

  it('throws scanned_or_unreadable when extracted text has fewer than 20 chars', async () => {
    const scannedLoader: PdfJsLoader = async () => ({
      getDocument: () => ({
        promise: Promise.resolve({
          numPages: 1,
          getPage: async () => ({ getTextContent: async () => ({ items: [{ str: 'scan' }] }) }),
        }),
      }),
    })
    await expect(extractPdfLines(new ArrayBuffer(4), undefined, scannedLoader)).rejects.toBeInstanceOf(
      PdfStatementError,
    )
    await expect(extractPdfLines(new ArrayBuffer(4), undefined, scannedLoader)).rejects.toMatchObject({
      code: 'scanned_or_unreadable',
    })
  })

  it('throws corrupt_pdf on unexpected PDF read failures', async () => {
    const corruptLoader: PdfJsLoader = async () => ({
      getDocument: () => ({
        promise: Promise.reject(new Error('Invalid PDF structure')),
      }),
    })
    await expect(extractPdfLines(new ArrayBuffer(4), undefined, corruptLoader)).rejects.toMatchObject({
      code: 'corrupt_pdf',
    })
  })
})

describe('pdfStatementParser — table mapping, regex fallback, and duplicate detection', () => {
  it('auto-detects separate Debit/Credit columns and respects custom mapping overrides', () => {
    const table = extractPdfTableRows([
      'Date  Particulars  Debit  Credit  Balance',
      '05/12/2026  UPI/SWIGGY  450.00    12,340.50',
      '06/12/2026  SALARY CREDIT    50,000.00  62,340.50',
    ])
    expect(table).not.toBeNull()
    expect(table!.hasHeaderRow).toBe(true)

    const mapped = parseStatementRowsWithMapping(table!.rows, table!.detectedMapping)
    expect(mapped).toHaveLength(2)
    expect(mapped[0]).toMatchObject({
      date: '2026-12-05',
      description: 'UPI/SWIGGY',
      amountMinor: 45000,
      direction: 'debit',
    })
    expect(mapped[1]).toMatchObject({
      date: '2026-12-06',
      description: 'SALARY CREDIT',
      amountMinor: 5000000,
      direction: 'credit',
    })

    // Custom override swapping description column to blank falls back gracefully
    const overridden = parseStatementRowsWithMapping(table!.rows, {
      ...table!.detectedMapping,
      descriptionCol: '',
    })
    expect(overridden[0]?.description).toBe('Statement entry')
  })

  it('parses single-space statement text lines across date formats and markers', () => {
    const lines = parseStatementTextLines([
      '05/12/2026 UPI/SWIGGY 450.00 Dr 12,340.50',
      '2026-12-06 SALARY CREDIT 50,000.00 Cr 62,340.50',
      '12-Dec-2026 NEFT RENT 15,000.00 47,340.50',
      'Page 1 of 2',
    ])
    expect(lines).toHaveLength(3)
    expect(lines[0]).toMatchObject({ date: '2026-12-05', amountMinor: 45000, direction: 'debit', balanceMinor: 1234050 })
    expect(lines[1]).toMatchObject({ date: '2026-12-06', amountMinor: 5000000, direction: 'credit' })
    expect(lines[2]).toMatchObject({ date: '2026-12-12', amountMinor: 1500000, direction: 'debit' })
  })

  it('flags possible duplicates within the date window', () => {
    const parsed = parseStatementTextLines(['05/12/2026 SWIGGY 450.00 Dr 12,000.00'])
    const existing = [
      {
        id: 'tx-1',
        userId: 'u-1',
        type: 'expense',
        accountId: 'a-1',
        amountMinor: 45000,
        baseAmountMinor: 45000,
        occurredOn: '2026-12-06',
        deletedAt: null,
      },
    ] as Transaction[]
    const flagged = flagDuplicateStatementLines(parsed, existing, 3)
    expect(flagged[0]?.possibleDuplicate).toBe(true)
  })
})
