import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, fireEvent, waitFor, cleanup } from '@testing-library/react'
import React from 'react'
import type { Account } from '@sanchay/shared'

const mockCreate = vi.fn<(...args: unknown[]) => Promise<unknown>>(async () => ({}))
const mockExtractPdfLines = vi.fn<(...args: unknown[]) => Promise<string[]>>()

vi.mock('../../../pwa/register', () => ({
  registerSW: () => {},
  applyUpdate: async () => {},
  registerPeriodicSync: async () => {},
  initPWA: () => {},
  applyServiceWorkerUpdate: async () => {},
}))

vi.mock('../../../db/repositories/transactionRepo', () => ({
  transactionRepo: {
    create: (...args: unknown[]) => mockCreate(...args),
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

describe('PdfStatementTab — editable mapping, row editing, and zero uploads', () => {
  beforeEach(() => {
    mockCreate.mockClear()
    mockExtractPdfLines.mockReset()
  })

  afterEach(() => {
    cleanup()
    vi.restoreAllMocks()
  })

  it('supports editing column mapping and row fields before importing with zero fetch calls', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch')
    mockExtractPdfLines.mockResolvedValueOnce([
      'Date  Merchant  Amount  Direction',
      '05/12/2026  SWIGGY  450.00  Dr',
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
      expect(mockCreate).toHaveBeenCalledTimes(1)
    })

    expect(mockCreate).toHaveBeenCalledWith(
      expect.objectContaining({
        userId: 'u-1',
        accountId: 'acc-1',
        type: 'income',
        amountMinor: 45000,
        occurredOn: '2026-12-05',
        payee: 'Dinner Refund',
        source: 'import',
      }),
    )
    expect(fetchSpy).not.toHaveBeenCalled()
  })
})
