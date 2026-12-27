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
          {/* Hero KPI Strip — Income & Expense side by side, matching Summary */}
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5 sm:gap-3.5">
            <Card className="px-2.5 py-3 sm:p-4 rounded-2xl space-y-1.5 min-w-0 overflow-hidden">
              <div className="flex items-center justify-between gap-1 text-xs text-text-muted font-semibold">
                <span className="truncate">{t('reports.totalIncome', 'Income')}</span>
                <div className="w-7 h-7 sm:w-8 sm:h-8 rounded-xl bg-success/10 text-success flex items-center justify-center shrink-0">
                  <TrendingUp size={14} aria-hidden="true" />
                </div>
              </div>
              <Amount
                minor={recap.summary.incomeMinor}
                currency={baseCurrency}
                tone="income"
                showSign={false}
                className="text-[12px] min-[400px]:text-sm sm:text-xl font-bold block tabular-nums whitespace-nowrap"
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

            <Card className="px-2.5 py-3 sm:p-4 rounded-2xl space-y-1.5 min-w-0 overflow-hidden">
              <div className="flex items-center justify-between gap-1 text-xs text-text-muted font-semibold">
                <span className="truncate">{t('reports.totalExpense', 'Expense')}</span>
                <div className="w-7 h-7 sm:w-8 sm:h-8 rounded-xl bg-danger/10 text-danger flex items-center justify-center shrink-0">
                  <TrendingDown size={14} aria-hidden="true" />
                </div>
              </div>
              <Amount
                minor={recap.summary.expenseMinor}
                currency={baseCurrency}
                tone="expense"
                showSign={recap.summary.expenseMinor > 0}
                className="text-[12px] min-[400px]:text-sm sm:text-xl font-bold block tabular-nums whitespace-nowrap"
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

            <Card variant="hero" className="col-span-2 sm:col-span-1 p-4 rounded-2xl space-y-1.5 min-w-0">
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
                className="text-2xl sm:text-xl xl:text-2xl font-bold block tabular-nums whitespace-nowrap"
              />
              <p className="text-xs text-text-muted tabular-nums">
                {recap.summary.transactionCount}{' '}
                {recap.summary.transactionCount === 1
                  ? t('recap.transactionsCountOne', 'transaction')
                  : t('recap.transactionsCount', 'transactions')}
              </p>
            </Card>
          </div>

          {/* Single merged Highlights card */}
          <Card className="p-4 rounded-2xl space-y-3" data-testid="recap-highlights-card">
            <h2 className="text-sm font-bold text-text flex items-center gap-1.5">
              <Sparkles size={15} className="text-primary" aria-hidden="true" />
              <span>{t('recap.highlights', 'Highlights')}</span>
            </h2>
            <div className="divide-y divide-border/50">
              {/* Biggest Spend Day */}
              <div className="py-2.5 first:pt-0 last:pb-0 flex items-center justify-between gap-3">
                <div className="flex items-center gap-2.5 min-w-0">
                  <div className="w-8 h-8 rounded-xl bg-warning/10 text-warning flex items-center justify-center shrink-0">
                    <Flame size={15} aria-hidden="true" />
                  </div>
                  <div className="min-w-0">
                    <p className="text-xs font-semibold text-text-muted">
                      {t('recap.biggestDay', 'Biggest Spend Day')}
                    </p>
                    {recap.biggestDay ? (
                      <p className="text-sm font-semibold text-text truncate">
                        {formatDayLabel(recap.biggestDay.date, locale)} · {recap.biggestDay.count}{' '}
                        {recap.biggestDay.count === 1
                          ? t('recap.entriesOne', 'entry')
                          : t('recap.entries', 'entries')}
                      </p>
                    ) : (
                      <p className="text-xs text-text-muted">{t('recap.noExpenses', 'No expenses yet')}</p>
                    )}
                  </div>
                </div>
                {recap.biggestDay && (
                  <Amount
                    minor={recap.biggestDay.expenseMinor}
                    currency={baseCurrency}
                    tone="expense"
                    showSign={false}
                    className="text-sm font-bold shrink-0 tabular-nums whitespace-nowrap"
                  />
                )}
              </div>

              {/* Biggest Category Increase */}
              <div className="py-2.5 first:pt-0 last:pb-0 flex items-center justify-between gap-3">
                <div className="flex items-center gap-2.5 min-w-0">
                  <div className="w-8 h-8 rounded-xl bg-danger/10 text-danger flex items-center justify-center shrink-0">
                    <TrendingUp size={15} aria-hidden="true" />
                  </div>
                  <div className="min-w-0">
                    <p className="text-xs font-semibold text-text-muted">
                      {t('recap.biggestIncrease', 'Biggest Category Increase')}
                    </p>
                    {recap.biggestIncreaseCategory ? (
                      <p className="text-sm font-semibold text-text truncate">
                        {recap.biggestIncreaseCategory.name}
                      </p>
                    ) : (
                      <p className="text-xs text-text-muted">{t('recap.noIncrease', 'No spending increase')}</p>
                    )}
                  </div>
                </div>
                {recap.biggestIncreaseCategory && (
                  <SignedDeltaAmount
                    deltaMinor={recap.biggestIncreaseCategory.deltaMinor}
                    currency={baseCurrency}
                    locale={locale}
                    hideBalances={hideBalances}
                    tone="expense"
                  />
                )}
              </div>

              {/* Biggest Category Drop */}
              <div className="py-2.5 first:pt-0 last:pb-0 flex items-center justify-between gap-3">
                <div className="flex items-center gap-2.5 min-w-0">
                  <div className="w-8 h-8 rounded-xl bg-success/10 text-success flex items-center justify-center shrink-0">
                    <TrendingDown size={15} aria-hidden="true" />
                  </div>
                  <div className="min-w-0">
                    <p className="text-xs font-semibold text-text-muted">
                      {t('recap.biggestDecrease', 'Biggest Category Drop')}
                    </p>
                    {recap.biggestDecreaseCategory ? (
                      <p className="text-sm font-semibold text-text truncate">
                        {recap.biggestDecreaseCategory.name}
                      </p>
                    ) : (
                      <p className="text-xs text-text-muted">{t('recap.noDecrease', 'No spending drop')}</p>
                    )}
                  </div>
                </div>
                {recap.biggestDecreaseCategory && (
                  <SignedDeltaAmount
                    deltaMinor={recap.biggestDecreaseCategory.deltaMinor}
                    currency={baseCurrency}
                    locale={locale}
                    hideBalances={hideBalances}
                    tone="income"
                  />
                )}
              </div>

              {/* Largest Single Expense */}
              <div className="py-2.5 first:pt-0 last:pb-0 flex items-center justify-between gap-3">
                <div className="flex items-center gap-2.5 min-w-0">
                  <div className="w-8 h-8 rounded-xl bg-primary/10 text-primary flex items-center justify-center shrink-0">
                    <Receipt size={15} aria-hidden="true" />
                  </div>
                  <div className="min-w-0">
                    <p className="text-xs font-semibold text-text-muted">
                      {t('recap.biggestExpense', 'Largest Single Expense')}
                    </p>
                    {recap.biggestExpense ? (
                      <p className="text-sm font-semibold text-text truncate">
                        {recap.biggestExpense.payee ||
                          recap.biggestExpense.categoryName ||
                          t('recap.expenseFallback', 'Expense')}
                      </p>
                    ) : (
                      <p className="text-xs text-text-muted">{t('recap.noExpenses', 'No expenses yet')}</p>
                    )}
                  </div>
                </div>
                {recap.biggestExpense && (
                  <Amount
                    minor={recap.biggestExpense.amountMinor}
                    currency={baseCurrency}
                    tone="expense"
                    showSign={false}
                    className="text-sm font-bold shrink-0 tabular-nums whitespace-nowrap"
                  />
                )}
              </div>
            </div>
          </Card>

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
              {recap.billsSummary.totalDue === 0 && recap.upcomingDues.length === 0 ? (
                <p className="text-xs text-text-muted">
                  {t('recap.noBills', 'No recurring bills scheduled in this period.')}
                </p>
              ) : (
                <div className="space-y-3">
                  {recap.billsSummary.totalDue > 0 && (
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

                  <div className="border-t border-border/50 pt-3 space-y-2" data-testid="recap-upcoming-dues">
                    <h3 className="text-xs font-semibold text-text-muted">
                      {t('recap.upcomingDues', 'Upcoming (next 30 days)')}
                    </h3>
                    {recap.upcomingDues.length === 0 ? (
                      <p className="text-xs text-text-muted">
                        {t('recap.noUpcomingDues', 'No upcoming bills in the next 30 days.')}
                      </p>
                    ) : (
                      <div className="divide-y divide-border/50">
                        {recap.upcomingDues.slice(0, 5).map((due) => (
                          <div
                            key={`${due.ruleId}-${due.dueDate}`}
                            className="py-2 first:pt-0 last:pb-0 flex items-center justify-between gap-2 text-xs"
                          >
                            <div className="min-w-0">
                              <p className="font-medium text-text truncate">{due.title}</p>
                              <p className="text-text-muted">{formatDayLabel(due.dueDate, locale)}</p>
                            </div>
                            <Amount
                              minor={due.amountMinor}
                              currency={baseCurrency}
                              tone={due.type === 'income' ? 'income' : 'neutral'}
                              showSign={false}
                              className="font-semibold shrink-0 tabular-nums whitespace-nowrap"
                            />
                          </div>
                        ))}
                        {recap.upcomingDues.length > 5 && (
                          <p className="pt-2 text-xs text-text-muted">
                            {t('recap.moreUpcomingDues', '+{{count}} more scheduled', {
                              count: recap.upcomingDues.length - 5,
                            })}
                          </p>
                        )}
                      </div>
                    )}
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
    <p className={`text-xs font-medium tabular-nums flex flex-wrap items-baseline gap-x-1 ${colorClass}`}>
      <span className="whitespace-nowrap">
        {sign}
        {formatted}
      </span>
      {percent !== null && (
        <span className="whitespace-nowrap">
          ({sign}
          {Math.abs(percent)}%)
        </span>
      )}
    </p>
  )
}
