import React from 'react'
import { describe, it, expect, beforeEach, vi } from 'vitest'
import { render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'

vi.mock('../../../pwa/register', () => ({
  registerSW: () => {},
  applyUpdate: async () => {},
  registerPeriodicSync: async () => {},
  initPWA: () => {},
  applyServiceWorkerUpdate: async () => {},
}))

import 'fake-indexeddb/auto'
import '../../../i18n/i18n'
import { db } from '../../../db/db'
import { TransactionRow } from '../components/TransactionRow'
import { useReceiptTransactionIds } from '../hooks/useReceiptTransactionIds'
import type { Transaction } from '@sanchay/shared'

function makeTx(id: string): Transaction {
  const now = '2026-12-01T10:00:00.000Z'
  return {
    id,
    userId: 'user-1',
    type: 'expense',
    accountId: 'acc-1',
    toAccountId: null,
    amountMinor: 5000,
    toAmountMinor: null,
    baseAmountMinor: 5000,
    fxRate: '1',
    occurredOn: '2026-12-01',
    occurredTime: null,
    categoryId: null,
    payee: `Merchant ${id}`,
    note: null,
    paymentMethod: null,
    source: 'manual',
    recurringRuleId: null,
    recurringOccurrenceDate: null,
    personId: null,
    iouDirection: null,
    adjustmentSign: null,
    createdAt: now,
    updatedAt: now,
    deletedAt: null,
    serverSeq: null,
    version: 1,
  }
}

function ListWithReceipts({ txs }: { txs: Transaction[] }) {
  const receiptIds = useReceiptTransactionIds(txs.map((t) => t.id))
  return (
    <div>
      {txs.map((tx) => (
        <TransactionRow key={tx.id} transaction={tx} hasReceipt={receiptIds.has(tx.id)} />
      ))}
    </div>
  )
}

describe('TransactionRow receipt prop & hoisted useReceiptTransactionIds', () => {
  beforeEach(async () => {
    await db.attachments.clear()
    await db.pendingUploads.clear()
  })

  it('renders receipt icon strictly from hasReceipt prop and performs zero Dexie queries inside TransactionRow', () => {
    const attWhereSpy = vi.spyOn(db.attachments, 'where')
    const attFilterSpy = vi.spyOn(db.attachments, 'filter')
    const pendingWhereSpy = vi.spyOn(db.pendingUploads, 'where')

    const { rerender } = render(
      <MemoryRouter>
        <TransactionRow transaction={makeTx('tx-with')} hasReceipt={true} />
      </MemoryRouter>,
    )

    expect(screen.getByRole('button', { name: /view receipt photo/i })).toBeInTheDocument()

    rerender(
      <MemoryRouter>
        <TransactionRow transaction={makeTx('tx-without')} hasReceipt={false} />
      </MemoryRouter>,
    )

    expect(screen.queryByRole('button', { name: /view receipt photo/i })).not.toBeInTheDocument()
    expect(attWhereSpy).not.toHaveBeenCalled()
    expect(attFilterSpy).not.toHaveBeenCalled()
    expect(pendingWhereSpy).not.toHaveBeenCalled()

    attWhereSpy.mockRestore()
    attFilterSpy.mockRestore()
    pendingWhereSpy.mockRestore()
  })

  it('useReceiptTransactionIds computes valid receipt IDs in one hoisted query', async () => {
    const txs = [makeTx('tx-remote'), makeTx('tx-local-blob'), makeTx('tx-orphan'), makeTx('tx-deleted')]

    await db.attachments.bulkPut([
      {
        id: 'att-remote',
        userId: 'user-1',
        transactionId: 'tx-remote',
        storagePath: 'user-1/receipts/tx-remote/r.webp',
        mimeType: 'image/webp',
        sizeBytes: 100,
        width: 100,
        height: 100,
        uploadState: 'uploaded',
        createdAt: '2026-12-01T00:00:00Z',
        updatedAt: '2026-12-01T00:00:00Z',
        deletedAt: null,
        serverSeq: 1,
        version: 1,
      },
      {
        id: 'att-local',
        userId: 'user-1',
        transactionId: 'tx-local-blob',
        storagePath: 'local-only/receipts/tx-local-blob/r.webp',
        mimeType: 'image/webp',
        sizeBytes: 100,
        width: 100,
        height: 100,
        uploadState: 'pending',
        createdAt: '2026-12-01T00:00:00Z',
        updatedAt: '2026-12-01T00:00:00Z',
        deletedAt: null,
        serverSeq: null,
        version: 1,
      },
      {
        id: 'att-orphan',
        userId: 'user-1',
        transactionId: 'tx-orphan',
        storagePath: 'local-only/receipts/tx-orphan/r.webp',
        mimeType: 'image/webp',
        sizeBytes: 100,
        width: 100,
        height: 100,
        uploadState: 'pending',
        createdAt: '2026-12-01T00:00:00Z',
        updatedAt: '2026-12-01T00:00:00Z',
        deletedAt: null,
        serverSeq: null,
        version: 1,
      },
      {
        id: 'att-deleted',
        userId: 'user-1',
        transactionId: 'tx-deleted',
        storagePath: 'user-1/receipts/tx-deleted/r.webp',
        mimeType: 'image/webp',
        sizeBytes: 100,
        width: 100,
        height: 100,
        uploadState: 'uploaded',
        createdAt: '2026-12-01T00:00:00Z',
        updatedAt: '2026-12-01T00:00:00Z',
        deletedAt: '2026-12-02T00:00:00Z',
        serverSeq: 2,
        version: 2,
      },
    ])

    await db.pendingUploads.add({
      attachmentId: 'att-local',
      blob: new Blob(['img'], { type: 'image/webp' }),
      storagePath: 'local-only/receipts/tx-local-blob/r.webp',
      mimeType: 'image/webp',
      attempt: 0,
      createdAt: '2026-12-01T00:00:00Z',
    })

    const whereSpy = vi.spyOn(db.attachments, 'where')
    render(
      <MemoryRouter>
        <ListWithReceipts txs={txs} />
      </MemoryRouter>,
    )

    await waitFor(() => {
      expect(screen.getAllByRole('button', { name: /view receipt photo/i })).toHaveLength(2)
    })
    // Hoisted: only queried db.attachments ONCE regardless of having 4 TransactionRows
    expect(whereSpy).toHaveBeenCalledTimes(1)
    whereSpy.mockRestore()
  })
})
