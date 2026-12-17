import React, { useMemo, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { useLiveQuery } from 'dexie-react-hooks'
import { useTranslation } from 'react-i18next'
import { db } from '../../../db/db'
import { useAllTransactions } from '../../../db/transactionStore'
import { useSettingsStore } from '../../settings/stores/settingsStore'
import { useAuthStore } from '../../auth/stores/authStore'
import { useFxRatesMap } from '../../fx/hooks/useFxRatesMap'
import { CurrencyMigrationGate, FxUnavailableNotice } from '../../fx/components/CurrencyMigrationGate'
import { calculateCashbackRoi } from '../../../domain/reports'
import { periodFor, periodForLabel, subtractOneMonth, todayLocal } from '../../../domain/dates'
import {
  Page,
  Card,
  Amount,
  Badge,
  ProgressBar,
  EmptyState,
  SkeletonCard,
} from '../../../ui'
import { ReportHeader, ReportPrintButton } from '../components/ReportHeader'
import { Award, CreditCard, Smartphone, Sparkles } from 'lucide-react'

type PeriodPreset = 'thisMonth' | 'lastMonth' | 'thisYear' | 'all'

export default function CashbackRoiScreen() {
  const { t } = useTranslation()
  const navigate = useNavigate()
  const { baseCurrency } = useSettingsStore()
  const monthStartDay = useAuthStore((s) => s.profile?.monthStartDay) ?? 1

  const todayStr = todayLocal()
  const [preset, setPreset] = useState<PeriodPreset>('thisYear')

  const accounts = useLiveQuery(() => db.accounts.filter((a) => !a.deletedAt).toArray(), [])
  const transactions = useAllTransactions()
  const categories = useLiveQuery(() => db.categories.filter((c) => !c.deletedAt).toArray(), [])

  const { convertToSync, getMissingCurrencies } = useFxRatesMap()

  const missingFxCurrencies = useMemo(
    () =>
      getMissingCurrencies(
        (accounts ?? []).filter((a) => !a.archivedAt).map((a) => a.currency),
        baseCurrency,
      ),
    [accounts, getMissingCurrencies, baseCurrency],
  )

  const { start, end } = useMemo(() => {
    if (preset === 'thisMonth') return periodFor(todayStr, monthStartDay)
    if (preset === 'lastMonth') {
      const cur = periodFor(todayStr, monthStartDay)
      return periodForLabel(subtractOneMonth(cur.label), monthStartDay)
    }
    if (preset === 'thisYear') {
      const y = todayStr.slice(0, 4)
      return { start: `${y}-01-01`, end: `${y}-12-31` }
    }
    return { start: '1970-01-01', end: '2999-12-31' }
  }, [preset, todayStr, monthStartDay])

  const isLoading = accounts === undefined || transactions === undefined || categories === undefined

  const rows = useMemo(() => {
    if (isLoading) return []
    return calculateCashbackRoi(accounts, transactions, categories, start, end, (minor, curr) =>
      convertToSync(minor, curr, baseCurrency) ?? 0,
    )
  }, [isLoading, accounts, transactions, categories, start, end, convertToSync, baseCurrency])

  const totals = useMemo(() => {
    const spendMinor = rows.reduce((s, r) => s + r.spendMinor, 0)
    const rewardsMinor = rows.reduce((s, r) => s + r.rewardsMinor, 0)
    const overallRoi = spendMinor > 0 ? Math.round((rewardsMinor / spendMinor) * 10000) / 100 : 0
    return { spendMinor, rewardsMinor, overallRoi }
  }, [rows])

  if (isLoading) {
    return (
      <Page width="default" className="space-y-6">
        <ReportHeader />
        <SkeletonCard className="h-36" />
        <SkeletonCard className="h-64" />
      </Page>
    )
  }

  return (
    <Page width="default" className="space-y-3 md:space-y-5 pb-20">
      <ReportHeader />

      {/* On <md, hide duplicate "Cashback ROI" H1 and show presets + print on one row */}
      <div className="flex items-center justify-between gap-2 md:gap-4">
        <div className="min-w-0 md:flex-1">
          <h1 className="sr-only md:not-sr-only text-2xl font-bold text-text tracking-tight truncate">
            {t('cashback.title', 'Card & Wallet Cashback ROI')}
          </h1>
          <p className="hidden md:block text-xs sm:text-sm text-text-muted mt-0.5">
            {t(
              'cashback.subtitle',
              'Track total rewards earned vs spend across your credit cards, PayLater accounts, and wallets',
            )}
          </p>
        </div>

        <div className="flex items-center gap-1.5 sm:gap-2 flex-1 md:flex-none min-w-0">
          <div className="grid grid-cols-4 flex-1 md:inline-flex md:flex-none rounded-xl border border-border bg-surface-overlay/85 p-0.5 gap-0.5 whitespace-nowrap">
            {(
              [
                ['thisMonth', t('reports.thisMonth', 'Month')],
                ['lastMonth', t('reports.lastMonth', 'Last Mo')],
                ['thisYear', t('reports.thisYear', 'Year')],
                ['all', t('reports.allTime', 'All')],
              ] as const
            ).map(([key, label]) => (
              <button
                key={key}
                type="button"
                onClick={() => setPreset(key)}
                className={`px-2 py-1.5 min-h-[36px] text-xs font-semibold rounded-lg transition-colors truncate text-center ${
                  preset === key
                    ? 'bg-primary text-primary-foreground shadow-xs'
                    : 'text-text-muted hover:text-text'
                }`}
              >
                {label}
              </button>
            ))}
          </div>
          <ReportPrintButton />
        </div>
      </div>

      {/* Aggregate Rewards KPI */}
      <CurrencyMigrationGate>
      <FxUnavailableNotice missingCurrencies={missingFxCurrencies} baseCurrency={baseCurrency} />
      <div data-testid="cashback-kpi-grid" className="grid grid-cols-1 md:grid-cols-3 gap-2.5 sm:gap-4 stagger-in">
        <Card className="p-3.5 sm:p-4 space-y-1 overflow-hidden">
          <span className="text-xs font-semibold text-text-muted">
            {t('cashback.totalRewards', 'Total Cashback & Rewards')}
          </span>
          <Amount
            minor={totals.rewardsMinor}
            currency={baseCurrency}
            tone="income"
            showSign={true}
            size="lg"
            className="text-lg sm:text-xl font-bold block tabular-nums break-words"
          />
        </Card>
        <Card className="p-4 space-y-1 overflow-hidden">
          <span className="text-xs font-semibold text-text-muted">
            {t('cashback.totalSpend', 'Card & Wallet Spend')}
          </span>
          <Amount
            minor={totals.spendMinor}
            currency={baseCurrency}
            tone="neutral"
            showSign={false}
            size="lg"
            className="text-lg sm:text-xl font-bold block tabular-nums break-words"
          />
        </Card>
        <Card className="p-4 space-y-1 overflow-hidden">
          <span className="text-xs font-semibold text-text-muted">
            {t('cashback.effectiveYield', 'Effective Return Rate')}
          </span>
          <span className="text-xl font-bold text-primary block tabular-nums">
            {totals.overallRoi.toFixed(2)}%
          </span>
        </Card>
      </div>

      {/* Leaderboard */}
      <Card className="p-5 sm:p-6 rounded-2xl space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pb-2 border-b border-border/40">
          <h2 className="text-sm font-bold text-text flex items-center gap-2">
            <Award size={16} className="text-amber-500" />
            <span>{t('cashback.rankedByRoi', 'Accounts Ranked by Reward ROI')}</span>
          </h2>
          <span className="text-xs text-text-muted">
            {t(
              'cashback.detectionHint',
              'Matches income under a Cashback/Rewards category or note',
            )}
          </span>
        </div>

        {rows.length === 0 ? (
          <EmptyState
            className="py-5 sm:py-8"
            icon={<Sparkles size={28} />}
            title={t('cashback.noData', 'No card or wallet activity yet')}
            description={t(
              'cashback.noDataDesc',
              'Record expenses on your credit cards or wallets and log cashback credits to compare effective ROI.',
            )}
            actionLabel={t('transactions.addExpense', 'Add Expense')}
            onAction={() => navigate('/transactions/new?type=expense')}
          />
        ) : (
          <div className="space-y-4">
            {rows.map((item, idx) => (
              <div
                key={item.accountId}
                className="p-3.5 rounded-xl bg-surface-overlay/40 border border-border/60 space-y-2.5"
              >
                <div className="flex items-center justify-between gap-3">
                  <div className="flex items-center gap-2.5 min-w-0">
                    <span className="text-xs font-bold text-text-muted w-5">#{idx + 1}</span>
                    <div className="w-8 h-8 rounded-lg bg-surface border border-border flex items-center justify-center shrink-0">
                      {item.accountKind === 'wallet' ? (
                        <Smartphone size={15} />
                      ) : (
                        <CreditCard size={15} />
                      )}
                    </div>
                    <div className="min-w-0">
                      <span className="text-sm font-bold text-text block truncate">
                        {item.accountName}
                      </span>
                      <span className="text-xs text-text-muted">
                        {item.spendTxCount} {t('cashback.spends', 'spends')} · {item.rewardTxCount}{' '}
                        {t('cashback.rewardsCount', 'rewards')}
                      </span>
                    </div>
                  </div>

                  <Badge variant={item.roiPercent > 0 ? 'success' : 'neutral'} size="sm">
                    {item.roiPercent.toFixed(2)}% ROI
                  </Badge>
                </div>

                <ProgressBar
                  value={Math.min(10, item.roiPercent)}
                  max={10}
                  tone={item.roiPercent >= 2 ? 'primary' : 'warning'}
                  size="sm"
                />

                <div className="grid grid-cols-3 gap-1.5 sm:gap-2 text-xs pt-1">
                  <div className="min-w-0">
                    <span className="text-xs text-text-muted block truncate">
                      {t('cashback.spend', 'Spend')}
                    </span>
                    <Amount
                      minor={item.spendMinor}
                      currency={baseCurrency}
                      tone="neutral"
                      showSign={false}
                      className="text-sm font-semibold tabular-nums break-words block"
                    />
                  </div>
                  <div className="min-w-0">
                    <span className="text-xs text-text-muted block truncate">
                      {t('cashback.earned', 'Cashback Earned')}
                    </span>
                    <Amount
                      minor={item.rewardsMinor}
                      currency={baseCurrency}
                      tone="income"
                      showSign={true}
                      className="text-sm font-semibold tabular-nums break-words block"
                    />
                  </div>
                  <div className="min-w-0 text-right">
                    <span className="text-xs text-text-muted block truncate">
                      {t('cashback.netSpend', 'Net Spend')}
                    </span>
                    <Amount
                      minor={item.netOutflowMinor}
                      currency={baseCurrency}
                      tone="neutral"
                      showSign={false}
                      className="text-sm font-semibold tabular-nums break-words block"
                    />
                  </div>
                </div>
              </div>
            ))}
          </div>
        )}
      </Card>
      </CurrencyMigrationGate>
    </Page>
  )
}
