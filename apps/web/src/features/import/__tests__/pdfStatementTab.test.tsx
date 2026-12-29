import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, fireEvent, waitFor, cleanup } from '@testing-library/react'
import React from 'react'
import type { Account } from '@sanchay/shared'

const mockCreateBatch = vi.fn<(...args: unknown[]) => Promise<unknown>>(async () => [])
const mockExtractPdfLines = vi.fn<(...args: unknown[]) => Promise<string[]>>()
const mockFxConvert = vi.fn<(...args: unknown[]) => Promise<unknown>>()

vi.mock('../../../pwa/register', () => ({
  registerSW: () => {},
  applyUpdate: async () => {},
  registerPeriodicSync: async () => {},
  initPWA: () => {},
  applyServiceWorkerUpdate: async () => {},
}))

vi.mock('../../../db/repositories/transactionRepo', () => ({
  transactionRepo: {
    createBatch: (...args: unknown[]) => mockCreateBatch(...args),
  },
}))

vi.mock('../../fx/services/fxService', () => ({
  fxService: {
    convert: (...args: unknown[]) => mockFxConvert(...args),
  },
}))

vi.mock('../services/pdfStatementParser', async () => {
  const actual = await vi.importActual<typeof import('../services/pdfStatementParser')>(
    '../services/pdfStatementParser',
  )
  return {
    ...actual,
    extractPdfLines: (...args: unknown[]) => mockExtractPdfLines(...args),
  }
})

import '../../../i18n/i18n'
import PdfStatementTab from '../components/PdfStatementTab'

const ACCOUNT: Account = {
  id: 'acc-1',
  userId: 'u-1',
  name: 'Main Bank',
  kind: 'bank',
  currency: 'INR',
  openingBalanceMinor: 0,
  openingDate: '2026-12-01',
  icon: null,
  color: null,
  sortOrder: 0,
  archivedAt: null,
  excludeFromNetWorth: false,
  creditLimitMinor: null,
  statementDay: null,
  dueDay: null,
  lastReconciledAt: null,
  note: null,
  createdAt: '2026-12-01T00:00:00.000Z',
  updatedAt: '2026-12-01T00:00:00.000Z',
  deletedAt: null,
  serverSeq: null,
  version: 1,
}

describe('PdfStatementTab — editable mapping, row editing, FX, atomic save, and zero uploads', () => {
  beforeEach(() => {
    mockCreateBatch.mockClear()
    mockExtractPdfLines.mockReset()
    mockFxConvert.mockReset()
  })

  afterEach(() => {
    cleanup()
    vi.restoreAllMocks()
  })

  it('supports editing column mapping and row fields before importing in one batch with zero fetch calls', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch')
    mockExtractPdfLines.mockResolvedValueOnce([
      'Date\tMerchant\tAmount\tDirection',
      '05/12/2026\tSWIGGY\t450.00\tDr',
    ])

    const view = render(
      <PdfStatementTab
        accounts={[ACCOUNT]}
        existingTransactions={[]}
        userId="u-1"
        baseCurrency="INR"
      />,
    )

    const input = view.getByTestId('pdf-file-input') as HTMLInputElement
    const bytes = new Uint8Array([37, 80, 68, 70])
    const file = new File([bytes], 'statement.pdf', {
      type: 'application/pdf',
    })
    Object.defineProperty(file, 'arrayBuffer', {
      value: async () => bytes.buffer.slice(0),
    })
    fireEvent.change(input, { target: { files: [file] } })

    await waitFor(() => {
      expect(view.getByTestId('pdf-column-mapping')).toBeInTheDocument()
    })

    // Verify editable column mapping updates parsed rows live
    const descColSelect = view.getByLabelText('Description column') as HTMLSelectElement
    fireEvent.change(descColSelect, { target: { value: '' } })
    expect((view.getByLabelText('Description') as HTMLInputElement).value).toBe('Statement entry')
    fireEvent.change(descColSelect, { target: { value: '1' } })
    expect((view.getByLabelText('Description') as HTMLInputElement).value).toBe('SWIGGY')

    // Edit description and toggle debit -> credit before import
    const descInput = view.getByLabelText('Description') as HTMLInputElement
    fireEvent.change(descInput, { target: { value: 'Dinner Refund' } })
    fireEvent.click(view.getByRole('button', { name: /Dr \(Expense\)/i }))

    fireEvent.click(view.getByTestId('pdf-import-confirm-btn'))
    await waitFor(() => {
      expect(mockCreateBatch).toHaveBeenCalledTimes(1)
    })

    expect(mockCreateBatch).toHaveBeenCalledWith([
      expect.objectContaining({
        userId: 'u-1',
        accountId: 'acc-1',
        type: 'income',
        amountMinor: 45000,
        baseAmountMinor: 45000,
        fxRate: '1',
        occurredOn: '2026-12-05',
        payee: 'Dinner Refund',
        source: 'import',
      }),
    ])
    expect(mockFxConvert).not.toHaveBeenCalled()
    expect(fetchSpy).not.toHaveBeenCalled()
  })

  it('uses fxService for non-base currency accounts and blocks import when rate is unavailable', async () => {
    const usdAccount: Account = { ...ACCOUNT, id: 'acc-usd', name: 'USD Checking', currency: 'USD' }
    mockExtractPdfLines.mockResolvedValueOnce([
      'Date\tParticulars\tDebit\tCredit\tBalance',
      '06/12/2026\tCLIENT PAYMENT\t\t100.00\t500.00',
    ])

    const view = render(
      <PdfStatementTab
        accounts={[usdAccount]}
        existingTransactions={[]}
        userId="u-1"
        baseCurrency="INR"
      />,
    )

    const input = view.getByTestId('pdf-file-input') as HTMLInputElement
    const bytes = new Uint8Array([37, 80, 68, 70])
    const file = new File([bytes], 'usd.pdf', { type: 'application/pdf' })
    Object.defineProperty(file, 'arrayBuffer', {
      value: async () => bytes.buffer.slice(0),
    })
    fireEvent.change(input, { target: { files: [file] } })

    await waitFor(() => {
      expect(view.getByTestId('pdf-import-confirm-btn')).toBeInTheDocument()
    })

    // 1. Unavailable rate blocks import with zero writes and shows error
    mockFxConvert.mockResolvedValueOnce({ status: 'unavailable', rate: null, baseAmountMinor: null })
    fireEvent.click(view.getByTestId('pdf-import-confirm-btn'))
    await waitFor(() => {
      expect(view.getByTestId('pdf-error')).toHaveTextContent(/USD.*INR/i)
    })
    expect(mockCreateBatch).not.toHaveBeenCalled()

    // 2. Valid rate converts amount and saves credit as income in a single batch
    mockFxConvert.mockResolvedValueOnce({ status: 'ok', rate: '84.50', baseAmountMinor: 845000 })
    fireEvent.click(view.getByTestId('pdf-import-confirm-btn'))
    await waitFor(() => {
      expect(mockCreateBatch).toHaveBeenCalledTimes(1)
    })
    expect(mockCreateBatch).toHaveBeenCalledWith([
      expect.objectContaining({
        accountId: 'acc-usd',
        type: 'income',
        amountMinor: 10000,
        baseAmountMinor: 845000,
        fxRate: '84.50',
        occurredOn: '2026-12-06',
        payee: 'CLIENT PAYMENT',
        source: 'import',
      }),
    ])
  })
})
