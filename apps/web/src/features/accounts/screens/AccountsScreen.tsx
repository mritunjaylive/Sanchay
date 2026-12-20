import React, { useState, useMemo } from 'react'
import { useNavigate } from 'react-router-dom'
import { useLiveQuery } from 'dexie-react-hooks'
import { useTranslation } from 'react-i18next'
import { ArrowUpDown, MoreVertical, Plus, Wallet } from 'lucide-react'
import { db } from '../../../db/db'
import { useAllTransactions } from '../../../db/transactionStore'
import { accountRepo } from '../../../db/repositories/accountRepo'
import { useAuthStore } from '../../auth/stores/authStore'
import { useSettingsStore } from '../../settings/stores/settingsStore'
import { computeAccountBalances, getInvestmentValuation, netWorth } from '../../../domain/balance'
import { getCreditCardSummary } from '../../../domain/creditCards'
import { useFxRatesMap } from '../../fx/hooks/useFxRatesMap'
import { FxUnavailableNotice } from '../../fx/components/CurrencyMigrationGate'
import { formatMoney } from '../../../lib/money'
import {
  Page,
  PageHeader,
  Card,
  Button,
  Amount,
  ProgressBar,
  EmptyState,
  SkeletonCard,
} from '../../../ui'
import {
  AccountGroupSection,
  type AccountLedgerGroup,
} from '../components/AccountGroupSection'
import { AccountFormModal } from '../components/AccountFormModal'
import {
  groupAccountsByOrder,
  resolveAccountGroupOrder,
  type AccountGroupKey,
} from '../lib/accountGroups'
import type { Account } from '@sanchay/shared'

