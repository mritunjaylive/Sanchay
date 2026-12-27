import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'

vi.mock('../../../pwa/register', () => ({
  registerPeriodicSync: async () => {},
  initPWA: () => {},
  applyServiceWorkerUpdate: async () => {},
}))
import { render, screen, fireEvent, waitFor, within } from '@testing-library/react'
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom'
import { db } from '../../../db/db'
import { accountRepo } from '../../../db/repositories/accountRepo'
import { transactionRepo } from '../../../db/repositories/transactionRepo'
import { useAuthStore } from '../../auth/stores/authStore'
import { useSettingsStore } from '../../settings/stores/settingsStore'
import AccountsScreen from '../screens/AccountsScreen'
import AccountDetailScreen from '../screens/AccountDetailScreen'
import { AccountFormModal } from '../components/AccountFormModal'
import TransactionEditorScreen from '../../transactions/screens/TransactionEditorScreen'
import {
  resetBackCloseForTests,
  shouldIgnoreExitGuardPopstate,
  useBackClose,
} from '../../../ui/useBackClose'
import { useState } from 'react'

function LocationProbe() {
  const loc = useLocation()
  return <div data-testid="location-probe">{loc.pathname + loc.search}</div>
}

describe('Accounts negative balance display, reconcile, and return navigation', () => {
  let backSpy: ReturnType<typeof vi.spyOn> | undefined

  beforeEach(async () => {
    resetBackCloseForTests()
    backSpy = vi.spyOn(window.history, 'back').mockImplementation(() => {})
    await db.accounts.clear()
    await db.transactions.clear()
    await db.categories.clear()
    await db.tags.clear()
    await db.transactionTags.clear()
    await db.outbox.clear()
    await db.fxRates.clear()

    useAuthStore.setState({
      session: { user: { id: 'user-1', email: 'test@example.com' } } as never,
      profile: {
        id: 'user-1',
        userId: 'user-1',
        displayName: 'Test User',
        baseCurrency: 'INR',
        locale: 'en-IN',
        monthStartDay: 1,
        onboardedAt: '2026-01-01T00:00:00.000Z',
        createdAt: '2026-01-01T00:00:00.000Z',
        updatedAt: '2026-01-01T00:00:00.000Z',
        deletedAt: null,
      } as never,
    })
    useSettingsStore.setState({
      baseCurrency: 'INR',
      locale: 'en-IN',
      hideBalances: false,
    })
  })

  afterEach(() => {
    backSpy?.mockRestore()
    resetBackCloseForTests()
  })

  it('shows minus sign and danger color for negative wallet balance in AccountsScreen', async () => {
    const cred = await accountRepo.create({
      userId: 'user-1',
      name: 'CRED',
      kind: 'wallet',
      currency: 'INR',
      openingBalanceMinor: 0,
      openingDate: '2025-01-01',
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

    await transactionRepo.create({
      userId: 'user-1',
      type: 'expense',
      accountId: cred.id,
      toAccountId: null,
      amountMinor: 200,
      toAmountMinor: null,
      baseAmountMinor: 200,
      fxRate: '1',
      occurredOn: '2026-12-01',
      occurredTime: '10:00',
      categoryId: null,
      payee: 'Recharge',
      note: null,
      paymentMethod: null,
      adjustmentSign: null,
      recurringRuleId: null,
      recurringOccurrenceDate: null,
      source: 'manual',
    })

    render(
      <MemoryRouter initialEntries={['/accounts']}>
        <AccountsScreen />
      </MemoryRouter>,
    )

    const credRow = await screen.findByText('CRED')
    expect(credRow).toBeInTheDocument()

    // Should explicitly render negative sign so -₹2.00 is never mistaken for +₹2.00
    const rowEl = credRow.closest('[role="button"]')
    expect(rowEl).not.toBeNull()
    const negAmt = await within(rowEl as HTMLElement).findByText('-₹2.00')
    expect(negAmt).toBeInTheDocument()
    expect(negAmt.className).toContain('text-expense')
    expect(negAmt.className).not.toContain('text-text')

    const nwCard = screen.getByTestId('accounts-net-worth-card')
    const nwAmt = within(nwCard).getByText('-₹2.00')
    expect(nwAmt.className).toContain('text-expense')
  })

  it('reconciles negative wallet balance to 0 cleanly and stays on AccountDetailScreen', async () => {
    const mobikwik = await accountRepo.create({
      userId: 'user-1',
      name: 'MobiKwik Wallet',
      kind: 'wallet',
      currency: 'INR',
      openingBalanceMinor: 0,
      openingDate: '2025-01-01',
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

    await transactionRepo.create({
      userId: 'user-1',
      type: 'expense',
      accountId: mobikwik.id,
      toAccountId: null,
      amountMinor: 175,
      toAmountMinor: null,
      baseAmountMinor: 175,
      fxRate: '1',
      occurredOn: '2026-12-01',
      occurredTime: null,
      categoryId: null,
      payee: 'Test',
      note: null,
      paymentMethod: null,
      adjustmentSign: null,
      recurringRuleId: null,
      recurringOccurrenceDate: null,
      source: 'manual',
    })

    render(
      <MemoryRouter initialEntries={[`/accounts/${mobikwik.id}`]}>
        <LocationProbe />
        <Routes>
          <Route path="/accounts/:id" element={<AccountDetailScreen />} />
          <Route path="/accounts" element={<div>Accounts List</div>} />
          <Route path="/transactions/new" element={<TransactionEditorScreen />} />
          <Route path="/transactions/:id" element={<TransactionEditorScreen />} />
          <Route path="/transactions" element={<div>Transactions List</div>} />
        </Routes>
      </MemoryRouter>,
    )

    // Hero displays -₹1.75 in expense red
    const negBalances = await screen.findAllByText('-₹1.75')
    expect(negBalances.length).toBeGreaterThanOrEqual(1)
    expect(negBalances[0]!.className).toContain('text-expense')

    // Reconcile to 0
    fireEvent.click(screen.getByRole('button', { name: /reconcile/i }))
    const input = await screen.findByLabelText(/actual statement balance/i)
    fireEvent.change(input, { target: { value: '0' } })
    const submitBtn = screen
      .getAllByRole('button', { name: /^reconcile$/i })
      .find((b) => b.getAttribute('type') === 'submit')!
    fireEvent.click(submitBtn)

    await waitFor(async () => {
      expect(await screen.findByText('₹0.00')).toBeInTheDocument()
    })
    expect(screen.getByTestId('location-probe').textContent).toBe(`/accounts/${mobikwik.id}`)

    // Adding a transaction from AccountDetailScreen passes returnTo and returns back to the account
    fireEvent.click(screen.getByRole('button', { name: /add transaction/i }))
    await waitFor(() => {
      expect(screen.getByTestId('location-probe').textContent).toContain('returnTo=%2Faccounts%2F')
    })

    // Save transaction -> must return to /accounts/:id instead of /transactions
    const amtInput = await screen.findByPlaceholderText('0')
    fireEvent.change(amtInput, { target: { value: '10' } })
    const saveBtn =
      screen.queryByRole('button', { name: /^save$/i }) ??
      screen.getByRole('button', { name: /save/i })
    fireEvent.click(saveBtn)

    await waitFor(() => {
      expect(screen.getByTestId('location-probe').textContent).toBe(`/accounts/${mobikwik.id}`)
    })
  })

  it('records lastReconciledAt even when balance already matches and creates no adjustment entry', async () => {
    const bank = await accountRepo.create({
      userId: 'user-1',
      name: 'Matched HDFC',
      kind: 'bank',
      currency: 'INR',
      openingBalanceMinor: 50000,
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

    render(
      <MemoryRouter initialEntries={[`/accounts/${bank.id}`]}>
        <Routes>
          <Route path="/accounts/:id" element={<AccountDetailScreen />} />
        </Routes>
      </MemoryRouter>,
    )

    const status = await screen.findByTestId('account-last-reconciled')
    expect(status.textContent).toMatch(/not yet reconciled/i)

    fireEvent.click(screen.getByRole('button', { name: /reconcile/i }))
    expect(await screen.findByTestId('reconcile-match-hint')).toBeInTheDocument()

    const submitBtn = screen
      .getAllByRole('button', { name: /^reconcile$/i })
      .find((b) => b.getAttribute('type') === 'submit')!
    fireEvent.click(submitBtn)

    await waitFor(async () => {
      const updated = await db.accounts.get(bank.id)
      expect(updated?.lastReconciledAt).toBeTruthy()
    })

    const txCount = await db.transactions.count()
    expect(txCount).toBe(0)

    await waitFor(() => {
      expect(screen.getByTestId('account-last-reconciled').textContent).toMatch(
        /last reconciled:/i,
      )
    })
  })

  it('suppresses exit-guard redirect when closing a Modal via hardware back (popstate)', () => {
    function Harness() {
      const [open, setOpen] = useState(false)
      useBackClose(open, () => setOpen(false))
      return (
        <button type="button" onClick={() => setOpen(true)}>
          Open
        </button>
      )
    }

    render(<Harness />)
    fireEvent.click(screen.getByRole('button', { name: 'Open' }))
    expect(shouldIgnoreExitGuardPopstate()).toBe(true)

    fireEvent(window, new PopStateEvent('popstate'))
    // Must stay ignored right during/after hardware back so useBackExitGuard won't jump to Home
    expect(shouldIgnoreExitGuardPopstate()).toBe(true)
  })
})

describe('AccountFormModal editing invariants', () => {
  beforeEach(async () => {
    resetBackCloseForTests()
    await db.accounts.clear()
    await db.outbox.clear()
  })

  it('preserves negative openingBalanceMinor on asset accounts when editing', async () => {
    const bank = await accountRepo.create({
      userId: 'user-1',
      name: 'Overdraft Checking',
      kind: 'bank',
      currency: 'INR',
      openingBalanceMinor: -50000,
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

    const onClose = vi.fn()
    render(
      <AccountFormModal
        isOpen={true}
        onClose={onClose}
        editingAccount={bank}
        userId="user-1"
        baseCurrency="INR"
        nextSortOrder={1}
      />,
    )

    const nameInput = await screen.findByLabelText(/account name/i)
    fireEvent.change(nameInput, { target: { value: 'Overdraft Checking Updated' } })
    fireEvent.click(screen.getByRole('button', { name: /save/i }))

    await waitFor(() => {
      expect(onClose).toHaveBeenCalledTimes(1)
    })

    const updated = await db.accounts.get(bank.id)
    expect(updated?.name).toBe('Overdraft Checking Updated')
    expect(updated?.openingBalanceMinor).toBe(-50000)
  })

  it('formats and preserves credit limit accurately for 0-decimal (JPY) and 3-decimal (KWD) currencies', async () => {
    const jpyCard = await accountRepo.create({
      userId: 'user-1',
      name: 'Tokyo Card',
      kind: 'credit_card',
      currency: 'JPY',
      openingBalanceMinor: 0,
      openingBilledMinor: 0,
      openingDate: '2026-01-01',
      creditLimitMinor: 500000,
      statementDay: 15,
      dueDay: 5,
      note: null,
      excludeFromNetWorth: false,
      icon: null,
      color: null,
      sortOrder: 0,
      archivedAt: null,
    })

    const onCloseJpy = vi.fn()
    const { unmount } = render(
      <AccountFormModal
        isOpen={true}
        onClose={onCloseJpy}
        editingAccount={jpyCard}
        userId="user-1"
        baseCurrency="JPY"
        nextSortOrder={1}
      />,
    )

    const jpyLimitInput = (await screen.findByLabelText(/credit limit/i)) as HTMLInputElement
    expect(jpyLimitInput.value).toBe('500000')
    fireEvent.click(screen.getByRole('button', { name: /save/i }))

    await waitFor(() => {
      expect(onCloseJpy).toHaveBeenCalledTimes(1)
    })
    expect((await db.accounts.get(jpyCard.id))?.creditLimitMinor).toBe(500000)
    unmount()

    const kwdCard = await accountRepo.create({
      userId: 'user-1',
      name: 'Kuwait Card',
      kind: 'credit_card',
      currency: 'KWD',
      openingBalanceMinor: 0,
      openingBilledMinor: 0,
      openingDate: '2026-01-01',
      creditLimitMinor: 5000000,
      statementDay: 20,
      dueDay: 10,
      note: null,
      excludeFromNetWorth: false,
      icon: null,
      color: null,
      sortOrder: 1,
      archivedAt: null,
    })

    const onCloseKwd = vi.fn()
    render(
      <AccountFormModal
        isOpen={true}
        onClose={onCloseKwd}
        editingAccount={kwdCard}
        userId="user-1"
        baseCurrency="KWD"
        nextSortOrder={2}
      />,
    )

    const kwdLimitInput = (await screen.findByLabelText(/credit limit/i)) as HTMLInputElement
    expect(kwdLimitInput.value).toBe('5000.000')
    fireEvent.click(screen.getByRole('button', { name: /save/i }))

    await waitFor(() => {
      expect(onCloseKwd).toHaveBeenCalledTimes(1)
    })
    expect((await db.accounts.get(kwdCard.id))?.creditLimitMinor).toBe(5000000)
  })
})
