import React, { useState, useMemo } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { useTranslation } from 'react-i18next'
import { db } from '../../../db/db'
import { useAllTransactions } from '../../../db/transactionStore'
import { accountRepo } from '../../../db/repositories/accountRepo'
import { transactionRepo } from '../../../db/repositories/transactionRepo'
import { useAuthStore } from '../../auth/stores/authStore'
import { useSettingsStore } from '../../settings/stores/settingsStore'
import {
  computeReducingEmi,
  amortizationSchedule,
  recordEmiTransactions,
  comparePayoffStrategies,
  calculateLoanPayoff,
  percentToBps,
  toBps,
  type DebtAccountInput,
} from '../../../domain/loans'
import { addMonths, daysInMonth, todayLocal } from '../../../domain/dates'
import { formatMoney, parseAmountToMinor, minorToDecimalString } from '../../../lib/money'
import {
  Page,
  PageHeader,
  Card,
  Button,
  Input,
  Select,
  Modal,
  Badge,
  Amount,
  ProgressBar,
  EmptyState,
  SkeletonCard,
} from '../../../ui'
import {
  Plus,
  CheckCircle2,
  Building,
  Pencil,
} from 'lucide-react'
import type { Account } from '@sanchay/shared'
import { PlanHeader } from '../../plan/components/PlanHeader'
import { cn } from '../../../lib/cn'

function parseInterestRatePercent(raw: string): number | null {
  const trimmed = raw.trim()
  if (!/^\d+(?:\.\d{1,4})?$/.test(trimmed)) return null
  const num = Number(trimmed)
  if (!Number.isFinite(num) || num < 0 || num > 1000) return null
  return num
}

