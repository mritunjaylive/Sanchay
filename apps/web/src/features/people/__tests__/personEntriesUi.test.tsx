import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import 'fake-indexeddb/auto'
import '../../../i18n/i18n'

vi.mock('../../../pwa/register', () => ({
  registerSW: vi.fn(),
  checkForUpdate: vi.fn(),
}))

vi.mock('../../auth/stores/authStore', () => ({
  useAuthStore: (selector: (s: unknown) => unknown) =>
    selector({ session: { user: { id: '11111111-1111-4111-8111-111111111111' } } }),
}))

vi.mock('../../settings/stores/settingsStore', () => ({
  useSettingsStore: () => ({
    baseCurrency: 'INR',
    hideBalances: false,
    locale: 'en-IN',
  }),
}))

import { db } from '../../../db/db'
import { accountRepo } from '../../../db/repositories/accountRepo'
import { personRepo } from '../../../db/repositories/personRepo'
import { personEntryRepo } from '../../../db/repositories/personEntryRepo'
import { transactionRepo } from '../../../db/repositories/transactionRepo'
import { calculatePeopleLedger } from '../../../domain/people'
import { PersonEntryModal } from '../components/PersonEntryModal'
import { SettleUpModal } from '../components/SettleUpModal'
import PersonDetailScreen from '../screens/PersonDetailScreen'

const USER_ID = '11111111-1111-4111-8111-111111111111'

