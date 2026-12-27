import React, { useMemo, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { useLiveQuery } from 'dexie-react-hooks'
import { useTranslation } from 'react-i18next'
import {
  Calendar,
  ChevronLeft,
  ChevronRight,
  Flame,
  Receipt,
  Sparkles,
  Store,
  Target,
  TrendingDown,
  TrendingUp,
} from 'lucide-react'
import { db } from '../../../db/db'
import { useAllTransactions } from '../../../db/transactionStore'
import { useAuthStore } from '../../auth/stores/authStore'
import { useSettingsStore } from '../../settings/stores/settingsStore'
import {
  addMonths,
  formatCompactDateRange,
  formatYearMonthLabel,
  periodFor,
  todayLocal,
} from '../../../domain/dates'
import { buildMonthlyRecap, resolveDefaultRecapMonth } from '../../../domain/monthlyRecap'
import { formatDayLabel } from '../../../lib/formatDayLabel'
import { formatMoney } from '../../../lib/money'
import {
  Amount,
  Badge,
  Card,
  EmptyState,
  Page,
  ProgressBar,
  SkeletonCard,
} from '../../../ui'
import { ReportHeader } from '../components/ReportHeader'

export default function MonthlyRecapScreen() {
  const { t } = useTranslation()
  const navigate = useNavigate()
  const { baseCurrency, locale, hideBalances } = useSettingsStore()
  const monthStartDay = useAuthStore((s) => s.profile?.monthStartDay) ?? 1

  const todayStr = useMemo(() => todayLocal(), [])
  const currentPeriodLabel = useMemo(
    () => periodFor(todayStr, monthStartDay).label,
    [todayStr, monthStartDay],
  )
  const defaultSelection = useMemo(
    () => resolveDefaultRecapMonth(todayStr, monthStartDay),
    [todayStr, monthStartDay],
  )

  const [selectedMonth, setSelectedMonth] = useState<string>(defaultSelection.label)

  const transactions = useAllTransactions()
  const metaData = useLiveQuery(async () => {
    const [categories, budgets, recurringRules, recurringOverrides, splits] = await Promise.all([
      db.categories.filter((c) => !c.deletedAt).toArray(),
      db.budgets.filter((b) => !b.deletedAt).toArray(),
      db.recurringRules.filter((r) => !r.deletedAt).toArray(),
      db.recurringOverrides.filter((o) => !o.deletedAt).toArray(),
      db.transactionSplits.filter((s) => !s.deletedAt).toArray(),
    ])
    return { categories, budgets, recurringRules, recurringOverrides, splits }
  }, [])

  const isLoading = transactions === undefined || metaData === undefined

  const recap = useMemo(() => {
    if (!transactions || !metaData) return null
    return buildMonthlyRecap({
      transactions,
      categories: metaData.categories,
      budgets: metaData.budgets,
      recurringRules: metaData.recurringRules,
      recurringOverrides: metaData.recurringOverrides,
      splits: metaData.splits,
      monthLabel: selectedMonth,
      monthStartDay,
      todayStr,
    })
  }, [transactions, metaData, selectedMonth, monthStartDay, todayStr])

  const canGoNext = selectedMonth < currentPeriodLabel
  const monthDisplay = formatYearMonthLabel(selectedMonth, locale)
  const prevMonthDisplay = recap ? formatYearMonthLabel(recap.comparisonLabel, locale) : ''
  const rangeDisplay = recap
    ? formatCompactDateRange(recap.period.start, recap.effectiveEnd, locale)
    : ''
  const comparisonRangeDisplay = recap
    ? formatCompactDateRange(recap.comparisonPeriod.start, recap.comparisonEnd, locale)
    : ''

  return (
    <Page width="full" className="space-y-4 sm:space-y-5 pb-16">
      <ReportHeader />

      {/* Header + Month Switcher (No Share button by design) */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="min-w-0">
          <div className="flex items-center gap-2 flex-wrap">
            <h1 className="text-xl sm:text-2xl font-bold tracking-tight text-text flex items-center gap-2">
              <Sparkles size={20} className="text-primary shrink-0" aria-hidden="true" />
              <span>{t('recap.title', 'Monthly Recap')}</span>
            </h1>
            {recap?.isInProgress && (
              <Badge variant="primary" size="sm" data-testid="recap-so-far-badge">
                {t('recap.soFarBadge', 'So far')}
              </Badge>
            )}
          </div>
          {recap && (
            <p className="text-xs sm:text-sm text-text-muted mt-1">
              {rangeDisplay}
              {' · '}
              {recap.comparisonMode === 'same_days'
                ? t(
                    'recap.comparedSameDays',
                    'Compared with first {{days}} days of {{month}} ({{range}})',
                    {
                      days: recap.comparisonDays,
                      month: prevMonthDisplay,
                      range: comparisonRangeDisplay,
                    },
                  )
                : t('recap.comparedFullMonth', 'Compared with full {{month}}', {
                    month: prevMonthDisplay,
                  })}
            </p>
          )}
        </div>

        <div className="flex items-center gap-1 self-start sm:self-auto rounded-xl border border-border bg-surface-elevated p-1 shrink-0">
          <button
            type="button"
            onClick={() => setSelectedMonth((m) => addMonths(m, -1))}
            aria-label={t('recap.prevMonth', 'Previous month')}
            className="min-h-[44px] min-w-[44px] sm:min-h-[36px] sm:min-w-[36px] inline-flex items-center justify-center rounded-lg text-text-muted hover:text-text hover:bg-surface-overlay transition-colors"
          >
            <ChevronLeft size={18} aria-hidden="true" />
          </button>
          <span
            data-testid="recap-selected-month"
            className="px-2.5 text-sm font-semibold text-text whitespace-nowrap min-w-[100px] text-center"
          >
            {monthDisplay}
            {recap?.isInProgress ? ` (${t('recap.soFarShort', 'so far')})` : ''}
          </span>
          <button
            type="button"
            onClick={() => canGoNext && setSelectedMonth((m) => addMonths(m, 1))}
            disabled={!canGoNext}
            aria-label={t('recap.nextMonth', 'Next month')}
            className="min-h-[44px] min-w-[44px] sm:min-h-[36px] sm:min-w-[36px] inline-flex items-center justify-center rounded-lg text-text-muted hover:text-text hover:bg-surface-overlay transition-colors disabled:opacity-40 disabled:pointer-events-none"
          >
            <ChevronRight size={18} aria-hidden="true" />
          </button>
        </div>
      </div>

      {isLoading || !recap ? (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-3.5">
          <SkeletonCard className="h-28" />
          <SkeletonCard className="h-28" />
          <SkeletonCard className="h-28" />
          <SkeletonCard className="h-28" />
        </div>
      ) : !recap.hasAnyActivity ? (
        <Card className="p-6">
          <EmptyState
            icon={<Calendar size={28} />}
            title={t('recap.emptyTitle', 'No activity for {{month}}', { month: monthDisplay })}
            description={t(
              'recap.emptyDesc',
              'Record transactions in this period to see your monthly summary, top categories, and budget recap.',
            )}
            actionLabel={t('transactions.addTransaction', 'Add Transaction')}
            onAction={() => navigate('/transactions/new')}
          />
        </Card>
      ) : (
        <>
          {/* Hero KPI Strip */}
          <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-3.5">
            <Card className="p-4 space-y-1.5">
              <div className="flex items-center justify-between text-xs text-text-muted font-semibold">
                <span>{t('reports.totalIncome', 'Income')}</span>
                <TrendingUp size={15} className="text-income" aria-hidden="true" />
              </div>
              <Amount
                minor={recap.summary.incomeMinor}
                currency={baseCurrency}
                tone="income"
                showSign={false}
                className="text-2xl font-bold block tabular-nums whitespace-nowrap"
              />
              <DeltaLine
                deltaMinor={recap.incomeDeltaMinor}
                percent={recap.incomeDeltaPercent}
                currency={baseCurrency}
                locale={locale}
                hideBalances={hideBalances}
                goodWhenPositive
              />
            </Card>

            <Card className="p-4 space-y-1.5">
              <div className="flex items-center justify-between text-xs text-text-muted font-semibold">
                <span>{t('reports.totalExpense', 'Expense')}</span>
                <TrendingDown size={15} className="text-expense" aria-hidden="true" />
              </div>
              <Amount
                minor={recap.summary.expenseMinor}
                currency={baseCurrency}
                tone="expense"
                showSign={recap.summary.expenseMinor > 0}
                className="text-2xl font-bold block tabular-nums whitespace-nowrap"
              />
              <DeltaLine
                deltaMinor={recap.expenseDeltaMinor}
                percent={recap.expenseDeltaPercent}
                currency={baseCurrency}
                locale={locale}
                hideBalances={hideBalances}
                goodWhenPositive={false}
              />
            </Card>

            <Card className="p-4 space-y-1.5">
              <div className="flex items-center justify-between text-xs text-text-muted font-semibold">
                <span>{t('recap.netSavings', 'Net Savings')}</span>
                <Badge
                  variant={recap.summary.netSavingsMinor >= 0 ? 'success' : 'danger'}
                  size="sm"
                  className="tabular-nums"
                >
                  {recap.summary.savingsRatePercent}%
                </Badge>
              </div>
              <Amount
                minor={recap.summary.netSavingsMinor}
                currency={baseCurrency}
                tone={recap.summary.netSavingsMinor < 0 ? 'expense' : 'income'}
                showSign
                className="text-2xl font-bold block tabular-nums whitespace-nowrap"
              />
              <p className="text-xs text-text-muted tabular-nums">
                {recap.summary.transactionCount}{' '}
                {recap.summary.transactionCount === 1
                  ? t('recap.transactionsCountOne', 'transaction')
                  : t('recap.transactionsCount', 'transactions')}
              </p>
            </Card>

            <Card className="p-4 space-y-1.5">
              <div className="flex items-center justify-between text-xs text-text-muted font-semibold">
                <span>{t('recap.biggestDay', 'Biggest Spend Day')}</span>
                <Flame size={15} className="text-warning" aria-hidden="true" />
              </div>
              {recap.biggestDay ? (
                <>
                  <Amount
                    minor={recap.biggestDay.expenseMinor}
                    currency={baseCurrency}
                    tone="expense"
                    showSign={false}
                    className="text-2xl font-bold block tabular-nums whitespace-nowrap"
                  />
                  <p className="text-xs text-text-muted">
                    {formatDayLabel(recap.biggestDay.date, locale)} · {recap.biggestDay.count}{' '}
                    {recap.biggestDay.count === 1
                      ? t('recap.entriesOne', 'entry')
                      : t('recap.entries', 'entries')}
                  </p>
                </>
              ) : (
                <p className="text-sm text-text-muted pt-1">{t('recap.noExpenses', 'No expenses yet')}</p>
              )}
            </Card>
          </div>

          {/* Highlights Row */}
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3.5">
            <Card className="p-4 space-y-1.5">
              <span className="text-xs font-semibold text-text-muted block">
                {t('recap.biggestIncrease', 'Biggest Category Increase')}
              </span>
              {recap.biggestIncreaseCategory ? (
                <div className="flex items-baseline justify-between gap-2">
                  <span className="text-sm font-semibold text-text truncate">
                    {recap.biggestIncreaseCategory.name}
                  </span>
                  <SignedDeltaAmount
                    deltaMinor={recap.biggestIncreaseCategory.deltaMinor}
                    currency={baseCurrency}
                    locale={locale}
                    hideBalances={hideBalances}
                    tone="expense"
                  />
                </div>
              ) : (
                <p className="text-xs text-text-muted">{t('recap.noIncrease', 'No spending increase')}</p>
              )}
            </Card>

            <Card className="p-4 space-y-1.5">
              <span className="text-xs font-semibold text-text-muted block">
                {t('recap.biggestDecrease', 'Biggest Category Drop')}
              </span>
              {recap.biggestDecreaseCategory ? (
                <div className="flex items-baseline justify-between gap-2">
                  <span className="text-sm font-semibold text-text truncate">
                    {recap.biggestDecreaseCategory.name}
                  </span>
                  <SignedDeltaAmount
                    deltaMinor={recap.biggestDecreaseCategory.deltaMinor}
                    currency={baseCurrency}
                    locale={locale}
                    hideBalances={hideBalances}
                    tone="income"
                  />
                </div>
              ) : (
                <p className="text-xs text-text-muted">{t('recap.noDecrease', 'No spending drop')}</p>
              )}
            </Card>

            <Card className="p-4 space-y-1.5">
              <span className="text-xs font-semibold text-text-muted block">
                {t('recap.biggestExpense', 'Largest Single Expense')}
              </span>
              {recap.biggestExpense ? (
                <div className="flex items-baseline justify-between gap-2">
                  <span className="text-sm font-semibold text-text truncate">
                    {recap.biggestExpense.payee ||
                      recap.biggestExpense.categoryName ||
                      t('recap.expenseFallback', 'Expense')}
                  </span>
                  <Amount
                    minor={recap.biggestExpense.amountMinor}
                    currency={baseCurrency}
                    tone="expense"
                    showSign={false}
                    className="text-sm font-bold shrink-0 tabular-nums whitespace-nowrap"
                  />
                </div>
              ) : (
                <p className="text-xs text-text-muted">{t('recap.noExpenses', 'No expenses yet')}</p>
              )}
            </Card>
          </div>

          {/* Breakdown & Activity Grid */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            {/* Top Categories */}
            <Card className="p-4 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <h2 className="text-sm font-bold text-text">
                  {t('recap.topCategories', 'Top Spending Categories')}
                </h2>
                <Link
                  to="/reports/categories"
                  className="text-xs font-semibold text-primary hover:underline whitespace-nowrap"
                >
                  {t('recap.viewAll', 'View all')}
                </Link>
              </div>
              {recap.topCategories.length === 0 ? (
                <p className="text-xs text-text-muted">{t('reports.noDataForPeriod', 'No category data recorded for this month.')}</p>
              ) : (
                <div className="space-y-3">
                  {recap.topCategories.map((cat) => (
                    <div key={cat.categoryId} className="space-y-1">
                      <div className="flex items-center justify-between gap-2 text-xs">
                        <span className="font-medium text-text truncate flex items-center gap-2 min-w-0">
                          <span
                            className="w-2.5 h-2.5 rounded-full shrink-0"
                            style={{ backgroundColor: cat.color || 'hsl(var(--color-primary))' }}
                            aria-hidden="true"
                          />
                          <span className="truncate">{cat.name}</span>
                        </span>
                        <span className="flex items-center gap-2 shrink-0 tabular-nums">
                          <span className="text-text-muted">{cat.percentage}%</span>
                          <Amount
                            minor={cat.amountMinor}
                            currency={baseCurrency}
                            showSign={false}
                            className="font-semibold text-text whitespace-nowrap"
                          />
                        </span>
                      </div>
                      <ProgressBar value={cat.percentage} max={100} size="sm" />
                    </div>
                  ))}
                </div>
              )}
            </Card>

            {/* Top Payees */}
            <Card className="p-4 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <h2 className="text-sm font-bold text-text flex items-center gap-1.5">
                  <Store size={15} className="text-primary" aria-hidden="true" />
                  <span>{t('reports.topPayees', 'Top Payees / Merchants')}</span>
                </h2>
                <Link
                  to="/reports/description"
                  className="text-xs font-semibold text-primary hover:underline whitespace-nowrap"
                >
                  {t('recap.viewAll', 'View all')}
                </Link>
              </div>
              {recap.topPayees.length === 0 ? (
                <p className="text-xs text-text-muted">{t('reports.noPayeeData', 'No expense payees in this period.')}</p>
              ) : (
                <div className="divide-y divide-border/50">
                  {recap.topPayees.map((payee) => (
                    <div
                      key={payee.payee}
                      className="py-2 first:pt-0 last:pb-0 flex items-center justify-between gap-2 text-xs"
                    >
                      <div className="min-w-0">
                        <p className="font-medium text-text truncate">{payee.payee}</p>
                        <p className="text-text-muted">
                          {payee.count}{' '}
                          {payee.count === 1
                            ? t('recap.entriesOne', 'entry')
                            : t('recap.entries', 'entries')}
                        </p>
                      </div>
                      <Amount
                        minor={payee.amountMinor}
                        currency={baseCurrency}
                        showSign={false}
                        className="font-semibold text-text shrink-0 tabular-nums whitespace-nowrap"
                      />
                    </div>
                  ))}
                </div>
              )}
            </Card>
          </div>

          {/* Budgets & Bills Row */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            <Card className="p-4 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <h2 className="text-sm font-bold text-text flex items-center gap-1.5">
                  <Target size={15} className="text-primary" aria-hidden="true" />
                  <span>{t('recap.budgetScore', 'Budget Score')}</span>
                </h2>
                <Link
                  to="/budgets"
                  className="text-xs font-semibold text-primary hover:underline whitespace-nowrap"
                >
                  {t('recap.openBudgets', 'Budgets')}
                </Link>
              </div>
              {recap.budgetSummary.totalBudgets === 0 ? (
                <p className="text-xs text-text-muted">
                  {t('recap.noBudgets', 'No active budgets for this period.')}
                </p>
              ) : (
                <div className="space-y-3">
                  <div className="flex items-center gap-2 flex-wrap">
                    <Badge variant="success" size="sm">
                      {recap.budgetSummary.onTrackCount} {t('recap.onTrack', 'on track')}
                    </Badge>
                    {recap.budgetSummary.warningCount > 0 && (
                      <Badge variant="warning" size="sm">
                        {recap.budgetSummary.warningCount} {t('recap.nearLimit', 'near limit')}
                      </Badge>
                    )}
                    {recap.budgetSummary.overCount > 0 && (
                      <Badge variant="danger" size="sm">
                        {recap.budgetSummary.overCount} {t('recap.overBudget', 'over')}
                      </Badge>
                    )}
                  </div>
                  <div className="space-y-2.5">
                    {recap.budgetSummary.items.slice(0, 4).map((item) => (
                      <div key={item.budgetId} className="space-y-1">
                        <div className="flex items-center justify-between gap-2 text-xs">
                          <span className="font-medium text-text truncate">{item.categoryName}</span>
                          <span className="text-text-muted tabular-nums whitespace-nowrap">
                            {Math.round(item.status.percentUsed)}%
                          </span>
                        </div>
                        <ProgressBar
                          value={Math.min(100, item.status.percentUsed)}
                          max={100}
                          size="sm"
                          tone={
                            item.status.status === 'over'
                              ? 'danger'
                              : item.status.status === 'warning'
                                ? 'warning'
                                : 'primary'
                          }
                        />
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </Card>

            <Card className="p-4 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <h2 className="text-sm font-bold text-text flex items-center gap-1.5">
                  <Receipt size={15} className="text-primary" aria-hidden="true" />
                  <span>{t('recap.billsSummary', 'Bills & Recurring')}</span>
                </h2>
                <Link
                  to="/bills"
                  className="text-xs font-semibold text-primary hover:underline whitespace-nowrap"
                >
                  {t('recap.openBills', 'Bills')}
                </Link>
              </div>
              {recap.billsSummary.totalDue === 0 ? (
                <p className="text-xs text-text-muted">
                  {t('recap.noBills', 'No recurring bills scheduled in this period.')}
                </p>
              ) : (
                <div className="grid grid-cols-3 gap-2 text-center">
                  <div className="rounded-xl bg-surface-overlay p-3">
                    <span className="text-lg font-bold text-text block tabular-nums">
                      {recap.billsSummary.totalDue}
                    </span>
                    <span className="text-xs text-text-muted">{t('recap.billsDue', 'Due')}</span>
                  </div>
                  <div className="rounded-xl bg-surface-overlay p-3">
                    <span className="text-lg font-bold text-income block tabular-nums">
                      {recap.billsSummary.paidCount}
                    </span>
                    <span className="text-xs text-text-muted">{t('recap.billsPaid', 'Paid')}</span>
                  </div>
                  <div className="rounded-xl bg-surface-overlay p-3">
                    <span className="text-lg font-bold text-expense block tabular-nums">
                      {recap.billsSummary.missedCount}
                    </span>
                    <span className="text-xs text-text-muted">{t('recap.billsMissed', 'Unpaid')}</span>
                  </div>
                </div>
              )}
            </Card>
          </div>
        </>
      )}
    </Page>
  )
}

function SignedDeltaAmount({
  deltaMinor,
  currency,
  locale,
  hideBalances,
  tone,
}: {
  deltaMinor: number
  currency: string
  locale: string
  hideBalances: boolean
  tone: 'income' | 'expense'
}) {
  const colorClass = tone === 'income' ? 'text-income' : 'text-expense'
  if (hideBalances) {
    return (
      <span
        className={`text-sm font-bold shrink-0 font-mono tracking-widest select-none ${colorClass}`}
        aria-label="Hidden Balance"
      >
        ••••••
      </span>
    )
  }
  const formatted = formatMoney(Math.abs(deltaMinor), currency, locale)
  const sign = deltaMinor > 0 ? '+' : deltaMinor < 0 ? '-' : ''
  return (
    <span className={`text-sm font-bold shrink-0 tabular-nums whitespace-nowrap ${colorClass}`}>
      {sign}
      {formatted}
    </span>
  )
}

function DeltaLine({
  deltaMinor,
  percent,
  currency,
  locale,
  hideBalances,
  goodWhenPositive,
}: {
  deltaMinor: number
  percent: number | null
  currency: string
  locale: string
  hideBalances: boolean
  goodWhenPositive: boolean
}) {
  const { t } = useTranslation()
  if (deltaMinor === 0) {
    return <p className="text-xs text-text-muted">{t('recap.noChange', 'No change vs prior period')}</p>
  }
  const isPositive = deltaMinor > 0
  const isGood = goodWhenPositive ? isPositive : !isPositive
  const colorClass = isGood ? 'text-income' : 'text-expense'
  if (hideBalances) {
    return (
      <p
        className={`text-xs font-medium font-mono tracking-widest select-none ${colorClass}`}
        aria-label="Hidden Balance"
      >
        ••••••
      </p>
    )
  }
  const formatted = formatMoney(Math.abs(deltaMinor), currency, locale)
  const sign = isPositive ? '+' : '-'
  return (
    <p className={`text-xs font-medium tabular-nums whitespace-nowrap ${colorClass}`}>
      {sign}
      {formatted}
      {percent !== null ? ` (${sign}${Math.abs(percent)}%)` : ''}
    </p>
  )
}
