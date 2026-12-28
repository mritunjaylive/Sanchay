import React from 'react'
import { describe, it, expect, beforeEach } from 'vitest'
import { render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { vi } from 'vitest'

vi.mock('../../../pwa/register', () => ({
  registerSW: vi.fn(),
  checkForUpdates: vi.fn(),
  subscribeUpdateStatus: () => () => {},
}))

import type { Account, Person, PersonEntry, Transaction } from '@sanchay/shared'
import { calculatePeopleLedger } from '../../../domain/people'
import { useSettingsStore } from '../../settings/stores/settingsStore'
import { IouHistoryLegend, IouHistoryRow } from '../components/IouHistoryRow'

const USER = '11111111-1111-4111-8111-111111111111'
const PERSON_ID = '22222222-2222-4222-8222-222222222222'
const ACC_ID = '33333333-3333-4333-8333-333333333333'
const NOW = '2026-12-28T00:00:00.000Z'

const person: Person = {
  id: PERSON_ID,
  userId: USER,
  name: 'Premranjan',
  phone: null,
  note: null,
  createdAt: NOW,
  updatedAt: NOW,
  deletedAt: null,
  serverSeq: 1,
  version: 1,
}

const account: Account = {
  id: ACC_ID,
  userId: USER,
  name: 'KMB',
  kind: 'bank',
  currency: 'INR',
  openingBalanceMinor: 0,
  openingDate: '2026-01-01',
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
  createdAt: NOW,
  updatedAt: NOW,
  deletedAt: null,
  serverSeq: 1,
  version: 1,
}

function makeTx(id: string, overrides: Partial<Transaction>): Transaction {
  return {
    id,
    userId: USER,
    type: 'expense',
    accountId: ACC_ID,
    amountMinor: 20000,
    occurredOn: '2026-10-25',
    occurredTime: null,
    categoryId: null,
    toAccountId: null,
    toAmountMinor: null,
    payee: null,
    note: null,
    paymentMethod: null,
    fxRate: null,
    baseAmountMinor: 20000,
    recurringRuleId: null,
    recurringOccurrenceDate: null,
    personId: PERSON_ID,
    iouDirection: 'lent',
    source: 'manual',
    adjustmentSign: null,
    createdAt: NOW,
    updatedAt: NOW,
    deletedAt: null,
    serverSeq: 1,
    version: 1,
    ...overrides,
  }
}

function makeEntry(id: string, direction: 'gave' | 'got', amountMinor: number, occurredOn: string): PersonEntry {
  return {
    id,
    userId: USER,
    personId: PERSON_ID,
    direction,
    amountMinor,
    occurredOn,
    occurredTime: null,
    note: direction === 'gave' ? 'Cash gave' : 'Cash got',
    source: 'manual',
    importKey: null,
    importBatchId: null,
    createdAt: NOW,
    updatedAt: NOW,
    deletedAt: null,
    serverSeq: 1,
    version: 1,
  }
}

describe('IOU single sign and colour convention', () => {
  beforeEach(() => {
    useSettingsStore.setState({ baseCurrency: 'INR', locale: 'en-IN', hideBalances: false })
  })

  it('renders lent, borrowed, settled income/expense, and entries strictly by deltaMinor', () => {
    const txs: Transaction[] = [
      makeTx('tx-lent', { type: 'expense', iouDirection: 'lent', amountMinor: 20000, baseAmountMinor: 20000, occurredOn: '2026-10-01' }),
      makeTx('tx-borrowed', { type: 'income', iouDirection: 'borrowed', amountMinor: 15000, baseAmountMinor: 15000, occurredOn: '2026-10-02' }),
      makeTx('tx-settle-in', { type: 'income', iouDirection: 'settled', amountMinor: 10000, baseAmountMinor: 10000, occurredOn: '2026-10-03' }),
      makeTx('tx-settle-out', { type: 'expense', iouDirection: 'settled', amountMinor: 5000, baseAmountMinor: 5000, occurredOn: '2026-10-04' }),
    ]
    const entries: PersonEntry[] = [
      makeEntry('en-gave', 'gave', 30000, '2026-10-05'),
      makeEntry('en-got', 'got', 25000, '2026-10-06'),
    ]

    const ledger = calculatePeopleLedger([person], txs, entries)
    const item = ledger.items[0]
    expect(item).toBeDefined()
    const timeline = item!.timeline

    // Last running balance must equal netMinor
    expect(timeline[timeline.length - 1]!.runningBalanceMinor).toBe(item!.netMinor)
    // +200 -150 -100 +50 +300 -250 = +50
    expect(item!.netMinor).toBe(5000)

    render(
      <MemoryRouter>
        <IouHistoryLegend />
        {timeline.map((row) => (
          <IouHistoryRow
            key={row.id}
            row={row}
            account={row.kind === 'transaction' ? account : undefined}
            baseCurrency="INR"
            locale="en-IN"
            hideBalances={false}
          />
        ))}
      </MemoryRouter>,
    )

    expect(screen.getByTestId('iou-history-legend')).toBeInTheDocument()

    // Lent tx (cash out of KMB, but they owe MORE -> green +)
    const lent = screen.getByTestId('iou-row-tx-tx-lent')
    expect(lent).toHaveTextContent('+₹200.00')
    expect(lent).toHaveTextContent('Paid from KMB')
    expect(lent.querySelector('.text-income')).not.toBeNull()

    // Borrowed tx (cash into KMB, but they owe LESS -> red -)
    const borrowed = screen.getByTestId('iou-row-tx-tx-borrowed')
    expect(borrowed).toHaveTextContent('-₹150.00')
    expect(borrowed).toHaveTextContent('Received in KMB')
    expect(borrowed.querySelector('.text-expense')).not.toBeNull()

    // Settlement received (income -> red -)
    const settleIn = screen.getByTestId('iou-row-tx-tx-settle-in')
    expect(settleIn).toHaveTextContent('-₹100.00')
    expect(settleIn).toHaveTextContent('Received in KMB')
    expect(settleIn.querySelector('.text-expense')).not.toBeNull()

    // Settlement paid (expense -> green +)
    const settleOut = screen.getByTestId('iou-row-tx-tx-settle-out')
    expect(settleOut).toHaveTextContent('+₹50.00')
    expect(settleOut).toHaveTextContent('Paid from KMB')
    expect(settleOut.querySelector('.text-income')).not.toBeNull()

    // Entry gave -> green +
    const enGave = screen.getByTestId('iou-row-entry-en-gave')
    expect(enGave).toHaveTextContent('+₹300.00')
    expect(enGave).toHaveTextContent('No account')
    expect(enGave.querySelector('.text-income')).not.toBeNull()

    // Entry got -> red -
    const enGot = screen.getByTestId('iou-row-entry-en-got')
    expect(enGot).toHaveTextContent('-₹250.00')
    expect(enGot).toHaveTextContent('No account')
    expect(enGot.querySelector('.text-expense')).not.toBeNull()

    // Accessible labels describe balance direction
    expect(screen.getByLabelText('they owe you ₹200.00 more')).toBeInTheDocument()
    expect(screen.getByLabelText('they owe you ₹150.00 less')).toBeInTheDocument()
  })

  it('masks amounts cleanly when hideBalances is true', () => {
    const ledger = calculatePeopleLedger(
      [person],
      [makeTx('tx-mask', { amountMinor: 20000, baseAmountMinor: 20000 })],
      [],
    )
    const row = ledger.items[0]!.timeline[0]!
    render(
      <MemoryRouter>
        <IouHistoryRow
          row={row}
          account={account}
          baseCurrency="INR"
          locale="en-IN"
          hideBalances={true}
        />
      </MemoryRouter>,
    )
    expect(screen.queryByText(/₹200/)).not.toBeInTheDocument()
    expect(screen.getByLabelText('Hidden Balance')).toHaveTextContent('••••••')
  })
})
