import React, { useState, useMemo } from 'react'
import { useNavigate } from 'react-router-dom'
import { useLiveQuery } from 'dexie-react-hooks'
import { useTranslation } from 'react-i18next'
import { Plus, Wallet } from 'lucide-react'
import { db } from '../../../db/db'
import { useAuthStore } from '../../auth/stores/authStore'
import { useSettingsStore } from '../../settings/stores/settingsStore'
import { accountBalance, netWorth } from '../../../domain/balance'
import { getCreditCardSummary } from '../../../domain/creditCards'
import { useFxRatesMap } from '../../fx/hooks/useFxRatesMap'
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
import type { Account, AccountKind } from '@sanchay/shared'

export default function AccountsScreen() {
  const { t } = useTranslation()
  const navigate = useNavigate()
  const user = useAuthStore((s) => s.session?.user)
  const { baseCurrency, locale } = useSettingsStore()

  const [showArchived, setShowArchived] = useState(false)
  const [isModalOpen, setIsModalOpen] = useState(false)

  const accounts = useLiveQuery(() => db.accounts.orderBy('sortOrder').toArray(), [])
  const transactions = useLiveQuery(
    () => db.transactions.filter((tx) => !tx.deletedAt).toArray(),
    [],
  )
  const { convertToSync } = useFxRatesMap()

  const isLoading = accounts === undefined || transactions === undefined

  const filteredAccounts = useMemo(() => {
    return (accounts ?? []).filter((a: Account) => {
      if (a.deletedAt) return false
      if (!showArchived && a.archivedAt) return false
      return true
    })
  }, [accounts, showArchived])

  // Calculate totals in baseCurrency (excluding archived & excludeFromNetWorth accounts)
  const {
    assets: totalAssetsMinor,
    liabilities: totalLiabilitiesMinor,
    netWorth: netWorthMinor,
  } = useMemo(() => {
    if (!transactions) return { assets: 0, liabilities: 0, netWorth: 0 }
    return netWorth(filteredAccounts, transactions, (minor, curr) =>
      convertToSync(minor, curr, baseCurrency),
    )
  }, [filteredAccounts, transactions, convertToSync, baseCurrency])

  // Aggregate credit metrics for desktop overview rail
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

  const groupedLedger = useMemo<AccountLedgerGroup[]>(() => {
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
        return {
          id: def.id,
          title: def.title,
          isLiability: def.isLiability,
          isCreditTwoCol: def.isCreditTwoCol,
          items,
          subtotalBase,
        }
      })
      .filter((g) => g.items.length > 0)
  }, [filteredAccounts, transactions, convertToSync, baseCurrency, t])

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
      <PageHeader
        title={t('accounts.title', 'Accounts')}
        subtitle={t(
          'accounts.subtitle',
          'Manage all your bank accounts, cash wallets, cards, and debt',
        )}
        actions={
          <div className="flex items-center gap-2">
            <Button
              variant="outline"
              size="sm"
              onClick={() => setShowArchived(!showArchived)}
            >
              {showArchived
                ? t('accounts.hideArchived', 'Hide Archived')
                : t('accounts.showArchived', 'Show Archived')}
            </Button>
            <Button
              variant="primary"
              size="sm"
              leftIcon={<Plus size={15} />}
              onClick={() => setIsModalOpen(true)}
            >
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
                <span className="text-text-muted">
                  {t('accounts.totalLiabilities', 'Total Liabilities')}
                </span>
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
                  <span className="text-text-muted">
                    {t('accounts.unbilledLabel', 'Unbilled Spend')}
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
              onAction={() => setIsModalOpen(true)}
            />
          ) : (
            groupedLedger.map((group) => (
              <AccountGroupSection
                key={group.id}
                group={group}
                transactions={transactions}
                baseCurrency={baseCurrency}
                locale={locale}
                onSelectAccount={(accountId) => navigate(`/accounts/${accountId}`)}
              />
            ))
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
