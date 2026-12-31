import React from 'react'
import { describe, it, expect, beforeEach, vi } from 'vitest'
import { render, screen, waitFor, fireEvent } from '@testing-library/react'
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
import { CategoryIcon, deriveCategoryColor } from '../../../ui/CategoryIcon'
import type { Category, Transaction } from '@sanchay/shared'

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

  it('preserves stored category colors, derives stable fallback hues for uncolored categories, and styles transfer icons neutrally', () => {
    const derived = deriveCategoryColor('Coffee & Snacks')
    expect(derived).toBe(deriveCategoryColor('Coffee & Snacks'))
    expect(derived).toMatch(/^#[0-9A-Fa-f]{6}$/)

    const uncoloredCategory: Category = {
      id: 'cat-uncolored',
      userId: 'user-1',
      name: 'Coffee & Snacks',
      kind: 'expense',
      parentId: null,
      icon: null,
      color: null,
      sortOrder: 0,
      archivedAt: null,
      systemKey: null,
      createdAt: '2026-12-01T00:00:00.000Z',
      updatedAt: '2026-12-01T00:00:00.000Z',
      deletedAt: null,
      serverSeq: null,
      version: 1,
    }
    const storedIncomeCategory: Category = {
      ...uncoloredCategory,
      id: 'cat-salary',
      name: 'Salary',
      kind: 'income',
      color: '#2563EB',
    }
    const transferTx: Transaction = {
      ...makeTx('tx-transfer'),
      type: 'transfer',
      toAccountId: 'acc-2',
    }

    const { container } = render(
      <MemoryRouter>
        <CategoryIcon name="Coffee & Snacks" colorSeed={uncoloredCategory.id} />
        <CategoryIcon
          name="Salary"
          kind="income"
          color={storedIncomeCategory.color}
          colorSeed={storedIncomeCategory.id}
        />
        <CategoryIcon kind="transfer" />
        <TransactionRow transaction={makeTx('tx-exp')} category={uncoloredCategory} />
        <TransactionRow transaction={transferTx} />
      </MemoryRouter>,
    )

    const tintedIcons = container.querySelectorAll('[data-category-tint]')
    expect(tintedIcons[0]?.getAttribute('data-category-tint')).toBe(
      deriveCategoryColor('cat-uncolored'),
    )
    expect(tintedIcons[1]?.getAttribute('data-category-tint')).toBe('#2563EB')

    const transferBox = screen.getByTestId('transaction-transfer-icon')
    expect(transferBox.className).toContain('w-9 h-9')
    expect(transferBox.className).toContain('bg-slate-500/12')
    expect(transferBox.className).not.toContain('amber')
  })

  it('supports solid category icon tiles, desktop aligned columns, and conditional row actions', () => {
    const category: Category = {
      id: 'cat-food',
      userId: 'user-1',
      name: 'Food',
      kind: 'expense',
      parentId: null,
      icon: 'Utensils',
      color: '#C2571A',
      sortOrder: 0,
      archivedAt: null,
      systemKey: null,
      createdAt: '2026-12-01T00:00:00.000Z',
      updatedAt: '2026-12-01T00:00:00.000Z',
      deletedAt: null,
      serverSeq: null,
      version: 1,
    }
    const onDelete = vi.fn()
    const onDuplicate = vi.fn()

    const { rerender, container } = render(
      <MemoryRouter>
        <TransactionRow
          transaction={makeTx('tx-home')}
          category={category}
          showActions={false}
          solidCategoryIcon={true}
          desktopColumns={true}
        />
      </MemoryRouter>,
    )

    // Solid category icon uses exact category fill and white ink
    const iconBox = container.querySelector('[data-category-tint="#C2571A"]') as HTMLElement
    expect(iconBox.style.backgroundColor).toBe('rgb(194, 87, 26)')
    expect(iconBox.style.color).toBe('rgb(255, 255, 255)')
    // Home mode has no Edit/Delete or ⋮ buttons
    expect(screen.queryByTestId('tx-row-edit-btn')).not.toBeInTheDocument()
    expect(screen.queryByTestId('tx-row-delete-btn')).not.toBeInTheDocument()
    expect(screen.queryByTestId('tx-row-more-btn')).not.toBeInTheDocument()

    // Daily mode exposes Edit/Delete on desktop and ⋮ action sheet on phone
    rerender(
      <MemoryRouter>
        <TransactionRow
          transaction={makeTx('tx-daily')}
          category={category}
          showActions={true}
          solidCategoryIcon={true}
          desktopColumns={true}
          onDelete={onDelete}
          onDuplicate={onDuplicate}
        />
      </MemoryRouter>,
    )

    expect(screen.getByTestId('tx-row-edit-btn')).toBeInTheDocument()
    expect(screen.getByTestId('tx-row-delete-btn')).toBeInTheDocument()
    expect(screen.getByTestId('tx-row-more-btn')).toBeInTheDocument()

    // Desktop delete calls onDelete directly (no duplicate confirm modal inside TransactionRow)
    fireEvent.click(screen.getByTestId('tx-row-delete-btn'))
    expect(onDelete).toHaveBeenCalledTimes(1)

    // Phone ⋮ opens bottom action sheet with Edit, Duplicate, Delete
    fireEvent.click(screen.getByTestId('tx-row-more-btn'))
    expect(screen.getByText(/edit transaction/i)).toBeInTheDocument()
    expect(screen.getByText(/^duplicate$/i)).toBeInTheDocument()
    fireEvent.click(screen.getByText(/delete transaction/i))
    expect(onDelete).toHaveBeenCalledTimes(2)
  })
})