export default function LoansScreen() {
  const { t } = useTranslation()
  const user = useAuthStore((s) => s.session?.user)
  const { baseCurrency, locale } = useSettingsStore()

  const [selectedAccountId, setSelectedAccountId] = useState<string | null>(null)
  const [isRecordEmiOpen, setIsRecordEmiOpen] = useState(false)
  const [payingAccountId, setPayingAccountId] = useState('')
  const [emiDateStr, setEmiDateStr] = useState(() => todayLocal())
  const [isLoanModalOpen, setIsLoanModalOpen] = useState(false)
  const [editingLoanId, setEditingLoanId] = useState<string | null>(null)

  // New / Edit loan form
  const [loanName, setLoanName] = useState('')
  const [direction, setDirection] = useState<'borrowed' | 'lent'>('borrowed')
  const [principalStr, setPrincipalStr] = useState('')
  const [rateStr, setRateStr] = useState('8.5')
  const [rateError, setRateError] = useState<string | null>(null)
  const [tenureMonths, setTenureMonths] = useState('36')
  const [issueDate, setIssueDate] = useState(() => todayLocal())
  const [firstEmiDate, setFirstEmiDate] = useState(() => {
    const next = addMonths(todayLocal(), 1)
    const [y, m] = next.split('-').map(Number) as [number, number]
    return `${y}-${String(m).padStart(2, '0')}-${String(Math.min(5, daysInMonth(y, m))).padStart(2, '0')}`
  })
  const [paymentDay, setPaymentDay] = useState('5')
  const [customEmiStr, setCustomEmiStr] = useState('')
  const [extraMonthlyMajor, setExtraMonthlyMajor] = useState(5000)

  // DB queries
  const accounts = useLiveQuery(() => db.accounts.filter((a) => !a.deletedAt).toArray(), [])
  const loanTerms = useLiveQuery(() => db.loanTerms.filter((l) => !l.deletedAt).toArray(), [])
  const transactions = useAllTransactions()

  const isLoading = accounts === undefined || loanTerms === undefined || transactions === undefined

  // Filter loan accounts
  const loanAccounts = useMemo(() => {
    return (accounts ?? []).filter((a) => a.kind === 'loan')
  }, [accounts])

  const selectedAccount = useMemo(() => {
    if (selectedAccountId) return loanAccounts.find((a) => a.id === selectedAccountId)
    return loanAccounts[0]
  }, [loanAccounts, selectedAccountId])

  const selectedTerms = useMemo(() => {
    if (!selectedAccount || !loanTerms) return undefined
    return loanTerms.find((l) => l.accountId === selectedAccount.id)
  }, [selectedAccount, loanTerms])

  // Compute Amortization Schedule
  const schedule = useMemo(() => {
    if (!selectedTerms) return []
    return amortizationSchedule(selectedTerms)
  }, [selectedTerms])

  // Track already-recorded loan_schedule principal transfers for this loan
  const paidInstallmentsCount = useMemo(() => {
    if (!selectedAccount || !transactions) return 0
    return transactions.filter(
      (tx) =>
        !tx.deletedAt &&
        tx.source === 'loan_schedule' &&
        tx.type === 'transfer' &&
        (tx.toAccountId === selectedAccount.id || tx.accountId === selectedAccount.id),
    ).length
  }, [selectedAccount, transactions])

  const nextInstallmentIndex = paidInstallmentsCount
  const nextInstallment = schedule[nextInstallmentIndex]
  const remainingTenure = Math.max(0, schedule.length - paidInstallmentsCount)

  // Payoff calculations (counts all non-deleted principal EMIs even if backdated before openingDate)
  const payoff = useMemo(() => {
    if (!selectedAccount || !selectedTerms || !transactions) {
      return { originalPrincipal: 0, paidPrincipal: 0, remainingMinor: 0, percentPaid: 0 }
    }
    return calculateLoanPayoff(selectedAccount, selectedTerms, transactions)
  }, [selectedAccount, selectedTerms, transactions])

  const currentBalanceMinor = payoff.remainingMinor

  // Snowball vs Avalanche payoff simulator across all borrowed active loans
  const debtComparison = useMemo(() => {
    if (!accounts || !loanTerms || !transactions) return null
    const debts: DebtAccountInput[] = []
    for (const acc of loanAccounts) {
      const terms = loanTerms.find((l) => l.accountId === acc.id && l.direction === 'borrowed')
      if (!terms) continue
      const remaining = calculateLoanPayoff(acc, terms, transactions).remainingMinor
      if (remaining <= 0) continue
      const minPay =
        terms.emiMinor ??
        computeReducingEmi(terms.principalMinor, toBps(terms.annualRateBps), terms.tenureMonths)
      debts.push({
        id: acc.id,
        name: acc.name,
        balanceMinor: remaining,
        annualRateBps: terms.annualRateBps,
        minPaymentMinor: Math.max(100, minPay),
      })
    }
    if (debts.length === 0) return null
    const extraMinor = parseAmountToMinor(String(extraMonthlyMajor), baseCurrency)
    const today = todayLocal()
    return comparePayoffStrategies(debts, extraMinor, today)
  }, [accounts, loanAccounts, loanTerms, transactions, extraMonthlyMajor, baseCurrency])

  const handleRecordEmi = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!user || !selectedAccount || !selectedTerms || !payingAccountId) return

    // Find the next unpaid installment
    const installment = schedule[nextInstallmentIndex]
    if (!installment) return

    const now = new Date().toISOString()
    const occurredOn = emiDateStr || todayLocal()

    if (occurredOn < selectedAccount.openingDate) {
      await accountRepo.update(selectedAccount.id, { openingDate: occurredOn })
    }

    const params = {
      userId: user.id,
      loanAccount: selectedAccount,
      payingAccountId,
      terms: selectedTerms,
      installmentNumber: installment.installmentNumber,
      principalMinor: installment.principalPartMinor,
      interestMinor: installment.interestPartMinor,
      occurredOn,
      now,
    }

    const { principalTx, interestTx } = recordEmiTransactions(params)

    await transactionRepo.create(principalTx as unknown as Parameters<typeof transactionRepo.create>[0])
    if (installment.interestPartMinor > 0) {
      await transactionRepo.create(interestTx as unknown as Parameters<typeof transactionRepo.create>[0])
    }

    setIsRecordEmiOpen(false)
  }

  const openNewLoanModal = () => {
    const today = todayLocal()
    const next = addMonths(today, 1)
    const [y, m] = next.split('-').map(Number) as [number, number]
    const defaultFirst = `${y}-${String(m).padStart(2, '0')}-${String(Math.min(5, daysInMonth(y, m))).padStart(2, '0')}`

    setEditingLoanId(null)
    setLoanName('')
    setDirection('borrowed')
    setPrincipalStr('')
    setRateStr('8.5')
    setRateError(null)
    setTenureMonths('36')
    setIssueDate(today)
    setFirstEmiDate(defaultFirst)
    setPaymentDay('5')
    setCustomEmiStr('')
    setIsLoanModalOpen(true)
  }

  const openEditLoanModal = () => {
    if (!selectedAccount || !selectedTerms) return
    const firstRowDue = schedule[0]?.dueDate ?? selectedTerms.firstEmiDate ?? addMonths(selectedAccount.openingDate, 1)
    setEditingLoanId(selectedAccount.id)
    setLoanName(selectedAccount.name)
    setDirection(selectedTerms.direction)
    setPrincipalStr(minorToDecimalString(selectedTerms.principalMinor, selectedAccount.currency))
    setRateStr(String(selectedTerms.annualRateBps / 100))
    setRateError(null)
    setTenureMonths(String(selectedTerms.tenureMonths))
    setIssueDate(selectedAccount.openingDate)
    setFirstEmiDate(selectedTerms.firstEmiDate ?? firstRowDue)
    setPaymentDay(String(selectedTerms.paymentDay ?? 5))
    setCustomEmiStr(
      selectedTerms.emiMinor
        ? minorToDecimalString(selectedTerms.emiMinor, selectedAccount.currency)
        : '',
    )
    setIsLoanModalOpen(true)
  }

  const handleSaveLoan = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!user || !loanName.trim() || !principalStr.trim()) return

    const principalMinor = parseAmountToMinor(principalStr, selectedAccount?.currency ?? baseCurrency)
    const ratePercent = parseInterestRatePercent(rateStr)
    if (ratePercent === null) {
      setRateError(t('loans.invalidRate', 'Enter a valid non-negative annual rate (e.g. 8.5)'))
      return
    }
    setRateError(null)
    const rateBps = percentToBps(ratePercent)
    const tenure = Math.max(1, parseInt(tenureMonths, 10) || 12)
    const parsedDayFromFirst = firstEmiDate ? parseInt(firstEmiDate.split('-')[2] ?? '', 10) : NaN
    const payDay = Math.min(
      31,
      Math.max(1, parseInt(paymentDay, 10) || (Number.isFinite(parsedDayFromFirst) ? parsedDayFromFirst : 1)),
    )
    const effectiveIssueDate = issueDate || todayLocal()
    const computedEmiMinor = computeReducingEmi(principalMinor, rateBps, tenure)
    const parsedCustomEmi = customEmiStr.trim()
      ? parseAmountToMinor(customEmiStr, selectedAccount?.currency ?? baseCurrency)
      : 0
    const emiMinor = parsedCustomEmi > 0 ? parsedCustomEmi : computedEmiMinor

    if (editingLoanId && selectedAccount && selectedTerms) {
      await accountRepo.update(selectedAccount.id, {
        name: loanName.trim(),
        openingBalanceMinor: direction === 'lent' ? principalMinor : -principalMinor,
        openingDate: effectiveIssueDate,
        dueDay: payDay,
      })

      await accountRepo.saveLoanTerms({
        userId: user.id,
        accountId: selectedAccount.id,
        direction,
        counterparty: selectedTerms.counterparty ?? null,
        principalMinor,
        annualRateBps: rateBps,
        tenureMonths: tenure,
        startDate: effectiveIssueDate,
        firstEmiDate: firstEmiDate || null,
        emiMinor,
        paymentDay: payDay,
        interestCategoryId: selectedTerms.interestCategoryId ?? null,
        rateType: selectedTerms.rateType ?? 'reducing',
      })
    } else {
      const createdAccount = await accountRepo.create({
        userId: user.id,
        name: loanName.trim(),
        kind: 'loan',
        currency: baseCurrency,
        openingBalanceMinor: direction === 'lent' ? principalMinor : -principalMinor,
        openingDate: effectiveIssueDate,
        creditLimitMinor: null,
        statementDay: null,
        dueDay: payDay,
        excludeFromNetWorth: false,
        icon: null,
        color: null,
        sortOrder: (accounts?.length ?? 0) + 1,
        archivedAt: null,
        note: null,
      })

      await accountRepo.saveLoanTerms({
        userId: user.id,
        accountId: createdAccount.id,
        direction,
        counterparty: null,
        principalMinor,
        annualRateBps: rateBps,
        tenureMonths: tenure,
        startDate: effectiveIssueDate,
        firstEmiDate: firstEmiDate || null,
        emiMinor,
        paymentDay: payDay,
        interestCategoryId: null,
        rateType: 'reducing',
      })

      setSelectedAccountId(createdAccount.id)
    }

    setIsLoanModalOpen(false)
    setEditingLoanId(null)
    setLoanName('')
    setPrincipalStr('')
  }

  if (isLoading) {
    return (
      <Page width="default" className="space-y-6">
        <SkeletonCard className="h-48" />
        <SkeletonCard className="h-32" />
      </Page>
    )
  }

  return (
    <Page width="default" className="space-y-3 sm:space-y-5 pb-20 sm:pb-16">
      <PlanHeader />
      {/* Header */}
      <PageHeader
        title={t('nav.loans', 'Loans & Debt')}
        subtitle="Track mortgages, personal loans, EMI schedules, and payoff progress"
        hideSubtitleOnMobile
        actions={
          <Button
            variant="primary"
            size="sm"
            leftIcon={<Plus size={16} />}
            onClick={openNewLoanModal}
            className="shrink-0"
          >
            New Loan
          </Button>
        }
      />

      {loanAccounts.length === 0 ? (
        <EmptyState
          icon={<Building size={24} />}
          title="No active loans"
          description="Track home loans, car loans, education debt, or money lent to friends with full amortization schedules."
        />
      ) : (
        <div className="space-y-6 stagger-in">
          {/* Loan Account Switcher Pills */}
          {loanAccounts.length > 1 && (
            <div className="flex items-center gap-2 overflow-x-auto no-scrollbar py-1">
              {loanAccounts.map((acc) => (
                <button
                  key={acc.id}
                  type="button"
                  onClick={() => setSelectedAccountId(acc.id)}
                  className={cn(
                    'px-4 py-2 rounded-xl text-xs font-semibold border transition-all shrink-0',
                    selectedAccount?.id === acc.id
                      ? 'border-primary bg-primary/10 text-primary shadow-xs'
                      : 'border-border bg-surface-elevated text-text hover:bg-surface-overlay',
                  )}
                >
                  {acc.name}
                </button>
              ))}
            </div>
          )}

          {selectedAccount && selectedTerms && (
            <>
              {/* Hero Payoff Progress Card */}
              <Card variant="hero" className="p-5 sm:p-6 relative overflow-hidden space-y-4">
                <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-4">
                  <div className="min-w-0">
                    <h2 className="text-base sm:text-lg font-bold text-text truncate mb-1">
                      {selectedAccount.name}
                    </h2>
                    <span className="text-xs font-semibold uppercase tracking-wider text-text-muted block">
                      Outstanding Principal
                    </span>
                    <Amount
                      minor={currentBalanceMinor}
                      currency={selectedAccount.currency}
                      tone="danger"
                      showSign={false}
                      size="display"
                      className="font-extrabold block mt-1"
                    />
                    <span className="text-xs text-text-muted mt-1 block">
                      Original: {formatMoney(selectedTerms.principalMinor, selectedAccount.currency, locale)} •{' '}
                      {(selectedTerms.annualRateBps / 100).toFixed(2)}% p.a.
                    </span>
                  </div>

                  <div className="flex flex-wrap items-center gap-2 gap-y-1.5">
                    <Button
                      variant="outline"
                      size="sm"
                      leftIcon={<Pencil size={14} />}
                      onClick={openEditLoanModal}
                    >
                      {t('common.edit', 'Edit')}
                    </Button>
                    <Button
                      variant="primary"
                      size="sm"
                      disabled={!nextInstallment}
                      leftIcon={<CheckCircle2 size={16} />}
                      onClick={() => {
                        const bankAccounts = accounts?.filter((a) => a.kind !== 'loan')
                        if (bankAccounts && bankAccounts.length > 0 && !payingAccountId) {
                          setPayingAccountId(bankAccounts[0]!.id)
                        }
                        setEmiDateStr(todayLocal())
                        setIsRecordEmiOpen(true)
                      }}
                    >
                      Record EMI Payment
                    </Button>
                  </div>
                </div>

                {/* Payoff Progress */}
                <div className="space-y-2 pt-2 border-t border-border/40">
                  <div className="flex justify-between items-center text-xs">
                    <span className="text-text-muted font-medium">Payoff Progress</span>
                    <span className="font-bold text-text">{payoff.percentPaid}% paid off</span>
                  </div>
                  <ProgressBar
                    value={payoff.percentPaid}
                    max={100}
                    tone="primary"
                    size="md"
                  />
                  <div className="flex flex-wrap justify-between gap-2 text-xs text-text-muted">
                    <span>Paid: {formatMoney(payoff.paidPrincipal, selectedAccount.currency, locale)}</span>
                    <span>Remaining: {formatMoney(currentBalanceMinor, selectedAccount.currency, locale)}</span>
                  </div>
                </div>

                {/* Next Payment info */}
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-4 pt-3 border-t border-border/40 text-xs">
                  <div>
                    <span className="text-text-muted block">Monthly EMI</span>
                    <Amount
                      minor={selectedTerms.emiMinor ?? 0}
                      currency={selectedAccount.currency}
                      tone="neutral"
                      showSign={false}
                      className="font-bold text-sm text-text block mt-0.5"
                    />
                  </div>
                  <div>
                    <span className="text-text-muted block">Payment Day</span>
                    <span className="font-bold text-sm text-text block mt-0.5">
                      {selectedTerms.paymentDay}th of month
                    </span>
                  </div>
                  <div>
                    <span className="text-text-muted block">Remaining Tenure</span>
                    <span className="font-bold text-sm text-text block mt-0.5">
                      {remainingTenure} months
                    </span>
                  </div>
                </div>
              </Card>

              {/* Amortization Schedule Preview */}
              <Card className="p-3.5 sm:p-5 space-y-3 sm:space-y-4 rounded-2xl">
                <div className="flex items-center justify-between">
                  <h3 className="text-sm font-bold text-text">Amortization Schedule</h3>
                  <span className="text-xs text-text-muted">{schedule.length} installments</span>
                </div>

                {/* Mobile stacked installment cards (< sm) — avoids clipped columns */}
                <div className="sm:hidden space-y-2" data-testid="loan-schedule-mobile">
                  {schedule.slice(0, 12).map((row) => (
                    <div
                      key={row.installmentNumber}
                      className="rounded-xl border border-border/60 bg-surface-overlay/35 px-3 py-2.5 space-y-1.5"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-semibold text-text-muted tabular-nums">
                          #{row.installmentNumber} · {row.dueDate}
                        </span>
                        <span className="text-sm font-bold text-text tabular-nums">
                          {formatMoney(row.emiMinor, selectedAccount.currency, locale)}
                        </span>
                      </div>
                      <div className="grid grid-cols-3 gap-2 pt-1 border-t border-border/40 text-xs tabular-nums">
                        <div className="min-w-0">
                          <span className="text-text-muted block">Principal</span>
                          <span className="font-semibold text-success block truncate">
                            {formatMoney(row.principalPartMinor, selectedAccount.currency, locale)}
                          </span>
                        </div>
                        <div className="min-w-0">
                          <span className="text-text-muted block">Interest</span>
                          <span className="font-semibold text-danger block truncate">
                            {formatMoney(row.interestPartMinor, selectedAccount.currency, locale)}
                          </span>
                        </div>
                        <div className="min-w-0 text-right">
                          <span className="text-text-muted block">Balance</span>
                          <span className="font-semibold text-text block truncate">
                            {formatMoney(row.outstandingAfterMinor, selectedAccount.currency, locale)}
                          </span>
                        </div>
                      </div>
                    </div>
                  ))}
                </div>

                <div className="hidden sm:block overflow-x-auto no-scrollbar -mx-5 px-5">
                  <table className="w-full text-left text-xs">
                    <thead>
                      <tr className="border-b border-border/60 text-text-muted uppercase text-xs tracking-wider">
                        <th className="py-2.5 pr-3">#</th>
                        <th className="py-2.5 px-3">Date</th>
                        <th className="py-2.5 px-3">EMI</th>
                        <th className="py-2.5 px-3">Principal</th>
                        <th className="py-2.5 px-3">Interest</th>
                        <th className="py-2.5 pl-3 text-right">Balance</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-border/30">
                      {schedule.slice(0, 12).map((row) => (
                        <tr key={row.installmentNumber} className="hover:bg-surface-overlay/40 transition-colors">
                          <td className="py-2.5 pr-3 font-semibold text-text">{row.installmentNumber}</td>
                          <td className="py-2.5 px-3 text-text-muted">{row.dueDate}</td>
                          <td className="py-2.5 px-3 font-bold text-text">
                            {formatMoney(row.emiMinor, selectedAccount.currency, locale)}
                          </td>
                          <td className="py-2.5 px-3 text-success font-medium">
                            {formatMoney(row.principalPartMinor, selectedAccount.currency, locale)}
                          </td>
                          <td className="py-2.5 px-3 text-danger font-medium">
                            {formatMoney(row.interestPartMinor, selectedAccount.currency, locale)}
                          </td>
                          <td className="py-2.5 pl-3 text-right text-text-muted">
                            {formatMoney(row.outstandingAfterMinor, selectedAccount.currency, locale)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>

                {schedule.length > 12 && (
                  <p className="text-center text-xs text-text-muted pt-1">
                    Showing first 12 of {schedule.length} installments
                  </p>
                )}
              </Card>

              {/* Debt Snowball vs Avalanche Simulator */}
              {debtComparison && (
                <Card className="p-5 sm:p-6 space-y-4 rounded-2xl">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                    <div>
                      <h3 className="text-sm font-bold text-text">
                        {t('loans.payoffSimulator', 'Debt Payoff Simulator (Snowball vs Avalanche)')}
                      </h3>
                      <p className="text-xs text-text-muted">
                        {t(
                          'loans.payoffSimulatorDesc',
                          'Compare paying smallest balances first vs highest interest rate first.',
                        )}
                      </p>
                    </div>
                    <Badge variant="primary" size="sm">
                      {t('loans.extraPerMonth', 'Extra')}: {formatMoney(parseAmountToMinor(String(extraMonthlyMajor), baseCurrency), baseCurrency, locale)}/mo
                    </Badge>
                  </div>

                  <div className="space-y-1.5" data-no-tab-swipe="true">
                    <label
                      htmlFor="extra-debt-slider"
                      className="text-xs font-medium text-text-muted flex justify-between"
                    >
                      <span>{t('loans.extraMonthlyPayment', 'Extra monthly payment')}</span>
                      <span className="font-bold text-text">
                        {formatMoney(parseAmountToMinor(String(extraMonthlyMajor), baseCurrency), baseCurrency, locale)}
                      </span>
                    </label>
                    <input
                      id="extra-debt-slider"
                      type="range"
                      min={0}
                      max={Math.max(50_000, Number(minorToDecimalString(debtComparison.baseline.totalPaidMinor > 0 ? Math.round(debtComparison.baseline.totalPaidMinor / Math.max(1, debtComparison.baseline.monthsToPayoff)) : 500_000, baseCurrency)))}
                      step={500}
                      value={extraMonthlyMajor}
                      onChange={(e) => setExtraMonthlyMajor(Number(e.target.value))}
                      className="w-full accent-primary cursor-pointer"
                    />
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                    <div className="p-4 rounded-xl bg-surface-overlay/50 border border-border/50 space-y-1.5">
                      <div className="flex items-center justify-between gap-2 flex-wrap gap-y-1.5">
                        <span className="font-bold text-text">{t('loans.snowball', 'Debt Snowball')}</span>
                        <Badge variant="neutral" size="sm">{t('loans.smallestFirst', 'Smallest Balance First')}</Badge>
                      </div>
                      <p className="text-text-muted">
                        {t('loans.debtFreeBy', 'Debt-free')}: <strong className="text-text">{debtComparison.snowball.payoffDate}</strong> ({debtComparison.snowball.monthsToPayoff} mo)
                      </p>
                      <p className="text-success font-semibold">
                        {t('loans.interestSaved', 'Interest saved')}: {formatMoney(debtComparison.snowball.interestSavedMinor, baseCurrency, locale)}
                      </p>
                    </div>

                    <div className="p-4 rounded-xl bg-primary/5 border border-primary/30 space-y-1.5">
                      <div className="flex items-center justify-between gap-2 flex-wrap gap-y-1.5">
                        <span className="font-bold text-primary">{t('loans.avalanche', 'Debt Avalanche')}</span>
                        <Badge variant="primary" size="sm">{t('loans.highestAprFirst', 'Highest APR First')}</Badge>
                      </div>
                      <p className="text-text-muted">
                        {t('loans.debtFreeBy', 'Debt-free')}: <strong className="text-text">{debtComparison.avalanche.payoffDate}</strong> ({debtComparison.avalanche.monthsToPayoff} mo)
                      </p>
                      <p className="text-success font-semibold">
                        {t('loans.interestSaved', 'Interest saved')}: {formatMoney(debtComparison.avalanche.interestSavedMinor, baseCurrency, locale)}
                      </p>
                    </div>
                  </div>
                </Card>
              )}
            </>
          )}
        </div>
      )}

      {/* Record EMI Modal */}
      <Modal
        isOpen={isRecordEmiOpen}
        onClose={() => setIsRecordEmiOpen(false)}
        title="Record EMI Installment"
      >
        <form onSubmit={handleRecordEmi} className="space-y-4 py-1">
          {nextInstallment && (
            <div className="p-3 bg-surface-overlay/50 rounded-xl space-y-1.5 text-xs border border-border/40">
              <div className="flex justify-between">
                <span className="text-text-muted">Installment:</span>
                <span className="font-semibold text-text">
                  #{nextInstallment.installmentNumber} / {schedule.length}
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-text-muted">EMI Amount:</span>
                <span className="font-bold text-text">
                  {formatMoney(nextInstallment.emiMinor, selectedAccount?.currency ?? baseCurrency, locale)}
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-text-muted">Principal Component:</span>
                <span className="font-medium text-success">
                  {formatMoney(nextInstallment.principalPartMinor, selectedAccount?.currency ?? baseCurrency, locale)}
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-text-muted">Interest Component:</span>
                <span className="font-medium text-danger">
                  {formatMoney(nextInstallment.interestPartMinor, selectedAccount?.currency ?? baseCurrency, locale)}
                </span>
              </div>
            </div>
          )}

          <Input
            type="date"
            label={t('loans.paymentDate', 'Payment Date')}
            value={emiDateStr}
            onChange={(e) => setEmiDateStr(e.target.value)}
            required
          />

          <Select
            label="Paid from Account"
            value={payingAccountId}
            onChange={(e) => setPayingAccountId(e.target.value)}
            required
            options={
              accounts
                ?.filter((a) => a.kind !== 'loan')
                .map((a) => ({ value: a.id, label: `${a.name} (${a.currency})` })) ?? []
            }
          />

          <div className="flex items-center gap-3 pt-3 border-t border-border">
            <Button
              type="button"
              variant="outline"
              className="flex-1"
              onClick={() => setIsRecordEmiOpen(false)}
            >
              {t('common.cancel', 'Cancel')}
            </Button>
            <Button type="submit" variant="primary" className="flex-1">
              Confirm Payment
            </Button>
          </div>
        </form>
      </Modal>

      {/* Add / Edit Loan Modal */}
      <Modal
        isOpen={isLoanModalOpen}
        onClose={() => {
          setIsLoanModalOpen(false)
          setEditingLoanId(null)
        }}
        title={editingLoanId ? t('loans.editLoan', 'Edit Loan') : t('loans.addLoan', 'Add New Loan')}
      >
        <form onSubmit={handleSaveLoan} className="space-y-4 py-1">
          <Input
            label={t('loans.loanName', 'Loan / Debt Name')}
            placeholder="e.g. HDFC Home Loan, Car Loan"
            value={loanName}
            onChange={(e) => setLoanName(e.target.value)}
            required
          />

          <div className="grid grid-cols-2 gap-3">
            <Select
              label={t('loans.direction', 'Direction')}
              value={direction}
              onChange={(e) => setDirection(e.target.value as 'borrowed' | 'lent')}
              disabled={Boolean(editingLoanId)}
              options={[
                { value: 'borrowed', label: 'Borrowed (I owe)' },
                { value: 'lent', label: 'Lent (Someone owes me)' },
              ]}
            />

            <Input
              type="text"
              inputMode="decimal"
              label={t('loans.principalAmount', 'Principal Amount')}
              placeholder="0.00"
              value={principalStr}
              onChange={(e) => setPrincipalStr(e.target.value)}
              required
            />
          </div>

          <div className="grid grid-cols-2 gap-3">
            <Input
              type="date"
              label={t('loans.issueDate', 'Loan Issue Date')}
              value={issueDate}
              onChange={(e) => setIssueDate(e.target.value)}
              required
            />
            <Input
              type="date"
              label={t('loans.firstEmiDate', 'First EMI Date')}
              value={firstEmiDate}
              onChange={(e) => {
                const next = e.target.value
                setFirstEmiDate(next)
                const dayPart = next.split('-')[2]
                if (dayPart) {
                  setPaymentDay(String(parseInt(dayPart, 10) || 1))
                }
              }}
              required
            />
          </div>

          <div className="grid grid-cols-3 gap-3">
            <Input
              type="number"
              min="0"
              step="0.01"
              label={t('loans.interestRate', 'Interest % p.a.')}
              value={rateStr}
              onChange={(e) => {
                setRateStr(e.target.value)
                if (rateError) setRateError(null)
              }}
              {...(rateError ? { error: rateError } : {})}
              required
            />

            <Input
              type="number"
              min="1"
              label={t('loans.tenureMonths', 'Tenure (Months)')}
              value={tenureMonths}
              onChange={(e) => setTenureMonths(e.target.value)}
              required
            />

            <Input
              type="number"
              min="1"
              max="31"
              label={t('loans.paymentDay', 'Payment Day')}
              value={paymentDay}
              onChange={(e) => setPaymentDay(e.target.value)}
              required
            />
          </div>

          {editingLoanId && (
            <Input
              type="text"
              inputMode="decimal"
              label={t('loans.monthlyEmi', 'Monthly EMI (optional auto-compute if blank)')}
              placeholder="Auto-calculated from principal, rate, tenure"
              value={customEmiStr}
              onChange={(e) => setCustomEmiStr(e.target.value)}
            />
          )}

          <div className="flex items-center gap-3 pt-3 border-t border-border">
            <Button
              type="button"
              variant="outline"
              className="flex-1"
              onClick={() => {
                setIsLoanModalOpen(false)
                setEditingLoanId(null)
              }}
            >
              {t('common.cancel', 'Cancel')}
            </Button>
            <Button type="submit" variant="primary" className="flex-1">
              {editingLoanId ? t('common.saveChanges', 'Save Changes') : t('loans.createLoan', 'Create Loan')}
            </Button>
          </div>
        </form>
      </Modal>
    </Page>
  )
}