describe('People UI — PersonEntryModal, SettleUpModal, PersonDetailScreen', () => {
  beforeEach(async () => {
    await db.wipeAll()
  })

  afterEach(() => {
    cleanup()
  })

  it('validates zero, negative, and non-numeric amounts in PersonEntryModal and saves valid entries', async () => {
    const person = await personRepo.create({ userId: USER_ID, name: 'Rahul', phone: null, note: null })
    const onClose = vi.fn()

    render(
      <PersonEntryModal
        isOpen={true}
        onClose={onClose}
        person={person}
        userId={USER_ID}
        baseCurrency="INR"
      />,
    )

    const amountInput = screen.getByLabelText(/Amount \(INR\)/i)
    const saveBtn = screen.getByRole('button', { name: /save/i })

    for (const bad of ['0', '-100', 'abc']) {
      fireEvent.change(amountInput, { target: { value: bad } })
      fireEvent.click(saveBtn)
      expect(await screen.findByText(/Enter a positive amount/i)).toBeInTheDocument()
    }

    fireEvent.click(screen.getByRole('button', { name: /You got/i }))
    fireEvent.change(amountInput, { target: { value: '250.50' } })
    fireEvent.change(screen.getByLabelText(/Note/i), { target: { value: 'Cash return' } })
    fireEvent.click(saveBtn)

    await waitFor(() => expect(onClose).toHaveBeenCalledTimes(1))
    const saved = await personEntryRepo.getByPerson(person.id)
    expect(saved).toHaveLength(1)
    expect(saved[0]?.direction).toBe('got')
    expect(saved[0]?.amountMinor).toBe(25050)
    expect(saved[0]?.note).toBe('Cash return')
  })

  it('settles without an account by creating a PersonEntry in the opposite direction', async () => {
    const person = await personRepo.create({ userId: USER_ID, name: 'Asha', phone: null, note: null })
    const entry = await personEntryRepo.create({
      userId: USER_ID,
      personId: person.id,
      direction: 'gave',
      amountMinor: 50000,
      occurredOn: '2026-12-01',
      occurredTime: null,
      note: 'Initial due',
    })
    const ledger = calculatePeopleLedger([person], [], [entry]).items[0]!
    const onClose = vi.fn()

    render(
      <SettleUpModal
        item={ledger}
        onClose={onClose}
        accounts={[]}
        userId={USER_ID}
        baseCurrency="INR"
        locale="en-IN"
      />,
    )

    fireEvent.click(screen.getByRole('button', { name: /Record Settlement/i }))
    await waitFor(() => expect(onClose).toHaveBeenCalledTimes(1))

    const txs = await db.transactions.toArray()
    expect(txs).toHaveLength(0)

    const allEntries = await personEntryRepo.getByPerson(person.id)
    expect(allEntries).toHaveLength(2)
    const updatedNet = calculatePeopleLedger([person], [], allEntries).items[0]!.netMinor
    expect(updatedNet).toBe(0)
  })

  it('guards overpayment (lent 500, settle 700): both record_earlier_due and leave_flip work accurately', async () => {
    const acc = await accountRepo.create({
      userId: USER_ID,
      name: 'Bank',
      kind: 'bank',
      currency: 'INR',
      openingBalanceMinor: 100000,
      openingDate: '2026-01-01',
      creditLimitMinor: null,
      statementDay: null,
      dueDay: null,
      note: null,
      excludeFromNetWorth: false,
      icon: null,
      color: null,
      sortOrder: 0,
      archivedAt: null,
    })
    const person = await personRepo.create({ userId: USER_ID, name: 'Vikram', phone: null, note: null })
    const lentTx = await transactionRepo.create({
      userId: USER_ID,
      type: 'expense',
      accountId: acc.id,
      toAccountId: null,
      amountMinor: 50000,
      toAmountMinor: null,
      baseAmountMinor: 50000,
      fxRate: '1',
      occurredOn: '2026-12-01',
      occurredTime: null,
      categoryId: null,
      payee: 'Vikram',
      note: 'Lunch',
      paymentMethod: null,
      adjustmentSign: null,
      recurringRuleId: null,
      recurringOccurrenceDate: null,
      personId: person.id,
      iouDirection: 'lent',
      source: 'manual',
    })
    const ledger = calculatePeopleLedger([person], [lentTx], []).items[0]!
    const onClose = vi.fn()

    render(
      <SettleUpModal
        item={ledger}
        onClose={onClose}
        accounts={[acc]}
        userId={USER_ID}
        baseCurrency="INR"
        locale="en-IN"
      />,
    )

    fireEvent.change(screen.getByLabelText(/Amount/i), { target: { value: '700' } })
    expect(await screen.findByTestId('overpayment-guard')).toBeInTheDocument()

    // Must not submit silently without picking an option
    fireEvent.click(screen.getByRole('button', { name: /Record Settlement/i }))
    expect(await screen.findByRole('alert')).toBeInTheDocument()
    expect(onClose).not.toHaveBeenCalled()

    // Choose "Record the extra ₹200.00 as an earlier due"
    fireEvent.click(screen.getByRole('radio', { name: /earlier due/i }))
    fireEvent.click(screen.getByRole('button', { name: /Record Settlement/i }))
    await waitFor(() => expect(onClose).toHaveBeenCalledTimes(1))

    const allTxs = await db.transactions.toArray()
    const allEntries = await personEntryRepo.getByPerson(person.id)
    expect(calculatePeopleLedger([person], allTxs, allEntries).items[0]!.netMinor).toBe(0)

    // Now verify "leave_flip" on a fresh person
    const person2 = await personRepo.create({ userId: USER_ID, name: 'Neha', phone: null, note: null })
    const lentTx2 = await transactionRepo.create({
      ...lentTx,
      personId: person2.id,
      payee: 'Neha',
    })
    const ledger2 = calculatePeopleLedger([person2], [lentTx2], []).items[0]!
    const onClose2 = vi.fn()

    cleanup()
    render(
      <SettleUpModal
        item={ledger2}
        onClose={onClose2}
        accounts={[acc]}
        userId={USER_ID}
        baseCurrency="INR"
        locale="en-IN"
      />,
    )

    fireEvent.change(screen.getByLabelText(/Amount/i), { target: { value: '700' } })
    fireEvent.click(await screen.findByRole('radio', { name: /Leave it/i }))
    fireEvent.click(screen.getByRole('button', { name: /Record Settlement/i }))
    await waitFor(() => expect(onClose2).toHaveBeenCalledTimes(1))

    const txs2 = (await db.transactions.toArray()).filter((t) => t.personId === person2.id)
    expect(calculatePeopleLedger([person2], txs2, []).items[0]!.netMinor).toBe(-20000)
  })

  it('renders PersonDetailScreen running balances unchanged when search filters rows', async () => {
    const person = await personRepo.create({ userId: USER_ID, name: 'Karan', phone: '+91 9800000000', note: null })
    const e1 = await personEntryRepo.create({
      userId: USER_ID,
      personId: person.id,
      direction: 'gave',
      amountMinor: 50000,
      occurredOn: '2026-12-01',
      occurredTime: null,
      note: 'Train ticket',
    })
    const e2 = await personEntryRepo.create({
      userId: USER_ID,
      personId: person.id,
      direction: 'got',
      amountMinor: 20000,
      occurredOn: '2026-12-05',
      occurredTime: null,
      note: 'Partial cash',
    })

    render(
      <MemoryRouter initialEntries={[`/people/${person.id}`]}>
        <Routes>
          <Route path="/people/:personId" element={<PersonDetailScreen />} />
        </Routes>
      </MemoryRouter>,
    )

    expect(await screen.findByText('Karan')).toBeInTheDocument()
    expect(screen.getByTestId(`running-balance-${e1.id}`)).toHaveTextContent('₹500.00')
    expect(screen.getByTestId(`running-balance-${e2.id}`)).toHaveTextContent('₹300.00')

    // Filtering hides row e1 but keeps row e2's TRUE running balance (₹300.00, not -₹200.00)
    fireEvent.change(screen.getByLabelText(/Search notes/i), { target: { value: 'Partial' } })
    expect(screen.queryByTestId(`timeline-row-${e1.id}`)).not.toBeInTheDocument()
    expect(screen.getByTestId(`running-balance-${e2.id}`)).toHaveTextContent('₹300.00')
  })
})
