import React, { useState, useMemo } from 'react'
import { useParams, useNavigate } from 'react-router-dom'
import { useLiveQuery } from 'dexie-react-hooks'
import { useTranslation } from 'react-i18next'
import { db } from '../../../db/db'
import { useTransactionsForAccount } from '../../../db/transactionStore'
import { accountRepo } from '../../../db/repositories/accountRepo'
import { transactionRepo } from '../../../db/repositories/transactionRepo'
import { useSettingsStore } from '../../settings/stores/settingsStore'
import { accountBalance, balanceOn, getInvestmentValuation } from '../../../domain/balance'
import { subtractOneDay, todayLocal } from '../../../domain/dates'
import { getCreditCardSummary } from '../../../domain/creditCards'
import { fxService } from '../../fx/services/fxService'
import { formatDayLabel } from '../../../lib/formatDayLabel'
import { formatMoney, minorToDecimalString, parseAmountToMinor } from '../../../lib/money'
import {
  formatLastReconciledDate,
  isAccountReconcileOverdue,
} from '../lib/reconcileStatus'
import {
  Page,
  PageHeader,
  Card,
  Button,
  Input,
  Modal,
  Select,
  Badge,
  Amount,
  Sparkline,
  ProgressBar,
  EmptyState,
  SkeletonCard,
  SkeletonRow,
  toast,
} from '../../../ui'
import { TransactionRow, useReceiptTransactionIds } from '../../transactions'
import { confirmDialog } from '../../../ui/ConfirmDialog'
import { cn } from '../../../lib/cn'
import {
  CheckCircle2,
  Clock,
  SlidersHorizontal,
  Archive,
  Trash2,
  Receipt,
  CreditCard,
  Building,
  Plus,
  Pencil,
  TrendingUp,
} from 'lucide-react'
import { LIABILITY_KINDS, type Transaction, type Account, type AccountKind, type Category } from '@sanchay/shared'