export default function AccountsScreen() {
  const { t } = useTranslation()
  const navigate = useNavigate()
  const user = useAuthStore((s) => s.session?.user)
  const { baseCurrency, locale, accountGroupOrder, setAccountGroupOrder, useMarketValueInNetWorth } =
    useSettingsStore()

  const [showArchived, setShowArchived] = useState(false)
  const [isReorderMode, setIsReorderMode] = useState(false)
  const [isActionsMenuOpen, setIsActionsMenuOpen] = useState(false)
  const [isModalOpen, setIsModalOpen] = useState(false)

  const accounts = useLiveQuery(() => db.accounts.orderBy('sortOrder').toArray(), [])
  const transactions = useAllTransactions()
  const { convertToSync, getMissingCurrencies } = useFxRatesMap()

  const isLoading = accounts === undefined || transactions === undefined

  const filteredAccounts = useMemo(() => {
    return (accounts ?? []).filter((a: Account) => {
      if (a.deletedAt) return false
      if (!showArchived && a.archivedAt) return false
      return true
    })
  }, [accounts, showArchived])

  const missingFxCurrencies = useMemo(() => {
    return getMissingCurrencies(
      filteredAccounts.filter((a) => !a.excludeFromNetWorth).map((a) => a.currency),
      baseCurrency,
    )
  }, [filteredAccounts, getMissingCurrencies, baseCurrency])

  // Calculate totals in baseCurrency (excluding archived & excludeFromNetWorth accounts)
  const {
    assets: totalAssetsMinor,
    liabilities: totalLiabilitiesMinor,
    netWorth: netWorthMinor,
  } = useMemo(() => {
    if (!transactions) return { assets: 0, liabilities: 0, netWorth: 0 }
    return netWorth(
      filteredAccounts,
      transactions,
      (minor, curr) => convertToSync(minor, curr, baseCurrency) ?? 0,
      undefined,
      useMarketValueInNetWorth,
    )
  }, [filteredAccounts, transactions, convertToSync, baseCurrency, useMarketValueInNetWorth])

  // Aggregate credit metrics for desktop overview rail
  const creditOverview = useMemo(() => {
    const creditAccounts = filteredAccounts.filter(
      (a) => a.kind === 'credit_card' || a.kind === 'pay_later',
    )
    if (creditAccounts.length === 0 || !transactions) return null
    let totalLimitBase = 0
    let totalUsedBase = 0
    let totalPayableBase = 0
    let totalUnbilledBase = 0
    for (const acc of creditAccounts) {
      const summary = getCreditCardSummary(acc, transactions)
      totalUsedBase += convertToSync(summary.totalDebtMinor, acc.currency, baseCurrency) ?? 0
      totalPayableBase += convertToSync(summary.payableMinor, acc.currency, baseCurrency) ?? 0
      totalUnbilledBase += convertToSync(summary.unbilledMinor, acc.currency, baseCurrency) ?? 0
      if (summary.creditLimitMinor) {
        totalLimitBase += convertToSync(summary.creditLimitMinor, acc.currency, baseCurrency) ?? 0
      }
    }
    const utilPercent =
      totalLimitBase > 0 ? Math.min(100, Math.round((totalUsedBase / totalLimitBase) * 1000) / 10) : 0
    return {
      count: creditAccounts.length,
      totalLimitBase,
      totalUsedBase,
      totalBilledBase: totalPayableBase,
      totalUnbilledBase,
      utilPercent,
    }
  }, [filteredAccounts, transactions, convertToSync, baseCurrency])

  const balancesMap = useMemo(() => {
    if (!accounts || !transactions) return null
    return computeAccountBalances(filteredAccounts, transactions)
  }, [accounts, filteredAccounts, transactions])

  const groupedLedger = useMemo<AccountLedgerGroup[]>(() => {
    const groups = groupAccountsByOrder(filteredAccounts, accountGroupOrder)
    return groups.map(({ def, items }) => {
      let subtotalBase = 0
      let subtotalPayableBase = 0
      let subtotalUnbilledBase = 0

      for (const acc of items) {
        if (def.isCreditTwoCol && transactions) {
          const summary = getCreditCardSummary(acc, transactions)
          subtotalPayableBase += convertToSync(summary.payableMinor, acc.currency, baseCurrency) ?? 0
          subtotalUnbilledBase += convertToSync(summary.unbilledMinor, acc.currency, baseCurrency) ?? 0
          subtotalBase += convertToSync(summary.totalDebtMinor, acc.currency, baseCurrency) ?? 0
        } else {
          const bal = balancesMap
            ? useMarketValueInNetWorth && acc.kind === 'investment'
              ? getInvestmentValuation(acc, transactions ?? []).currentValueMinor
              : (balancesMap.get(acc.id) ?? acc.openingBalanceMinor)
            : acc.openingBalanceMinor
          const conv = convertToSync(bal, acc.currency, baseCurrency) ?? 0
          subtotalBase += def.isLiability ? Math.abs(Math.min(0, conv)) : conv
        }
      }

      return {
        id: def.id,
        title: t(def.titleKey, def.fallbackTitle),
        isLiability: def.isLiability,
        isCreditTwoCol: def.isCreditTwoCol,
        borderClass: def.borderClass,
        dotClass: def.dotClass,
        items,
        subtotalBase,
        subtotalPayableBase: def.isCreditTwoCol ? subtotalPayableBase : undefined,
        subtotalUnbilledBase: def.isCreditTwoCol ? subtotalUnbilledBase : undefined,
      }
    })
  }, [filteredAccounts, accountGroupOrder, transactions, balancesMap, convertToSync, baseCurrency, useMarketValueInNetWorth, t])

  const handleMoveGroup = (groupId: AccountGroupKey, direction: 'up' | 'down') => {
    const visibleOrder = groupedLedger.map((g) => g.id)
    const idx = visibleOrder.indexOf(groupId)
    const targetIdx = direction === 'up' ? idx - 1 : idx + 1
    if (idx < 0 || targetIdx < 0 || targetIdx >= visibleOrder.length) return

    const swapPartner = visibleOrder[targetIdx]!
    const fullOrder = resolveAccountGroupOrder(accountGroupOrder)
    const fullIdx = fullOrder.indexOf(groupId)
    const fullTargetIdx = fullOrder.indexOf(swapPartner)
    if (fullIdx < 0 || fullTargetIdx < 0) return

    const next = [...fullOrder]
    next[fullIdx] = swapPartner
    next[fullTargetIdx] = groupId
    setAccountGroupOrder(next)
  }

  const handleMoveAccount = async (
    groupItems: Account[],
    accountId: string,
    direction: 'up' | 'down',
  ) => {
    const idx = groupItems.findIndex((a) => a.id === accountId)
    const targetIdx = direction === 'up' ? idx - 1 : idx + 1
    if (idx < 0 || targetIdx < 0 || targetIdx >= groupItems.length) return

    const reordered = [...groupItems]
    const [moved] = reordered.splice(idx, 1)
    if (!moved) return
    reordered.splice(targetIdx, 0, moved)

    // Reassign sequential sortOrders within the group's contiguous range or global index
    const existingOrders = groupItems
      .map((a) => a.sortOrder ?? 0)
      .sort((a, b) => a - b)

    const hasDistinctOrders = new Set(existingOrders).size === reordered.length
    for (let i = 0; i < reordered.length; i++) {
      const nextSortOrder = hasDistinctOrders ? existingOrders[i]! : i
      const item = reordered[i]!
      if ((item.sortOrder ?? 0) !== nextSortOrder) {
        await accountRepo.update(item.id, { sortOrder: nextSortOrder })
      }
    }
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
    <Page width="wide" className="space-y-3 sm:space-y-5 pb-20 sm:pb-16">
      <PageHeader
        title={t('accounts.title', 'Accounts')}
        subtitle={t(
          'accounts.subtitle',
          'Manage all your bank accounts, cash wallets, cards, and debt',
        )}
        hideSubtitleOnMobile
        actions={
          <div className="relative flex items-center gap-1.5 sm:gap-2">
            <Button
              variant="primary"
              size="sm"
              leftIcon={<Plus size={15} />}
              onClick={() => setIsModalOpen(true)}
              className="shrink-0"
            >
              {t('accounts.newAccount', 'New Account')}
            </Button>
            {filteredAccounts.length > 0 && (
              <Button
                variant={isReorderMode ? 'secondary' : 'outline'}
                size="sm"
                leftIcon={<ArrowUpDown size={14} />}
                onClick={() => setIsReorderMode((v) => !v)}
                className="hidden sm:inline-flex shrink-0"
              >
                {isReorderMode
                  ? t('common.done', 'Done')
                  : t('accounts.reorder', 'Reorder')}
              </Button>
            )}
            <Button
              variant="outline"
              size="sm"
              onClick={() => setShowArchived(!showArchived)}
              className="hidden sm:inline-flex shrink-0"
            >
              {showArchived
                ? t('accounts.hideArchived', 'Hide Archived')
                : t('accounts.showArchived', 'Show Archived')}
            </Button>

            {/* Mobile overflow menu for secondary actions so header stays on one compact row */}
            <div className="relative sm:hidden">
              <Button
                type="button"
                variant="outline"
                size="sm"
                aria-label={t('accounts.moreActions', 'More account actions')}
                aria-expanded={isActionsMenuOpen}
                onClick={() => setIsActionsMenuOpen((v) => !v)}
                className="min-h-[44px] min-w-[44px] px-2.5"
              >
                <MoreVertical size={16} aria-hidden="true" />
              </Button>
              {isActionsMenuOpen && (
                <>
                  <button
                    type="button"
                    aria-label={t('common.close', 'Close')}
                    onClick={() => setIsActionsMenuOpen(false)}
                    className="fixed inset-0 z-30 bg-transparent cursor-default"
                  />
                  <div
                    role="menu"
                    className="absolute right-0 top-full mt-1.5 z-40 min-w-[180px] glass-strong rounded-xl p-1.5 shadow-lg space-y-0.5"
                  >
                    {filteredAccounts.length > 0 && (
                      <button
                        type="button"
                        role="menuitem"
                        onClick={() => {
                          setIsReorderMode((v) => !v)
                          setIsActionsMenuOpen(false)
                        }}
                        className="w-full min-h-[44px] flex items-center gap-2 px-3 py-2 rounded-lg text-sm font-medium text-text hover:bg-surface-overlay text-left"
                      >
                        <ArrowUpDown size={15} className="text-text-muted shrink-0" />
                        <span>
                          {isReorderMode
                            ? t('common.done', 'Done')
                            : t('accounts.reorder', 'Reorder')}
                        </span>
                      </button>
                    )}
                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => {
                        setShowArchived(!showArchived)
                        setIsActionsMenuOpen(false)
                      }}
                      className="w-full min-h-[44px] flex items-center gap-2 px-3 py-2 rounded-lg text-sm font-medium text-text hover:bg-surface-overlay text-left"
                    >
                      <span>
                        {showArchived
                          ? t('accounts.hideArchived', 'Hide Archived')
                          : t('accounts.showArchived', 'Show Archived')}
                      </span>
                    </button>
                  </div>
                </>
              )}
            </div>
          </div>
        }
      />

      <FxUnavailableNotice missingCurrencies={missingFxCurrencies} baseCurrency={baseCurrency} />

      {/* Balanced Desktop Workbench (Compact Grouped Ledger + Sticky Credit Rail) */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-3.5 sm:gap-5 items-start">
        {/* Summary & Credit Rail (Single compact card on mobile, sticky rail on desktop) */}
        <aside className="lg:col-span-4 lg:order-2 grid grid-cols-1 md:grid-cols-2 lg:grid-cols-1 gap-3 sm:gap-4 lg:sticky lg:top-4 stagger-in">
          <Card variant="hero" data-testid="accounts-net-worth-card" className="p-3.5 sm:p-4 space-y-2.5 sm:space-y-3 overflow-hidden">
            <div>
              <span className="text-xs font-semibold text-text-muted block">
                {t('home.totalNetWorth', 'Net Worth')}
              </span>
              <Amount
                minor={netWorthMinor}
                currency={baseCurrency}
                tone={netWorthMinor > 0 ? 'income' : netWorthMinor < 0 ? 'expense' : 'neutral'}
                showSign={netWorthMinor < 0}
                className="text-2xl sm:text-[26px] font-extrabold block mt-0.5 tabular-nums whitespace-nowrap"
              />
            </div>
            <div className="grid grid-cols-2 gap-3 pt-2 border-t border-border/60 text-xs sm:text-sm">
              <div className="min-w-0">
                <span className="text-xs text-text-muted block truncate">
                  {t('accounts.totalAssets', 'Total Assets')}
                </span>
                <Amount
                  minor={totalAssetsMinor}
                  currency={baseCurrency}
                  tone="income"
                  showSign={false}
                  className="text-sm sm:text-base font-bold block mt-0.5 tabular-nums"
                />
              </div>
              <div className="min-w-0">
                <span className="text-xs text-text-muted block truncate">
                  {t('accounts.totalLiabilities', 'Total Liabilities')}
                </span>
                <Amount
                  minor={totalLiabilitiesMinor}
                  currency={baseCurrency}
                  tone="expense"
                  showSign={false}
                  className="text-sm sm:text-base font-bold block mt-0.5 tabular-nums"
                />
              </div>
            </div>
          </Card>

          {creditOverview && (
            <Card className="p-3.5 sm:p-4 space-y-2.5 sm:space-y-3 rounded-2xl">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold text-text-muted">
                  {t('accounts.creditOverview', 'Credit & PayLater')}
                </span>
                <span className="text-xs font-mono text-text-muted">
                  {creditOverview.count} cards
                </span>
              </div>

              <div className="space-y-1.5 text-xs">
                <div className="flex items-center justify-between">
                  <span className="text-text-muted">{t('accounts.balancePayable', 'Balance Payable')}</span>
                  <Amount
                    minor={creditOverview.totalBilledBase}
                    currency={baseCurrency}
                    tone={creditOverview.totalBilledBase > 0 ? 'expense' : 'neutral'}
                    showSign={false}
                    className="font-bold"
                  />
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-text-muted">
                    {t('accounts.outstBalance', 'Outst. Balance')}
                  </span>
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
                    {t('accounts.totalDebtUsed', 'Total Limit Used')}
                  </span>
                  <Amount
                    minor={creditOverview.totalUsedBase}
                    currency={baseCurrency}
                    tone={creditOverview.totalUsedBase > 0 ? 'expense' : 'neutral'}
                    showSign={false}
                    className="font-bold"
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
                  <div className="flex items-center justify-between gap-2 flex-wrap text-xs text-text-muted">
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
        <div className="lg:col-span-8 lg:order-1">
          {filteredAccounts.length === 0 ? (
            <EmptyState
              icon={<Wallet size={28} />}
              title={t('accounts.noAssets', 'No accounts yet')}
              description="Add your checking accounts, cash wallets, credit cards, or loans to track balances."
            />
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-1 gap-3.5 items-start">
              {groupedLedger.map((group, groupIdx) => (
              <AccountGroupSection
                key={group.id}
                group={group}
                transactions={transactions}
                baseCurrency={baseCurrency}
                locale={locale}
                onSelectAccount={(accountId) => navigate(`/accounts/${accountId}`)}
                isReorderMode={isReorderMode}
                canMoveGroupUp={groupIdx > 0}
                canMoveGroupDown={groupIdx < groupedLedger.length - 1}
                onMoveGroup={(dir) => handleMoveGroup(group.id, dir)}
                onMoveAccount={(accId, dir) => void handleMoveAccount(group.items, accId, dir)}
              />
              ))}
            </div>
          )}
        </div>
      </div>

      <AccountFormModal
        isOpen={isModalOpen}
        onClose={() => setIsModalOpen(false)}
        userId={user?.id}
        baseCurrency={baseCurrency}
        nextSortOrder={accounts?.length ?? 0}
      />
    </Page>
  )
}
