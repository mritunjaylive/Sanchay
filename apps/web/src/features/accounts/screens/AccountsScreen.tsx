import React, { useState, useMemo } from 'react'
import { useNavigate } from 'react-router-dom'
import { useLiveQuery } from 'dexie-react-hooks'
import { useTranslation } from 'react-i18next'
import { db } from '../../../db/db'
import { accountRepo } from '../../../db/repositories/accountRepo'
import { transactionRepo } from '../../../db/repositories/transactionRepo'
import { fxService } from '../../fx/services/fxService'
import { useAuthStore } from '../../auth/stores/authStore'
import { useSettingsStore } from '../../settings/stores/settingsStore'
import { accountBalance, netWorth } from '../../../domain/balance'
import { todayLocal } from '../../../domain/dates'
import {
  getCardStatementDates,
  getCreditCardSummary,
  UNBILLED_OPENING_NOTE,
} from '../../../domain/creditCards'
import { useFxRatesMap } from '../../fx/hooks/useFxRatesMap'
import { formatMoney, parseAmountToMinor } from '../../../lib/money'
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
  Landmark,
  Banknote,
  Smartphone,
  CreditCard as CreditCardIcon,
  Building,
  PiggyBank,
  EyeOff,
  Archive,
  Wifi,
  Wallet,
  Pencil,
} from 'lucide-react'
import { ASSET_KINDS, LIABILITY_KINDS, type Account, type AccountKind } from '@sanchay/shared'
import { cn } from '../../../lib/cn'