export default function AccountDetailScreen() {
  const { id } = useParams<{ id: string }>()
  const navigate = useNavigate()
  const { t } = useTranslation()
  const { hideBalances, baseCurrency, locale, reconcileReminderDays } = useSettingsStore()

  const [isReconcileOpen, setIsReconcileOpen] = useState(false)
  const [adjustMode, setAdjustMode] = useState<'set' | 'add' | 'deduct'>('set')
  const [actualBalanceStr, setActualBalanceStr] = useState('')
  const [reconcileNote, setReconcileNote] = useState('')

  const [isEditOpen, setIsEditOpen] = useState(false)
  const [editName, setEditName] = useState('')
  const [editKind, setEditKind] = useState<AccountKind>('bank')
  const [editOpeningDate, setEditOpeningDate] = useState('')
  const [editOpeningBalanceStr, setEditOpeningBalanceStr] = useState('0')
  const [editBilledStr, setEditBilledStr] = useState('0')
  const [editUnbilledStr, setEditUnbilledStr] = useState('0')
  const [editCreditLimitStr, setEditCreditLimitStr] = useState('')
  const [editStatementDay, setEditStatementDay] = useState('')
  const [editDueDay, setEditDueDay] = useState('')
  const [editExcludeNetWorth, setEditExcludeNetWorth] = useState(false)

  const [isValuationOpen, setIsValuationOpen] = useState(false)
  const [valuationAmountStr, setValuationAmountStr] = useState('')
  const [valuationDateStr, setValuationDateStr] = useState('')

  const todayStr = todayLocal()

  const account = useLiveQuery(() => (id ? db.accounts.get(id) : undefined), [id])
  const allAccounts = useLiveQuery(() => db.accounts.filter((a) => !a.deletedAt).toArray(), [])
  const categories = useLiveQuery(() => db.categories.filter((c) => !c.deletedAt).toArray(), [])
  const transactions = useTransactionsForAccount(id)
  const receiptTxIds = useReceiptTransactionIds()

  const accountMap = useMemo(() => {
    const map = new Map<string, Account>()
    allAccounts?.forEach((a) => map.set(a.id, a))
    return map
  }, [allAccounts])

  const categoryMap = useMemo(() => {
    const map = new Map<string, Category>()
    categories?.forEach((c) => map.set(c.id, c))
    return map
  }, [categories])

  const isLoading = account === undefined || transactions === undefined

  // 30-day balance history for Sparkline
  const last30Days = useMemo(() => {
    const dates: string[] = []
    let cursor = todayStr
    for (let i = 0; i < 30; i++) {
      dates.unshift(cursor)
      cursor = subtractOneDay(cursor)
    }
    return dates
  }, [todayStr])

  const sparklineData = useMemo(() => {
    if (!account || !transactions) return []
    return last30Days.map((date) => balanceOn(account, transactions, date))
  }, [account, transactions, last30Days])

  // Group transactions by day
  const groupedByDay = useMemo(() => {
    if (!transactions) return []
    const map = new Map<string, Transaction[]>()
    for (const tx of transactions) {
      let list = map.get(tx.occurredOn)
      if (!list) {
        list = []
        map.set(tx.occurredOn, list)
      }
      list.push(tx)
    }
    return Array.from(map.entries()).map(([date, items]) => ({ date, items }))
  }, [transactions])

  if (isLoading) {
    return (
      <Page width="default" className="space-y-6">
        <SkeletonCard className="h-44" />
        <div className="space-y-3">
          <SkeletonRow />
          <SkeletonRow />
          <SkeletonRow />
        </div>
      </Page>
    )
  }

  if (!account) {
    return (
      <Page width="default">
        <EmptyState
          icon={<CreditCard size={28} />}
          title={t('accounts.accountNotFound', 'Account not found')}
          description="The requested account does not exist or has been deleted."
          actionLabel={t('accounts.title', 'View Accounts')}
          onAction={() => navigate('/accounts')}
        />
      </Page>
    )
  }

  const currentBalance = transactions ? accountBalance(account, transactions) : account.openingBalanceMinor
  const isCreditCard = account.kind === 'credit_card' || account.kind === 'pay_later'
  const isInvestment = account.kind === 'investment'
  const cardSummary = isCreditCard && transactions ? getCreditCardSummary(account, transactions, todayStr) : null
  const invValuation =
    isInvestment && transactions ? getInvestmentValuation(account, transactions) : null

  const openValuationModal = () => {
    const initialMinor = invValuation?.hasMarketValue
      ? invValuation.currentValueMinor
      : currentBalance
    setValuationAmountStr(minorToDecimalString(initialMinor, account.currency))
    setValuationDateStr(account.valuedAt ?? todayStr)
    setIsValuationOpen(true)
  }

  const handleSaveValuation = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!valuationAmountStr.trim()) return
    const nextValueMinor = parseAmountToMinor(valuationAmountStr, account.currency)
    await accountRepo.update(account.id, {
      currentValueMinor: nextValueMinor,
      valuedAt: valuationDateStr || todayStr,
    })
    setIsValuationOpen(false)
  }

  const openEditModal = () => {
    setEditName(account.name)
    setEditKind(account.kind as AccountKind)
    setEditOpeningDate(account.openingDate)
    setEditOpeningBalanceStr(minorToDecimalString(account.openingBalanceMinor, account.currency))
    const billed = Math.max(0, account.openingBilledMinor ?? 0)
    const totalOpen = account.openingBalanceMinor < 0 ? Math.abs(account.openingBalanceMinor) : 0
    const unbilled = Math.max(0, totalOpen - billed)
    setEditBilledStr(minorToDecimalString(billed, account.currency))
    setEditUnbilledStr(minorToDecimalString(unbilled, account.currency))
    setEditCreditLimitStr(
      account.creditLimitMinor ? minorToDecimalString(account.creditLimitMinor, account.currency) : '',
    )
    setEditStatementDay(account.statementDay ? String(account.statementDay) : '')
    setEditDueDay(account.dueDay ? String(account.dueDay) : '')
    setEditExcludeNetWorth(Boolean(account.excludeFromNetWorth))
    setIsEditOpen(true)
  }

  const handleEditSave = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!editName.trim()) return

    const creditLimitMinor = editCreditLimitStr.trim()
      ? parseAmountToMinor(editCreditLimitStr, account.currency)
      : null

    let nextOpeningMinor = account.openingBalanceMinor
    let nextOpeningBilledMinor = account.openingBilledMinor ?? 0
    if (isCreditCard) {
      nextOpeningBilledMinor = Math.max(0, Math.abs(parseAmountToMinor(editBilledStr || '0', account.currency)))
      const unbilled = Math.max(0, Math.abs(parseAmountToMinor(editUnbilledStr || '0', account.currency)))
      nextOpeningMinor = -(nextOpeningBilledMinor + unbilled)
    } else if (editOpeningBalanceStr.trim() !== '') {
      const parsed = parseAmountToMinor(editOpeningBalanceStr, account.currency)
      nextOpeningMinor = LIABILITY_KINDS.includes(editKind) ? -Math.abs(parsed) : parsed
    }

    await accountRepo.update(account.id, {
      name: editName.trim(),
      kind: editKind,
      openingDate: editOpeningDate || account.openingDate,
      openingBalanceMinor: nextOpeningMinor,
      openingBilledMinor: nextOpeningBilledMinor,
      creditLimitMinor,
      statementDay: editStatementDay ? parseInt(editStatementDay, 10) : null,
      dueDay: editDueDay ? parseInt(editDueDay, 10) : null,
      excludeFromNetWorth: editExcludeNetWorth,
    })

    setIsEditOpen(false)
  }

  const handleReconcile = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!actualBalanceStr.trim()) return

    let sign: '+' | '-' = '+'
    let amountMinor = 0

    if (adjustMode === 'add') {
      amountMinor = Math.abs(parseAmountToMinor(actualBalanceStr, account.currency))
      sign = '+'
    } else if (adjustMode === 'deduct') {
      amountMinor = Math.abs(parseAmountToMinor(actualBalanceStr, account.currency))
      sign = '-'
    } else {
      const targetMinor = parseAmountToMinor(actualBalanceStr, account.currency)
      const diffMinor = targetMinor - currentBalance
      sign = diffMinor > 0 ? '+' : '-'
      amountMinor = Math.abs(diffMinor)
    }

    if (amountMinor > 0) {
      const fxRes = await fxService.convert(
        amountMinor,
        account.currency,
        baseCurrency,
        todayStr,
      )
      if (fxRes.status === 'unavailable' || fxRes.baseAmountMinor === null || fxRes.rate === null) {
        toast.error(
          t('transactions.fxRateUnavailable', {
            from: account.currency,
            to: baseCurrency,
            defaultValue: `Exchange rate unavailable for ${account.currency} → ${baseCurrency}. Sync online or adjust rates before posting.`,
          }),
        )
        return
      }

      await transactionRepo.create({
        userId: account.userId,
        type: 'adjustment',
        accountId: account.id,
        toAccountId: null,
        amountMinor,
        toAmountMinor: null,
        baseAmountMinor: fxRes.baseAmountMinor,
        fxRate: fxRes.rate,
        occurredOn: todayStr,
        occurredTime: null,
        categoryId: null,
        payee:
          adjustMode === 'add'
            ? t('accounts.addedMoney', 'Added Money')
            : adjustMode === 'deduct'
              ? t('accounts.deductedMoney', 'Deducted Money')
              : t('transactions.reconciliationAdjustment', 'Balance Reconciliation'),
        note: reconcileNote.trim() || null,
        paymentMethod: null,
        adjustmentSign: sign,
        recurringRuleId: null,
        recurringOccurrenceDate: null,
        source: 'manual',
      })
    }

    if (adjustMode === 'set') {
      await accountRepo.markReconciled(account.id)
      toast.success(
        amountMinor === 0
          ? t('accounts.reconcileMatched', 'Balance matched — marked as reconciled')
          : t('accounts.reconcileSuccess', 'Balance reconciled'),
      )
    }

    setIsReconcileOpen(false)
    setActualBalanceStr('')
    setReconcileNote('')
  }

  const handleArchiveToggle = async () => {
    await accountRepo.archive(account.id, !account.archivedAt)
  }

  const handleDelete = async () => {
    const confirmed = await confirmDialog({
      title: t('accounts.deleteTitle', 'Delete Account'),
      message: t('accounts.deleteConfirm', 'Are you sure you want to delete this account?'),
      confirmLabel: t('common.delete', 'Delete'),
      variant: 'danger',
    })
    if (confirmed) {
      await accountRepo.delete(account.id)
      navigate('/accounts')
    }
  }

  return (
    <Page width="default" className="space-y-6 pb-20">
      {/* Header */}
      <PageHeader
        title={account.name}
        subtitle={
          <div className="flex items-center gap-2 mt-1">
            <span className="capitalize">{t(`account.kinds.${account.kind}`, account.kind.replace('_', ' '))}</span>
            <span>•</span>
            <span className="uppercase font-semibold">{account.currency}</span>
            {account.archivedAt && (
              <Badge variant="neutral" size="sm">
                Archived
              </Badge>
            )}
          </div>
        }
        backTo="/accounts"
        actions={
          <div className="flex items-center gap-2 flex-wrap">
            <Button
              variant="outline"
              size="sm"
              leftIcon={<Pencil size={15} />}
              onClick={openEditModal}
            >
              {t('common.edit', 'Edit')}
            </Button>
            {isInvestment && (
              <Button
                variant="outline"
                size="sm"
                leftIcon={<TrendingUp size={15} />}
                onClick={openValuationModal}
              >
                {t('accounts.updateCurrentValue', 'Update Current Value')}
              </Button>
            )}
            <Button
              variant="outline"
              size="sm"
              leftIcon={<SlidersHorizontal size={15} />}
              onClick={() => {
                setAdjustMode('set')
                setActualBalanceStr(minorToDecimalString(currentBalance, account.currency))
                setIsReconcileOpen(true)
              }}
            >
              {t('account.reconcile', 'Reconcile')}
            </Button>
            <Button
              variant="outline"
              size="sm"
              leftIcon={<Archive size={15} />}
              onClick={handleArchiveToggle}
            >
              {account.archivedAt ? 'Unarchive' : 'Archive'}
            </Button>
            <Button
              variant="ghost"
              size="sm"
              onClick={handleDelete}
              title={t('common.delete', 'Delete')}
            >
              <Trash2 size={16} className="text-danger" />
            </Button>
          </div>
        }
      />

      {/* Hero Balance & Details Card */}
      <Card variant="hero" className="p-6 sm:p-7 rounded-3xl relative overflow-hidden">
        <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-4">
          <div>
            <span className="text-xs font-semibold text-text-muted block">
              {isCreditCard
                ? t('accounts.outstandingUsed', 'Outstanding Balance (Used)')
                : t('accounts.currentBalance', 'Current Balance')}
            </span>
            <div className="mt-1">
              <Amount
                minor={isCreditCard && cardSummary ? cardSummary.owedMinor : currentBalance}
                currency={account.currency}
                tone={!isCreditCard && currentBalance < 0 ? 'expense' : 'neutral'}
                showSign={!isCreditCard && currentBalance < 0}
                size="display"
                className={cn(
                  'font-bold',
                  !isCreditCard && currentBalance < 0 ? 'text-expense' : 'text-text',
                )}
              />
            </div>
            {account.openingDate && (
              <span className="text-xs text-text-muted block mt-1">
                Opened {account.openingDate} · Opening:{' '}
                {formatMoney(account.openingBalanceMinor, account.currency, locale)}
              </span>
            )}
            {(() => {
              const formattedReconciled = formatLastReconciledDate(
                account.lastReconciledAt,
                locale,
              )
              const reconcileOverdue = isAccountReconcileOverdue(
                account,
                reconcileReminderDays,
              )
              return (
                <div
                  data-testid="account-last-reconciled"
                  className="flex flex-wrap items-center gap-2 mt-2 text-xs text-text-muted"
                >
                  {formattedReconciled ? (
                    <span className="inline-flex items-center gap-1.5">
                      <CheckCircle2
                        size={14}
                        className={reconcileOverdue ? 'text-warning shrink-0' : 'text-income shrink-0'}
                        aria-hidden="true"
                      />
                      <span>
                        {t('accounts.lastReconciledOn', {
                          date: formattedReconciled,
                          defaultValue: 'Last reconciled: {{date}}',
                        })}
                      </span>
                    </span>
                  ) : (
                    <span className="inline-flex items-center gap-1.5">
                      <Clock
                        size={14}
                        className={reconcileOverdue ? 'text-warning shrink-0' : 'text-text-muted shrink-0'}
                        aria-hidden="true"
                      />
                      <span>{t('accounts.neverReconciled', 'Not yet reconciled')}</span>
                    </span>
                  )}
                  {reconcileOverdue && (
                    <Badge variant="warning" size="sm">
                      {t('accounts.reconcileDue', 'Reconcile due')}
                    </Badge>
                  )}
                </div>
              )
            })()}
          </div>

          {/* Sparkline */}
          {sparklineData.length > 1 && !hideBalances && (
            <div className="w-full sm:w-44 pt-2">
              <span className="text-xs text-text-muted block mb-1">30-day balance trend</span>
              <Sparkline data={sparklineData} height={44} className="w-full" />
            </div>
          )}
        </div>

        {/* Credit Card / PayLater 2-Column Breakdown, Progress & Dates */}
        {isCreditCard && cardSummary && (
          <div className="mt-6 pt-5 border-t border-border/40 space-y-4">
            <div className="grid grid-cols-2 gap-4">
              <div>
                <span className="text-xs text-text-muted block">
                  {t('accounts.balancePayable', 'Balance Payable')}
                </span>
                <Amount
                  minor={cardSummary.payableMinor}
                  currency={account.currency}
                  tone={cardSummary.payableMinor > 0 ? 'expense' : 'neutral'}
                  showSign={false}
                  size="lg"
                  className="font-bold block mt-0.5"
                />
                {cardSummary.paymentDueDate && (
                  <span className="text-xs text-text-muted block mt-0.5">
                    {t('accounts.dueLabel', 'Due')}: {cardSummary.paymentDueDate}
                  </span>
                )}
              </div>
              <div>
                <span className="text-xs text-text-muted block">
                  {t('accounts.outstBalance', 'Outst. Balance')}
                </span>
                <Amount
                  minor={cardSummary.unbilledMinor}
                  currency={account.currency}
                  tone="neutral"
                  showSign={false}
                  size="lg"
                  className="font-bold block mt-0.5"
                />
              </div>
            </div>

            {cardSummary.creditLimitMinor !== null && (
              <>
                <ProgressBar
                  value={cardSummary.utilizationPercent ?? 0}
                  max={100}
                  tone={
                    (cardSummary.utilizationPercent ?? 0) > 80
                      ? 'danger'
                      : (cardSummary.utilizationPercent ?? 0) > 50
                      ? 'warning'
                      : 'primary'
                  }
                  showLabel={true}
                />
                <div className="flex items-center justify-between text-xs">
                  <span className="text-text-muted">
                    {t('accounts.limitLabel', 'Limit')}:{' '}
                    {formatMoney(cardSummary.creditLimitMinor, account.currency, locale)}
                  </span>
                  <span className="font-semibold text-text">
                    {t('accounts.availableCreditLabel', 'Available Credit')}:{' '}
                    {formatMoney(cardSummary.availableCreditMinor ?? 0, account.currency, locale)}
                  </span>
                </div>
              </>
            )}

            {(account.statementDay || account.dueDay) && (
              <div className="flex gap-4 pt-1 text-xs text-text-muted">
                {account.statementDay && <span>Statement day: {account.statementDay}</span>}
                {account.dueDay && <span>Payment due: {account.dueDay}</span>}
              </div>
            )}
          </div>
        )}

        {/* Investment Valuation Summary */}
        {isInvestment && invValuation && (
          <div className="mt-6 pt-5 border-t border-border/40 grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div>
              <span className="text-xs text-text-muted block">
                {t('accounts.investedCostBasis', 'Invested (Cost Basis)')}
              </span>
              <Amount
                minor={invValuation.investedMinor}
                currency={account.currency}
                tone="neutral"
                showSign={invValuation.investedMinor < 0}
                size="lg"
                className="font-bold block mt-0.5"
              />
            </div>
            <div>
              <span className="text-xs text-text-muted block">
                {t('accounts.currentMarketValue', 'Current Market Value')}
              </span>
              <Amount
                minor={invValuation.currentValueMinor}
                currency={account.currency}
                tone="neutral"
                showSign={invValuation.currentValueMinor < 0}
                size="lg"
                className="font-bold block mt-0.5"
              />
              {invValuation.valuedAt && (
                <span className="text-xs text-text-muted block mt-0.5">
                  {t('accounts.valuedOn', 'As of {{date}}', { date: invValuation.valuedAt })}
                </span>
              )}
            </div>
            <div>
              <span className="text-xs text-text-muted block">
                {t('accounts.unrealizedGainLoss', 'Unrealized Gain / Loss')}
              </span>
              <div className="flex items-baseline gap-1.5 mt-0.5">
                <Amount
                  minor={invValuation.gainLossMinor}
                  currency={account.currency}
                  tone={invValuation.gainLossMinor >= 0 ? 'income' : 'expense'}
                  showSign={true}
                  size="lg"
                  className="font-bold"
                />
                {invValuation.gainLossPercent !== null && (
                  <span
                    className={cn(
                      'text-xs font-semibold',
                      invValuation.gainLossMinor >= 0 ? 'text-income' : 'text-expense',
                    )}
                  >
                    ({invValuation.gainLossMinor >= 0 ? '+' : ''}
                    {invValuation.gainLossPercent}%)
                  </span>
                )}
              </div>
            </div>
          </div>
        )}
      </Card>

      {/* Transaction History */}
      <div className="space-y-4">
        <div className="flex items-center justify-between">
          <h3 className="text-base font-bold text-text">
            {t('transactions.title', 'Transactions')} ({transactions?.length ?? 0})
          </h3>
          <Button
            variant="primary"
            size="sm"
            leftIcon={<Plus size={16} />}
            onClick={() =>
              navigate(
                `/transactions/new?type=expense&accountId=${account.id}&returnTo=${encodeURIComponent(`/accounts/${account.id}`)}`,
              )
            }
          >
            {t('transactions.addTransaction', 'Add')}
          </Button>
        </div>

        {groupedByDay.length === 0 ? (
          <EmptyState
            icon={<Receipt size={28} />}
            title="No transactions recorded"
            description="Transactions linked to this account will show up here."
            actionLabel={t('transactions.addTransaction', 'Add Transaction')}
            onAction={() =>
              navigate(
                `/transactions/new?type=expense&accountId=${account.id}&returnTo=${encodeURIComponent(`/accounts/${account.id}`)}`,
              )
            }
          />
        ) : (
          <div className="space-y-4">
            {groupedByDay.map(({ date, items }) => (
              <Card key={date} className="p-0 overflow-hidden rounded-2xl border-border/60">
                <div className="px-4 py-2 bg-surface-elevated/90 border-b border-border/40 text-xs font-bold text-text">
                  {formatDayLabel(date, locale)}
                </div>
                <div className="divide-y divide-border/30 p-1">
                  {items.map((tx) => (
                    <TransactionRow
                      key={tx.id}
                      transaction={tx}
                      category={tx.categoryId ? categoryMap.get(tx.categoryId) : undefined}
                      account={accountMap.get(tx.accountId) ?? account}
                      toAccount={tx.toAccountId ? accountMap.get(tx.toAccountId) : undefined}
                      hasReceipt={receiptTxIds.has(tx.id)}
                      perspectiveAccountId={account.id}
                    />
                  ))}
                </div>
              </Card>
            ))}
          </div>
        )}
      </div>

      {/* Reconcile / Adjust Balance Modal */}
      <Modal
        isOpen={isReconcileOpen}
        onClose={() => setIsReconcileOpen(false)}
        title={t('accounts.adjustBalanceTitle', 'Adjust / Reconcile Balance')}
      >
        <form onSubmit={handleReconcile} className="space-y-4 py-1">
          <div className="grid grid-cols-3 gap-1.5 rounded-xl border border-border bg-surface p-1">
            {([
              { id: 'set', label: t('accounts.modeSetActual', 'Set Balance') },
              { id: 'add', label: t('accounts.modeAddMoney', '+ Add') },
              { id: 'deduct', label: t('accounts.modeDeductMoney', '- Deduct') },
            ] as const).map((m) => (
              <button
                key={m.id}
                type="button"
                onClick={() => {
                  setAdjustMode(m.id)
                  setActualBalanceStr(
                    m.id === 'set'
                      ? minorToDecimalString(currentBalance, account.currency)
                      : '',
                  )
                }}
                className={cn(
                  'rounded-lg py-1.5 text-xs font-semibold transition-colors',
                  adjustMode === m.id
                    ? 'bg-primary text-primary-foreground'
                    : 'text-text-muted hover:text-text',
                )}
              >
                {m.label}
              </button>
            ))}
          </div>

          <p className="text-xs text-text-muted">
            {adjustMode === 'add'
              ? t('accounts.addBalanceDesc', 'Add money directly to this account balance.')
              : adjustMode === 'deduct'
                ? t('accounts.deductBalanceDesc', 'Deduct money directly from this account balance.')
                : t(
                    'accounts.reconcileDesc',
                    'Enter your actual current statement balance. Sanchay will record an automatic adjustment transaction for the difference.',
                  )}
          </p>

          {adjustMode === 'set' &&
            actualBalanceStr.trim() !== '' &&
            parseAmountToMinor(actualBalanceStr, account.currency) === currentBalance && (
              <p
                data-testid="reconcile-match-hint"
                className="flex items-center gap-1.5 rounded-xl border border-income/30 bg-income/10 px-3 py-2 text-xs text-text"
              >
                <CheckCircle2 size={14} className="text-income shrink-0" aria-hidden="true" />
                <span>
                  {t(
                    'accounts.reconcileMatchHint',
                    'Balance already matches. Pressing Reconcile will update the last reconciled date with no adjustment entry.',
                  )}
                </span>
              </p>
            )}

          <Input
            type="text"
            inputMode="decimal"
            label={
              adjustMode === 'add'
                ? t('accounts.amountToAdd', 'Amount to Add')
                : adjustMode === 'deduct'
                  ? t('accounts.amountToDeduct', 'Amount to Deduct')
                  : t('accounts.actualBalance', 'Actual Statement Balance')
            }
            placeholder="0.00"
            value={actualBalanceStr}
            onChange={(e) => setActualBalanceStr(e.target.value)}
            required
          />

          <Input
            label={t('common.note', 'Note (Optional)')}
            placeholder="e.g. Wallet top-up or statement check"
            value={reconcileNote}
            onChange={(e) => setReconcileNote(e.target.value)}
          />

          <div className="flex items-center gap-3 pt-3 border-t border-border">
            <Button
              type="button"
              variant="outline"
              className="flex-1"
              onClick={() => setIsReconcileOpen(false)}
            >
              {t('common.cancel', 'Cancel')}
            </Button>
            <Button type="submit" variant="primary" className="flex-1">
              {adjustMode === 'add'
                ? t('accounts.addAction', 'Add Money')
                : adjustMode === 'deduct'
                  ? t('accounts.deductAction', 'Deduct Money')
                  : t('accounts.reconcile', 'Reconcile')}
            </Button>
          </div>
        </form>
      </Modal>

      {/* Edit Account Modal */}
      <Modal
        isOpen={isEditOpen}
        onClose={() => setIsEditOpen(false)}
        title={t('accounts.editAccount', 'Edit Account')}
      >
        <form onSubmit={handleEditSave} className="space-y-4 py-1">
          <Input
            label={t('accounts.accountName', 'Account Name')}
            value={editName}
            onChange={(e) => setEditName(e.target.value)}
            required
          />

          {!isCreditCard && (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <Select
                label={t('accounts.accountKind', 'Account Type')}
                value={editKind}
                onChange={(e) => setEditKind(e.target.value as AccountKind)}
                options={[
                  { value: 'bank', label: t('account.kinds.bank', 'Bank Account') },
                  { value: 'cash', label: t('account.kinds.cash', 'Cash in Hand') },
                  { value: 'wallet', label: t('account.kinds.wallet', 'Digital Wallet') },
                  { value: 'savings', label: t('account.kinds.savings', 'Savings') },
                  { value: 'investment', label: t('account.kinds.investment', 'Investment') },
                  { value: 'loan', label: t('account.kinds.loan', 'Loan / Debt') },
                  { value: 'other_asset', label: t('account.kinds.other_asset', 'Other Asset') },
                  { value: 'other_liability', label: t('account.kinds.other_liability', 'Other Liability') },
                ]}
              />
              <Input
                type="text"
                inputMode="decimal"
                label={t('account.openingBalance', 'Opening Balance')}
                value={editOpeningBalanceStr}
                onChange={(e) => setEditOpeningBalanceStr(e.target.value)}
              />
              <Input
                type="date"
                label={t('account.openingDate', 'Opening Date')}
                value={editOpeningDate}
                onChange={(e) => setEditOpeningDate(e.target.value)}
              />
            </div>
          )}

          {isCreditCard && (
            <div className="p-3 bg-surface-overlay/50 rounded-xl space-y-3 border border-border/40">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <Input
                    type="text"
                    inputMode="decimal"
                    label={t('accounts.billedAmountLabel', 'Billed Amount (Payable / Dues)')}
                    value={editBilledStr}
                    onChange={(e) => setEditBilledStr(e.target.value)}
                  />
                  <p className="text-xs text-text-muted mt-1 leading-snug">
                    {t('accounts.billedAmountHint', 'Already billed statement due, not yet paid')}
                  </p>
                </div>
                <div>
                  <Input
                    type="text"
                    inputMode="decimal"
                    label={t('accounts.unbilledAmountLabel', 'Unbilled Amount (Outstanding)')}
                    value={editUnbilledStr}
                    onChange={(e) => setEditUnbilledStr(e.target.value)}
                  />
                  <p className="text-xs text-text-muted mt-1 leading-snug">
                    {t('accounts.unbilledAmountHint', 'Current-cycle spends not yet billed')}
                  </p>
                </div>
              </div>
              <Input
                type="text"
                inputMode="decimal"
                label={t('accounts.creditLimit', 'Credit Limit')}
                placeholder="e.g. 100000"
                value={editCreditLimitStr}
                onChange={(e) => setEditCreditLimitStr(e.target.value)}
              />
              <div className="grid grid-cols-2 gap-3">
                <Input
                  type="number"
                  min="1"
                  max="31"
                  label={t('accounts.statementDay', 'Statement Day (1–31)')}
                  value={editStatementDay}
                  onChange={(e) => setEditStatementDay(e.target.value)}
                />
                <Input
                  type="number"
                  min="1"
                  max="31"
                  label={t('accounts.paymentDueDay', 'Due Day (1–31)')}
                  value={editDueDay}
                  onChange={(e) => setEditDueDay(e.target.value)}
                />
              </div>
            </div>
          )}

          <div className="flex items-center gap-2 pt-1">
            <input
              type="checkbox"
              id="editExcludeNetWorth"
              checked={editExcludeNetWorth}
              onChange={(e) => setEditExcludeNetWorth(e.target.checked)}
              className="w-4 h-4 rounded border-border text-primary focus:ring-primary"
            />
            <label htmlFor="editExcludeNetWorth" className="text-xs font-medium text-text cursor-pointer">
              {t('account.excludeFromNetWorth', 'Exclude from net worth')}
            </label>
          </div>

          <div className="flex items-center gap-3 pt-3 border-t border-border">
            <Button
              type="button"
              variant="outline"
              className="flex-1"
              onClick={() => setIsEditOpen(false)}
            >
              {t('common.cancel', 'Cancel')}
            </Button>
            <Button type="submit" variant="primary" className="flex-1">
              {t('common.save', 'Save')}
            </Button>
          </div>
        </form>
      </Modal>

      {/* Update Investment Valuation Modal */}
      <Modal
        isOpen={isValuationOpen}
        onClose={() => setIsValuationOpen(false)}
        title={t('accounts.updateCurrentValue', 'Update Current Value')}
        size="sm"
      >
        <form onSubmit={handleSaveValuation} className="space-y-4">
          <Input
            type="text"
            inputMode="decimal"
            label={`${t('accounts.currentMarketValue', 'Current Market Value')} (${account.currency})`}
            value={valuationAmountStr}
            onChange={(e) => setValuationAmountStr(e.target.value)}
            required
          />
          <Input
            type="date"
            label={t('accounts.valuationDate', 'Valuation Date')}
            value={valuationDateStr}
            onChange={(e) => setValuationDateStr(e.target.value)}
          />
          <div className="flex items-center gap-3 pt-2 border-t border-border">
            <Button
              type="button"
              variant="outline"
              className="flex-1"
              onClick={() => setIsValuationOpen(false)}
            >
              {t('common.cancel', 'Cancel')}
            </Button>
            <Button type="submit" variant="primary" className="flex-1">
              {t('common.save', 'Save')}
            </Button>
          </div>
        </form>
      </Modal>
    </Page>
  )
}