export default function AccountsScreen() {
  const { t } = useTranslation()
  const navigate = useNavigate()
  const user = useAuthStore((s) => s.session?.user)
  const { hideBalances, baseCurrency, locale } = useSettingsStore()

  const [showArchived, setShowArchived] = useState(false)
  const [isModalOpen, setIsModalOpen] = useState(false)
  const [editingAccount, setEditingAccount] = useState<Account | null>(null)

  // Form state
  const [name, setName] = useState('')
  const [kind, setKind] = useState<AccountKind>('bank')
  const [currency, setCurrency] = useState(baseCurrency)
  const [openingBalanceStr, setOpeningBalanceStr] = useState('0')
  const [currentDueStr, setCurrentDueStr] = useState('0')
  const [formError, setFormError] = useState<string | null>(null)
  const [excludeFromNetWorth, setExcludeFromNetWorth] = useState(false)
  const [creditLimitStr, setCreditLimitStr] = useState('')
  const [statementDay, setStatementDay] = useState('')
  const [paymentDueDay, setPaymentDueDay] = useState('')

  const accounts = useLiveQuery(() => db.accounts.orderBy('sortOrder').toArray(), [])
  const transactions = useLiveQuery(() => db.transactions.filter((tx) => !tx.deletedAt).toArray(), [])
  const { convertToSync } = useFxRatesMap()

  const isLoading = accounts === undefined || transactions === undefined

  const filteredAccounts = useMemo(() => {
    return (accounts ?? []).filter((a: Account) => {
      if (a.deletedAt) return false
      if (!showArchived && a.archivedAt) return false
      return true
    })
  }, [accounts, showArchived])

  const assetAccounts = useMemo(
    () => filteredAccounts.filter((a: Account) => ASSET_KINDS.includes(a.kind as AccountKind)),
    [filteredAccounts],
  )

  const liabilityAccounts = useMemo(
    () => filteredAccounts.filter((a: Account) => LIABILITY_KINDS.includes(a.kind as AccountKind)),
    [filteredAccounts],
  )

  // Calculate totals in baseCurrency (excluding archived & excludeFromNetWorth accounts)
  const { assets: totalAssetsMinor, liabilities: totalLiabilitiesMinor, netWorth: netWorthMinor } = useMemo(() => {
    if (!transactions) return { assets: 0, liabilities: 0, netWorth: 0 }
    return netWorth(filteredAccounts, transactions, (minor, curr) => convertToSync(minor, curr, baseCurrency))
  }, [filteredAccounts, transactions, convertToSync, baseCurrency])

  // Aggregate credit metrics & asset kind mix for desktop overview rail
  const creditOverview = useMemo(() => {
    const creditAccounts = filteredAccounts.filter(
      (a) => a.kind === 'credit_card' || a.kind === 'pay_later',
    )
    if (creditAccounts.length === 0 || !transactions) return null
    let totalLimitBase = 0
    let totalUsedBase = 0
    let totalBilledBase = 0
    for (const acc of creditAccounts) {
      const summary = getCreditCardSummary(acc, transactions)
      totalUsedBase += convertToSync(summary.owedMinor, acc.currency, baseCurrency)
      totalBilledBase += convertToSync(summary.statementAmountDueMinor, acc.currency, baseCurrency)
      if (summary.creditLimitMinor) {
        totalLimitBase += convertToSync(summary.creditLimitMinor, acc.currency, baseCurrency)
      }
    }
    const utilPercent =
      totalLimitBase > 0 ? Math.min(100, Math.round((totalUsedBase / totalLimitBase) * 1000) / 10) : 0
    return {
      count: creditAccounts.length,
      totalLimitBase,
      totalUsedBase,
      totalBilledBase,
      totalUnbilledBase: Math.max(0, totalUsedBase - totalBilledBase),
      utilPercent,
    }
  }, [filteredAccounts, transactions, convertToSync, baseCurrency])

  const openEditModal = (acc: Account) => {
    setEditingAccount(acc)
    setName(acc.name)
    setKind(acc.kind as AccountKind)
    setCurrency(acc.currency)
    setOpeningBalanceStr(String(Math.abs(acc.openingBalanceMinor) / 100))
    setCurrentDueStr('0')
    setFormError(null)
    setExcludeFromNetWorth(acc.excludeFromNetWorth)
    setCreditLimitStr(acc.creditLimitMinor ? String(acc.creditLimitMinor / 100) : '')
    setStatementDay(acc.statementDay ? String(acc.statementDay) : '')
    setPaymentDueDay(acc.dueDay ? String(acc.dueDay) : '')
    setIsModalOpen(true)
  }

  const openCreateModal = () => {
    setEditingAccount(null)
    setName('')
    setKind('bank')
    setCurrency(baseCurrency)
    setOpeningBalanceStr('0')
    setCurrentDueStr('0')
    setFormError(null)
    setExcludeFromNetWorth(false)
    setCreditLimitStr('')
    setStatementDay('')
    setPaymentDueDay('')
    setIsModalOpen(true)
  }

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!user || !name.trim()) return
    setFormError(null)

    const isCreditLine = kind === 'credit_card' || kind === 'pay_later'
    const isLiability = LIABILITY_KINDS.includes(kind)
    const creditLimitMinor = creditLimitStr ? parseAmountToMinor(creditLimitStr, currency) : null
    const parsedStatementDay = statementDay ? parseInt(statementDay, 10) : null
    const parsedDueDay = paymentDueDay ? parseInt(paymentDueDay, 10) : null

    if (editingAccount) {
      await accountRepo.update(editingAccount.id, {
        name: name.trim(),
        kind,
        currency,
        excludeFromNetWorth,
        creditLimitMinor,
        statementDay: parsedStatementDay,
        dueDay: parsedDueDay,
      })
    } else {
      const todayStr = todayLocal()
      if (isCreditLine) {
        const billedMinor = Math.max(0, Math.abs(parseAmountToMinor(currentDueStr || '0', currency)))
        const hasTotalStr = openingBalanceStr.trim() !== ''
        const totalOutstandingMinor = hasTotalStr
          ? Math.max(0, Math.abs(parseAmountToMinor(openingBalanceStr, currency)))
          : billedMinor

        if (hasTotalStr && billedMinor > totalOutstandingMinor) {
          setFormError(
            t(
              'accounts.dueExceedsOutstanding',
              'Current due cannot exceed your total outstanding balance.',
            ),
          )
          return
        }

        const unbilledMinor = Math.max(0, totalOutstandingMinor - billedMinor)
        const openingDate =
          parsedStatementDay && parsedDueDay
            ? getCardStatementDates(
                { statementDay: parsedStatementDay, dueDay: parsedDueDay } as Account,
                todayStr,
              )?.lastStatementDate ?? todayStr
            : todayStr

        const createdAccount = await accountRepo.create({
          userId: user.id,
          name: name.trim(),
          kind,
          currency,
          openingBalanceMinor: -billedMinor,
          openingDate,
          creditLimitMinor,
          statementDay: parsedStatementDay,
          dueDay: parsedDueDay,
          excludeFromNetWorth,
          icon: null,
          color: null,
          sortOrder: accounts?.length ?? 0,
          archivedAt: null,
          note: null,
        })

        if (unbilledMinor > 0) {
          const { baseAmountMinor, rateUsed } = await fxService.convert(
            unbilledMinor,
            currency,
            baseCurrency,
            todayStr,
          )
          await transactionRepo.create({
            userId: user.id,
            type: 'adjustment',
            accountId: createdAccount.id,
            toAccountId: null,
            amountMinor: unbilledMinor,
            toAmountMinor: null,
            baseAmountMinor,
            fxRate: rateUsed,
            occurredOn: todayStr,
            occurredTime: null,
            categoryId: null,
            payee: 'Opening Unbilled Balance',
            note: UNBILLED_OPENING_NOTE,
            paymentMethod: null,
            recurringRuleId: null,
            recurringOccurrenceDate: null,
            adjustmentSign: '-',
            source: 'manual',
            tagIds: [],
          })
        }
      } else {
        const openingMinor = parseAmountToMinor(openingBalanceStr || '0', currency)
        const signedOpeningMinor = isLiability ? -Math.abs(openingMinor) : openingMinor
        await accountRepo.create({
          userId: user.id,
          name: name.trim(),
          kind,
          currency,
          openingBalanceMinor: signedOpeningMinor,
          openingDate: todayStr,
          creditLimitMinor,
          statementDay: parsedStatementDay,
          dueDay: parsedDueDay,
          excludeFromNetWorth,
          icon: null,
          color: null,
          sortOrder: accounts?.length ?? 0,
          archivedAt: null,
          note: null,
        })
      }
    }

    setIsModalOpen(false)
  }

  const groupedLedger = useMemo(() => {
    const defs: Array<{
      id: string
      title: string
      kinds: AccountKind[]
      isLiability?: boolean
      isCreditTwoCol?: boolean
    }> = [
      { id: 'cash', title: t('accounts.groupCash', 'Cash'), kinds: ['cash'] },
      { id: 'bank', title: t('accounts.groupBank', 'Bank Accounts'), kinds: ['bank'] },
      {
        id: 'card',
        title: t('accounts.groupCard', 'Card'),
        kinds: ['credit_card'],
        isLiability: true,
        isCreditTwoCol: true,
      },
      {
        id: 'pay_later',
        title: t('accounts.groupPayLater', 'PayLater'),
        kinds: ['pay_later'],
        isLiability: true,
        isCreditTwoCol: true,
      },
      {
        id: 'investments',
        title: t('accounts.groupInvestments', 'Investments & Savings'),
        kinds: ['investment', 'savings'],
      },
      { id: 'wallet', title: t('accounts.groupWallets', 'Wallets / Prepaid'), kinds: ['wallet'] },
      {
        id: 'debt',
        title: t('accounts.groupDebt', 'Loans & Other Debt'),
        kinds: ['loan', 'other_liability'],
        isLiability: true,
      },
    ]

    return defs
      .map((def) => {
        const items = filteredAccounts.filter((a) => def.kinds.includes(a.kind as AccountKind))
        let subtotalBase = 0
        for (const acc of items) {
          const bal = transactions ? accountBalance(acc, transactions) : acc.openingBalanceMinor
          const conv = convertToSync(bal, acc.currency, baseCurrency)
          subtotalBase += def.isLiability ? Math.abs(Math.min(0, conv)) : conv
        }
        return { ...def, items, subtotalBase }
      })
      .filter((g) => g.items.length > 0)
  }, [filteredAccounts, transactions, convertToSync, baseCurrency, t])

  const renderLedgerRow = (account: Account, isCreditTwoCol?: boolean) => {
    const currentBalance = transactions ? accountBalance(account, transactions) : account.openingBalanceMinor

    if (isCreditTwoCol) {
      const summary = transactions ? getCreditCardSummary(account, transactions) : null
      const creditLimit = account.creditLimitMinor ?? 0
      const utilization = summary?.utilizationPercent ?? 0
      const owedMinor = summary?.owedMinor ?? (currentBalance < 0 ? Math.abs(currentBalance) : 0)
      const billedDueMinor = summary?.statementAmountDueMinor ?? owedMinor

      return (
        <div
          key={account.id}
          onClick={() => navigate(`/accounts/${account.id}`)}
          role="button"
          tabIndex={0}
          onKeyDown={(e) => {
            if (e.key === 'Enter' || e.key === ' ') {
              e.preventDefault()
              navigate(`/accounts/${account.id}`)
            }
          }}
          className="cursor-pointer px-3.5 py-2.5 hover:bg-surface-overlay/70 transition-colors space-y-1.5"
        >
          <div className="grid grid-cols-[minmax(0,1fr)_96px_96px] sm:grid-cols-[minmax(0,1fr)_116px_116px] items-center gap-2">
            <div className="min-w-0 flex items-center gap-2">
              <div className="w-7 h-7 rounded-md bg-surface-overlay border border-border/70 text-text flex items-center justify-center shrink-0">
                <CreditCardIcon size={14} />
              </div>
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-1.5">
                  <span className="font-semibold text-sm text-text truncate">{account.name}</span>
                  {account.excludeFromNetWorth && <EyeOff size={11} className="text-text-muted shrink-0" />}
                  {account.archivedAt && <Archive size={11} className="text-text-muted shrink-0" />}
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation()
                      openEditModal(account)
                    }}
                    className="p-1 text-text-muted hover:text-primary shrink-0"
                    aria-label={t('accounts.editAccount', 'Edit Account')}
                    title={t('accounts.editAccount', 'Edit Account')}
                  >
                    <Pencil size={12} />
                  </button>
                </div>
                {summary?.paymentDueDate && (
                  <span className="text-[10px] text-text-muted block">
                    {t('accounts.dueLabel', 'Due')}: {summary.paymentDueDate}
                  </span>
                )}
              </div>
            </div>

            <div className="text-right font-mono text-xs sm:text-sm tabular-nums text-text">
              {billedDueMinor > 0 ? (
                <Amount
                  minor={billedDueMinor}
                  currency={account.currency}
                  tone="neutral"
                  showSign={false}
                  className="font-semibold text-rose-500"
                />
              ) : (
                <span className="text-text-muted">-</span>
              )}
            </div>

            <div className="text-right font-mono text-xs sm:text-sm tabular-nums text-text">
              <Amount
                minor={owedMinor}
                currency={account.currency}
                tone="neutral"
                showSign={false}
                className="font-bold text-text"
              />
            </div>
          </div>

          {creditLimit > 0 && (
            <div className="pl-9 flex items-center gap-2">
              <div className="flex-1 h-1 bg-surface-overlay rounded-full overflow-hidden">
                <div
                  className={cn(
                    'h-full rounded-full',
                    utilization > 80 ? 'bg-danger' : utilization > 50 ? 'bg-amber-400' : 'bg-success',
                  )}
                  style={{ width: `${Math.min(100, utilization)}%` }}
                />
              </div>
              <span className="text-[10px] text-text-muted tabular-nums shrink-0">
                {t('accounts.limitLabel', 'Limit')}: {formatMoney(creditLimit, account.currency, locale)}
              </span>
            </div>
          )}
        </div>
      )
    }

    return (
      <div
        key={account.id}
        onClick={() => navigate(`/accounts/${account.id}`)}
        role="button"
        tabIndex={0}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault()
            navigate(`/accounts/${account.id}`)
          }
        }}
        className="cursor-pointer px-3.5 py-2.5 hover:bg-surface-overlay/70 transition-colors flex items-center justify-between gap-3"
      >
        <div className="flex items-center gap-2.5 min-w-0 flex-1">
          <div className="w-7 h-7 rounded-md bg-surface-overlay border border-border/70 text-text flex items-center justify-center shrink-0">
            {renderIcon(account.kind as AccountKind)}
          </div>
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-1.5">
              <span className="font-semibold text-sm text-text truncate">{account.name}</span>
              {account.currency !== baseCurrency && (
                <span className="text-[10px] font-mono uppercase px-1 rounded bg-surface-overlay text-text-muted">
                  {account.currency}
                </span>
              )}
              {account.excludeFromNetWorth && <EyeOff size={11} className="text-text-muted shrink-0" />}
              {account.archivedAt && <Archive size={11} className="text-text-muted shrink-0" />}
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation()
                  openEditModal(account)
                }}
                className="p-1 text-text-muted hover:text-primary shrink-0"
                aria-label={t('accounts.editAccount', 'Edit Account')}
                title={t('accounts.editAccount', 'Edit Account')}
              >
                <Pencil size={12} />
              </button>
            </div>
          </div>
        </div>

        <Amount
          minor={currentBalance}
          currency={account.currency}
          tone={currentBalance < 0 ? 'danger' : 'neutral'}
          showSign={false}
          className="text-sm font-bold text-text shrink-0"
        />
      </div>
    )
  }

  const renderIcon = (k: AccountKind) => {
    switch (k) {
      case 'bank': return <Landmark size={20} />
      case 'cash': return <Banknote size={20} />
      case 'wallet': return <Smartphone size={20} />
      case 'savings': return <PiggyBank size={20} />
      case 'credit_card':
      case 'pay_later':
        return <CreditCardIcon size={20} />
      case 'loan': return <Building size={20} />
      default: return <Landmark size={20} />
    }
  }

  const renderAccountCard = (account: Account) => {
    const currentBalance = transactions ? accountBalance(account, transactions) : account.openingBalanceMinor
    const isCreditLine = account.kind === 'credit_card' || account.kind === 'pay_later'

    // Credit Card / PayLater physical-card layout
    if (isCreditLine) {
      const summary = transactions ? getCreditCardSummary(account, transactions) : null
      const creditLimit = account.creditLimitMinor ?? 0
      const utilization = summary?.utilizationPercent ?? 0
      const owedMinor = summary?.owedMinor ?? (currentBalance < 0 ? Math.abs(currentBalance) : 0)
      const billedDueMinor = summary?.statementAmountDueMinor ?? owedMinor

      return (
        <button
          key={account.id}
          type="button"
          onClick={() => navigate(`/accounts/${account.id}`)}
          className={cn(
            'group relative overflow-hidden rounded-xl p-4 cursor-pointer transition-colors duration-150 text-left w-full',
            'bg-zinc-900 dark:bg-zinc-950 text-white hover:border-primary/60',
            'border border-zinc-800 active:scale-[0.99] flex flex-col justify-between min-h-[152px]',
          )}
        >
          {/* Card Top: Chip & Type */}
          <div className="flex items-start justify-between">
            <div className="flex items-center gap-2">
              <div className="w-7 h-5 rounded-sm bg-zinc-700 border border-zinc-600 flex items-center justify-center">
                <div className="w-3.5 h-2.5 border border-zinc-400/50 rounded-xs" />
              </div>
              <Wifi size={15} className="text-zinc-400 rotate-90" />
            </div>

            <div className="flex items-center gap-1.5">
              {account.excludeFromNetWorth && (
                <span className="p-1 rounded bg-black/30 text-slate-300 text-[10px]">
                  <EyeOff size={12} />
                </span>
              )}
              {account.archivedAt && (
                <span className="p-1 rounded bg-black/30 text-slate-300 text-[10px]">
                  <Archive size={12} />
                </span>
              )}
              <span className="text-xs uppercase font-extrabold tracking-widest text-slate-300">
                {account.currency}
              </span>
            </div>
          </div>

          {/* Card Middle: Name */}
          <div className="py-2">
            <h4 className="font-bold text-sm tracking-wide text-white truncate drop-shadow-xs">
              {account.name}
            </h4>
            <span className="text-[11px] text-slate-400 uppercase tracking-wider block mt-0.5">
              {account.dueDay
                ? `${t('accounts.dueDayShort', 'Due Day')}: ${account.dueDay}`
                : account.kind === 'pay_later'
                ? t('account.kinds.pay_later', 'PayLater')
                : t('account.kinds.credit_card', 'Credit Card')}
            </span>
          </div>

          {/* Card Bottom: 2-Column Dues vs Outstanding Balance & Utilization */}
          <div className="space-y-2 pt-2 border-t border-slate-700/60">
            <div className="grid grid-cols-2 gap-3">
              <div>
                <span className="text-[10px] text-slate-400 block">
                  {t('accounts.duesBilled', 'Dues (Billed)')}
                </span>
                <Amount
                  minor={billedDueMinor}
                  currency={account.currency}
                  tone="neutral"
                  showSign={false}
                  className="text-sm font-bold text-white block mt-0.5"
                />
                {summary?.paymentDueDate && (
                  <span className="text-[10px] text-slate-400 block">
                    {t('accounts.dueLabel', 'Due')}: {summary.paymentDueDate}
                  </span>
                )}
              </div>
              <div className="text-right">
                <span className="text-[10px] text-slate-400 block">
                  {t('accounts.outstandingUsed', 'Outstanding Balance')}
                </span>
                <Amount
                  minor={owedMinor}
                  currency={account.currency}
                  tone="neutral"
                  showSign={false}
                  className="text-base font-extrabold text-white block mt-0.5"
                />
              </div>
            </div>

            {creditLimit > 0 && (
              <div className="space-y-1">
                <div className="w-full h-1.5 bg-slate-700/80 rounded-full overflow-hidden">
                  <div
                    className={cn(
                      'h-full rounded-full transition-all duration-300',
                      utilization > 80 ? 'bg-danger' : utilization > 50 ? 'bg-amber-400' : 'bg-success',
                    )}
                    style={{ width: `${Math.min(100, utilization)}%` }}
                  />
                </div>
                <div className="flex justify-between text-[10px] text-slate-400">
                  <span>
                    {t('accounts.limitLabel', 'Limit')}: {formatMoney(creditLimit, account.currency, locale)}
                  </span>
                  <span>
                    {t('accounts.availableCreditLabel', 'Available')}:{' '}
                    {formatMoney(summary?.availableCreditMinor ?? Math.max(0, creditLimit - owedMinor), account.currency, locale)}
                  </span>
                </div>
              </div>
            )}
          </div>
        </button>
      )
    }

    // Standard Clean Asset / Liability Card (Monochrome Precision)
    return (
      <Card
        key={account.id}
        onClick={() => navigate(`/accounts/${account.id}`)}
        className="cursor-pointer hover:border-primary/60 transition-colors active:scale-[0.99] p-4 flex flex-col justify-between min-h-[120px] rounded-xl"
      >
        <div className="flex items-start justify-between">
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-lg bg-surface-overlay border border-border text-text flex items-center justify-center shrink-0">
              {renderIcon(account.kind as AccountKind)}
            </div>
            <div>
              <h4 className="font-semibold text-text text-sm truncate max-w-[170px]">{account.name}</h4>
              <span className="text-[11px] text-text-muted capitalize block mt-0.5">
                {t(`account.kinds.${account.kind}`, account.kind.replace('_', ' '))}
              </span>
            </div>
          </div>
          <div className="flex items-center gap-1.5">
            {account.excludeFromNetWorth && (
              <Badge variant="neutral" size="sm" title={t('account.excludeFromNetWorth')}>
                <EyeOff size={11} />
              </Badge>
            )}
            {account.archivedAt && (
              <Badge variant="neutral" size="sm">
                <Archive size={11} />
              </Badge>
            )}
          </div>
        </div>

        <div className="mt-4 pt-3 border-t border-border/50 flex justify-between items-baseline">
          <span className="text-xs text-text-muted">{t('accounts.currentBalance', 'Balance')}</span>
          <Amount
            minor={currentBalance}
            currency={account.currency}
            tone={currentBalance < 0 ? 'danger' : 'neutral'}
            showSign={false}
            className="text-base font-bold text-text"
          />
        </div>
      </Card>
    )
  }

  if (isLoading) {
    return (
      <Page width="default" className="space-y-6">
        <div className="flex items-center justify-between">
          <div className="h-8 w-32 bg-surface-elevated animate-pulse rounded-lg" />
          <div className="h-9 w-28 bg-surface-elevated animate-pulse rounded-xl" />
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
          <SkeletonCard className="h-36" />
          <SkeletonCard className="h-36" />
          <SkeletonCard className="h-36" />
        </div>
      </Page>
    )
  }

  return (
    <Page width="wide" className="space-y-5 pb-16">
      {/* Header */}
      <PageHeader
        title={t('accounts.title', 'Accounts')}
        subtitle={t('accounts.subtitle', 'Manage all your bank accounts, cash wallets, cards, and debt')}
        actions={
          <div className="flex items-center gap-2">
            <Button
              variant="outline"
              size="sm"
              onClick={() => setShowArchived(!showArchived)}
            >
              {showArchived ? t('accounts.hideArchived', 'Hide Archived') : t('accounts.showArchived', 'Show Archived')}
            </Button>
            <Button variant="primary" size="sm" leftIcon={<Plus size={15} />} onClick={openCreateModal}>
              {t('accounts.newAccount', 'New Account')}
            </Button>
          </div>
        }
      />

      {/* Pinned 3-Column Assets | Liabilities | Total Strip */}
      <Card className="p-0 overflow-hidden sticky top-0 z-20 shadow-xs">
        <div className="grid grid-cols-3 divide-x divide-border/60 text-center">
          <div className="px-2 py-2.5 sm:px-4">
            <span className="text-[11px] font-medium text-text-muted block">
              {t('accounts.assetsShort', 'Assets')}
            </span>
            <Amount
              minor={totalAssetsMinor}
              currency={baseCurrency}
              tone="neutral"
              showSign={false}
              className="text-xs sm:text-base font-bold text-blue-500 block mt-0.5 tabular-nums"
            />
          </div>
          <div className="px-2 py-2.5 sm:px-4">
            <span className="text-[11px] font-medium text-text-muted block">
              {t('accounts.liabilitiesShort', 'Liabilities')}
            </span>
            <Amount
              minor={totalLiabilitiesMinor}
              currency={baseCurrency}
              tone="neutral"
              showSign={false}
              className="text-xs sm:text-base font-bold text-rose-500 block mt-0.5 tabular-nums"
            />
          </div>
          <div className="px-2 py-2.5 sm:px-4">
            <span className="text-[11px] font-medium text-text-muted block">
              {t('accounts.totalShort', 'Total')}
            </span>
            <Amount
              minor={netWorthMinor}
              currency={baseCurrency}
              tone="neutral"
              showSign={false}
              className="text-xs sm:text-base font-extrabold text-text block mt-0.5 tabular-nums"
            />
          </div>
        </div>
      </Card>

      {/* Balanced Desktop Workbench (Compact Grouped Ledger + Sticky Credit Rail) */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
        {/* Summary & Credit Rail (Top on mobile, sticky right rail on desktop) */}
        <aside className="lg:col-span-4 lg:order-2 space-y-4 lg:sticky lg:top-4">
          <Card variant="hero" className="p-4 space-y-3">
            <div>
              <span className="text-[11px] font-semibold uppercase tracking-wider text-text-muted block">
                {t('home.totalNetWorth', 'Net Worth')}
              </span>
              <Amount
                minor={netWorthMinor}
                currency={baseCurrency}
                showSign={false}
                className="text-2xl font-extrabold text-text block mt-0.5"
              />
            </div>
            <div className="grid grid-cols-2 lg:grid-cols-1 gap-2.5 pt-2.5 border-t border-border/60 text-xs">
              <div className="flex items-center justify-between gap-2">
                <span className="text-text-muted">{t('accounts.totalAssets', 'Total Assets')}</span>
                <Amount
                  minor={totalAssetsMinor}
                  currency={baseCurrency}
                  tone="income"
                  showSign={false}
                  className="font-bold"
                />
              </div>
              <div className="flex items-center justify-between gap-2">
                <span className="text-text-muted">{t('accounts.totalLiabilities', 'Total Liabilities')}</span>
                <Amount
                  minor={totalLiabilitiesMinor}
                  currency={baseCurrency}
                  tone="danger"
                  showSign={false}
                  className="font-bold"
                />
              </div>
            </div>
          </Card>

          {creditOverview && (
            <Card className="p-4 space-y-3">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-semibold uppercase tracking-wider text-text-muted">
                  {t('accounts.creditOverview', 'Credit & PayLater')}
                </span>
                <span className="text-[11px] font-mono text-text-muted">
                  {creditOverview.count} cards
                </span>
              </div>

              <div className="space-y-1.5 text-xs">
                <div className="flex items-center justify-between">
                  <span className="text-text-muted">{t('accounts.duesBilled', 'Dues (Billed)')}</span>
                  <Amount
                    minor={creditOverview.totalBilledBase}
                    currency={baseCurrency}
                    tone={creditOverview.totalBilledBase > 0 ? 'danger' : 'neutral'}
                    showSign={false}
                    className="font-bold"
                  />
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-text-muted">{t('accounts.unbilledLabel', 'Unbilled Spend')}</span>
                  <Amount
                    minor={creditOverview.totalUnbilledBase}
                    currency={baseCurrency}
                    tone="neutral"
                    showSign={false}
                    className="font-semibold"
                  />
                </div>
                <div className="flex items-center justify-between pt-1.5 border-t border-border/50">
                  <span className="font-semibold text-text">
                    {t('accounts.outstandingUsed', 'Outstanding Balance')}
                  </span>
                  <Amount
                    minor={creditOverview.totalUsedBase}
                    currency={baseCurrency}
                    tone={creditOverview.totalUsedBase > 0 ? 'danger' : 'neutral'}
                    showSign={false}
                    className="font-extrabold"
                  />
                </div>
              </div>

              {creditOverview.totalLimitBase > 0 && (
                <div className="pt-1 space-y-1">
                  <ProgressBar
                    value={creditOverview.utilPercent}
                    max={100}
                    tone={
                      creditOverview.utilPercent > 80
                        ? 'danger'
                        : creditOverview.utilPercent > 50
                        ? 'warning'
                        : 'primary'
                    }
                    size="sm"
                  />
                  <div className="flex items-center justify-between text-[11px] text-text-muted">
                    <span>{creditOverview.utilPercent}% used</span>
                    <span>
                      Limit: {formatMoney(creditOverview.totalLimitBase, baseCurrency, locale)}
                    </span>
                  </div>
                </div>
              )}
            </Card>
          )}
        </aside>

        {/* Main Grouped Compact Ledger */}
        <div className="lg:col-span-8 lg:order-1 space-y-3.5">
          {filteredAccounts.length === 0 ? (
            <EmptyState
              icon={<Wallet size={28} />}
              title={t('accounts.noAssets', 'No accounts yet')}
              description="Add your checking accounts, cash wallets, credit cards, or loans to track balances."
              actionLabel={t('accounts.newAccount', 'New Account')}
              onAction={openCreateModal}
            />
          ) : (
            groupedLedger.map((group) => (
              <Card key={group.id} className="p-0 overflow-hidden">
                {/* Group Header with Subtotal */}
                <div className="flex items-center justify-between bg-surface-elevated px-3.5 py-2 border-b border-border/60">
                  <span className="text-xs font-semibold text-text">
                    {group.title}
                  </span>
                  <Amount
                    minor={group.subtotalBase}
                    currency={baseCurrency}
                    tone="neutral"
                    showSign={false}
                    className={cn(
                      'text-xs font-bold tabular-nums',
                      group.isLiability ? 'text-rose-500' : 'text-blue-500',
                    )}
                  />
                </div>

                {/* Two-Column Header for Card & PayLater */}
                {group.isCreditTwoCol && (
                  <div className="grid grid-cols-[minmax(0,1fr)_96px_96px] sm:grid-cols-[minmax(0,1fr)_116px_116px] items-center gap-2 px-3.5 py-1.5 border-b border-border/40 bg-surface-overlay/40 text-[10px] font-semibold uppercase tracking-wider text-text-muted">
                    <span>{group.title}</span>
                    <span className="text-right">{t('accounts.balancePayable', 'Balance Payable')}</span>
                    <span className="text-right">{t('accounts.outstBalance', 'Outst. Balance')}</span>
                  </div>
                )}

                <div className="divide-y divide-border/40">
                  {group.items.map((acc) => renderLedgerRow(acc, group.isCreditTwoCol))}
                </div>
              </Card>
            ))
          )}
        </div>
      </div>

      {/* Add / Edit Account Modal (Bug 9.3 fixed: localized options) */}
      <Modal
        isOpen={isModalOpen}
        onClose={() => setIsModalOpen(false)}
        title={editingAccount ? t('accounts.editAccount', 'Edit Account') : t('accounts.newAccount', 'New Account')}
      >
        <form onSubmit={handleSave} className="space-y-4 py-1">
          <Input
            label={t('accounts.accountName', 'Account Name')}
            placeholder="e.g. HDFC Bank, ICICI Amazon Pay, Cash"
            value={name}
            onChange={(e) => setName(e.target.value)}
            required
          />

          <div className="grid grid-cols-2 gap-3">
            <Select
              label={t('accounts.accountKind', 'Account Type')}
              value={kind}
              onChange={(e) => setKind(e.target.value as AccountKind)}
              options={[
                { value: 'bank', label: t('account.kinds.bank', 'Bank Account') },
                { value: 'cash', label: t('account.kinds.cash', 'Cash in Hand') },
                { value: 'wallet', label: t('account.kinds.wallet', 'Digital Wallet') },
                { value: 'savings', label: t('account.kinds.savings', 'Savings') },
                { value: 'credit_card', label: t('account.kinds.credit_card', 'Credit Card') },
                { value: 'pay_later', label: t('account.kinds.pay_later', 'PayLater') },
                { value: 'loan', label: t('account.kinds.loan', 'Loan / Debt') },
                { value: 'investment', label: t('account.kinds.investment', 'Investment') },
                { value: 'other_asset', label: t('account.kinds.other_asset', 'Other Asset') },
                { value: 'other_liability', label: t('account.kinds.other_liability', 'Other Liability') },
              ]}
            />

            <Input
              label={t('account.currency', 'Currency')}
              value={currency}
              onChange={(e) => setCurrency(e.target.value.toUpperCase())}
              maxLength={3}
              required
            />
          </div>

          {!editingAccount && (
            kind === 'credit_card' || kind === 'pay_later' ? (
              <div className="p-3 bg-surface-overlay/50 rounded-xl space-y-2.5 border border-border/50">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <Input
                    type="text"
                    inputMode="decimal"
                    label={t('accounts.currentDueBilled', 'Current Due (Billed)')}
                    placeholder="0.00"
                    value={currentDueStr}
                    onChange={(e) => {
                      setCurrentDueStr(e.target.value)
                      setFormError(null)
                    }}
                  />
                  <Input
                    type="text"
                    inputMode="decimal"
                    label={t('accounts.totalOutstanding', 'Total Outstanding Balance')}
                    placeholder="0.00"
                    value={openingBalanceStr}
                    onChange={(e) => {
                      setOpeningBalanceStr(e.target.value)
                      setFormError(null)
                    }}
                  />
                </div>
                <p className="text-[11px] text-text-muted leading-snug">
                  {t(
                    'accounts.currentDueHint',
                    'Current due is the billed statement portion included inside your total outstanding balance.',
                  )}
                </p>
                {formError && (
                  <p className="text-xs font-medium text-danger">{formError}</p>
                )}
              </div>
            ) : (
              <Input
                type="text"
                inputMode="decimal"
                label={
                  LIABILITY_KINDS.includes(kind)
                    ? t('accounts.openingOutstanding', 'Opening Outstanding Balance')
                    : t('account.openingBalance', 'Opening Balance')
                }
                placeholder="0.00"
                value={openingBalanceStr}
                onChange={(e) => setOpeningBalanceStr(e.target.value)}
              />
            )
          )}

          {(kind === 'credit_card' || kind === 'pay_later') && (
            <div className="p-3 bg-surface-overlay/50 rounded-xl space-y-3 border border-border/40">
              <span className="text-xs font-semibold text-text block">
                {kind === 'pay_later'
                  ? t('accounts.payLaterDetails', 'PayLater Details')
                  : t('accounts.creditCardDetails', 'Credit Card Details')}
              </span>
              <Input
                type="text"
                inputMode="decimal"
                label={t('accounts.creditLimit', 'Credit Limit')}
                placeholder="e.g. 100000"
                value={creditLimitStr}
                onChange={(e) => setCreditLimitStr(e.target.value)}
              />
              <div className="grid grid-cols-2 gap-3">
                <Input
                  type="number"
                  min="1"
                  max="31"
                  label={t('accounts.statementDay', 'Statement Day (1–31)')}
                  placeholder="e.g. 15"
                  value={statementDay}
                  onChange={(e) => setStatementDay(e.target.value)}
                />
                <Input
                  type="number"
                  min="1"
                  max="31"
                  label={t('accounts.paymentDueDay', 'Due Day (1–31)')}
                  placeholder="e.g. 5"
                  value={paymentDueDay}
                  onChange={(e) => setPaymentDueDay(e.target.value)}
                />
              </div>
            </div>
          )}

          <div className="flex items-center gap-2 pt-2">
            <input
              type="checkbox"
              id="excludeNetWorth"
              checked={excludeFromNetWorth}
              onChange={(e) => setExcludeFromNetWorth(e.target.checked)}
              className="w-4 h-4 rounded border-border text-primary focus:ring-primary"
            />
            <label htmlFor="excludeNetWorth" className="text-xs font-medium text-text cursor-pointer">
              {t('account.excludeFromNetWorth', 'Exclude from net worth')}
            </label>
          </div>

          <div className="flex items-center gap-3 pt-3 border-t border-border">
            <Button
              type="button"
              variant="outline"
              className="flex-1"
              onClick={() => setIsModalOpen(false)}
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
