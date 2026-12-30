import { useCallback, useEffect, useMemo, useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { useTranslation } from 'react-i18next'
import { BarChart, Bar, XAxis, Tooltip, ResponsiveContainer } from 'recharts'
import { db } from '../../../db/db'
import { netWorth } from '../../../domain/balance'
import { periodFor } from '../../../domain/dates'
import { calculatePeriodSummary } from '../../../domain/reports'
import { calculateGoalProgress } from '../../../domain/goals'
import { useFxRatesMap } from '../../fx/hooks/useFxRatesMap'
import { useSettingsStore } from '../../settings/stores/settingsStore'
import { useAuthStore } from '../../auth/stores/authStore'
import {
  CHART_BAR_CURSOR,
  CHART_COLORS,
  CHART_TOOLTIP_ITEM_STYLE,
  CHART_TOOLTIP_LABEL_STYLE,
  CHART_TOOLTIP_STYLE,
} from '../../../ui/chartTheme'
import { formatMoney } from '../../../lib/money'
import { cn } from '../../../lib/cn'
import { useReducedMotion } from '../../../lib/reducedMotion'
import {
  Page,
  Card,
  Amount,
  Button,
  ProgressBar,
  EmptyState,
  SkeletonCard,
  SkeletonRow,
  PullToRefresh,
  useScrollDirection,
} from '../../../ui'
import { TransactionRow } from '../components/TransactionRow'
import { DailyHeader } from '../components/DailyHeader'
import { FilterBar } from '../components/FilterBar'
import { BulkActionBar } from '../components/BulkActionBar'
import { BulkEditModal } from '../components/BulkEditModal'
import { DuplicateScannerModal } from '../components/DuplicateScannerModal'
import { TransactionFilterModal } from '../components/TransactionFilterModal'
import { ReminderBanners } from '../../notifications/components/ReminderBanners'
import { Receipt } from 'lucide-react'
import { useTransactionList } from '../hooks/useTransactionList'

function formatMonthShort(ym: string, locale: string): string {
  const [y, m] = ym.split('-').map(Number)
  if (!y || !m) return ym
  return new Date(y, m - 1, 1).toLocaleDateString(locale || 'en', {
    month: 'short',
    year: '2-digit',
  })
}

export default function TransactionListScreen() {
  const { t } = useTranslation()
  const list = useTransactionList()
  const { hideBalances, useMarketValueInNetWorth } = useSettingsStore()
  const profile = useAuthStore((s) => s.profile)
  const { convertToSync } = useFxRatesMap()
  const reduceMotion = useReducedMotion()
  const { isHidden: isHeaderHidden } = useScrollDirection('main-content')
  const [dailyHeaderHeight, setDailyHeaderHeight] = useState(148)

  const railMeta = useLiveQuery(async () => {
    const [goals, goalContributions] = await Promise.all([
      db.goals.filter((g) => !g.deletedAt).toArray(),
      db.goalContributions.filter((c) => !c.deletedAt).toArray(),
    ])
    return { goals, goalContributions }
  }, [])

  const getBaseAmount = useCallback(
    (minor: number, currency: string) => convertToSync(minor, currency, list.baseCurrency) ?? 0,
    [convertToSync, list.baseCurrency],
  )

  const railNetWorth = useMemo(() => {
    if (!list.accounts || !list.allTransactions) return { netWorth: 0, assets: 0, liabilities: 0 }
    return netWorth(
      list.accounts,
      list.allTransactions,
      getBaseAmount,
      undefined,
      useMarketValueInNetWorth,
    )
  }, [list.accounts, list.allTransactions, getBaseAmount, useMarketValueInNetWorth])

  const railMonthSummary = useMemo(() => {
    if (!list.allTransactions) return { incomeMinor: 0, expenseMinor: 0 }
    const { start, end } = periodFor(list.todayStr, profile?.monthStartDay ?? 1)
    return calculatePeriodSummary(list.allTransactions, start, end)
  }, [list.allTransactions, list.todayStr, profile?.monthStartDay])

  const topRailGoal = useMemo(() => {
    const g = railMeta?.goals?.[0]
    if (!g) return null
    const progress = calculateGoalProgress(
      g,
      railMeta?.goalContributions ?? [],
      undefined,
      list.todayStr,
    )
    return { goal: g, progress }
  }, [railMeta, list.todayStr])

  useEffect(() => {
    const el = document.querySelector('[data-testid="daily-sticky-header"]') as HTMLElement | null
    if (!el) return
    const update = () => {
      if (el.offsetHeight > 0) setDailyHeaderHeight(el.offsetHeight)
    }
    update()
    if (typeof ResizeObserver === 'undefined') return
    const ro = new ResizeObserver(update)
    ro.observe(el)
    return () => ro.disconnect()
  }, [list.isLoading, list.isYearlyView, list.headerSummary.label])

  if (list.isLoading) {
    return (
      <Page width="wide" className="space-y-3">
        <SkeletonCard className="h-28 rounded-[16px]" />
        {[0, 1].map((idx) => (
          <div key={idx} className="rounded-[16px] border border-border overflow-hidden">
            <div className="flex items-center justify-between px-4 py-2.5 bg-day-header border-b border-border/80">
              <div className="h-4 w-28 skeleton-shimmer rounded-md" />
              <div className="h-3.5 w-20 skeleton-shimmer rounded-md" />
            </div>
            <div className="bg-surface-elevated divide-y divide-border/50">
              <SkeletonRow />
              <SkeletonRow />
            </div>
          </div>
        ))}
      </Page>
    )
  }

  return (
    <PullToRefresh onRefresh={list.handleRefresh}>
      <Page width="wide" className="space-y-1.5 md:space-y-3 pt-0 sm:pt-0">
        {/* Sticky Daily Header */}
        <DailyHeader
          monthCursor={list.monthCursor}
          monthCursorLabel={list.monthCursorLabel}
          dateFrom={list.dateFrom}
          dateTo={list.dateTo}
          onStepMonth={list.stepMonthFilter}
          onSelectMonth={list.applyMonthFilter}
          onClearMonth={() => {
            list.setDateFrom('')
            list.setDateTo('')
          }}
          isSearchVisible={list.isSearchVisible}
          searchQuery={list.searchQuery}
          onToggleSearch={() => list.setIsSearchVisible((v) => !v)}
          hasActiveFilters={list.hasActiveFilters}
          activeFilterCount={list.activeFilterCount}
          onOpenFilterModal={() => list.setIsFilterModalOpen(true)}
          onOpenDuplicateScanner={() => list.setIsDuplicateScannerOpen(true)}
          bookmarks={list.bookmarks}
          onRefreshBookmarks={list.refreshBookmarks}
          onRemoveBookmark={list.handleRemoveBookmark}
          isSelectMode={list.isSelectMode}
          onToggleSelectMode={() => {
            list.setIsSelectMode(!list.isSelectMode)
            list.setSelectedIds(new Set())
          }}
          hasTransactions={list.filtered.length > 0}
          onExportCSV={list.handleExportCSV}
          recordCount={list.headerSummary.count}
          incomeMinor={list.headerSummary.incomeMinor}
          expenseMinor={list.headerSummary.expenseMinor}
          netMinor={list.headerSummary.netMinor}
          summaryLabel={list.headerSummary.label}
          summaryScope={list.summaryScope}
          onToggleSummaryScope={
            list.activeView === 'daily'
              ? () => list.setSummaryScope((prev) => (prev === 'month' ? 'day' : 'month'))
              : undefined
          }
          isYearlyView={list.isYearlyView}
          baseCurrency={list.baseCurrency}
          locale={list.locale}
        />

        <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-start">
          <div className="xl:col-span-9 flex flex-col gap-2 md:gap-3">
            <ReminderBanners surface="list" />
            <FilterBar
              isSearchVisible={list.isSearchVisible}
              searchQuery={list.searchQuery}
              onSearchChange={list.setSearchQuery}
              dateFrom={list.dateFrom}
              dateTo={list.dateTo}
              todayStr={list.todayStr}
              availableYears={list.availableYears}
              onApplyPreset={list.applyDatePreset}
              typeFilter={list.typeFilter}
              onClearType={() => list.setTypeFilter('all')}
              accountFilter={list.accountFilter}
              onClearAccount={() => list.setAccountFilter('all')}
              categoryFilter={list.categoryFilter}
              onClearCategory={() => list.setCategoryFilter('all')}
              onClearDates={() => {
                list.setDateFrom('')
                list.setDateTo('')
              }}
              onClearAll={list.clearAllFilters}
              accountMap={list.accountMap}
              categoryMap={list.categoryMap}
              hasActiveFilters={list.hasActiveFilters}
            />

            {list.isSelectMode && (
              <BulkActionBar
                selectedCount={list.selectedIds.size}
                totalCount={list.filtered.length}
                onSelectAll={list.selectAll}
                onBulkEdit={() => list.setIsBulkEditOpen(true)}
                onBulkDelete={() => void list.handleBulkDelete()}
                isHeaderHidden={isHeaderHidden}
              />
            )}

            {list.activeView === 'monthly' ? (
              list.monthlyRollups.length === 0 ? (
                <EmptyState
                  icon={<Receipt size={28} />}
                  title={t('transactions.firstExpenseTitle', 'Add your first expense')}
                  description={t(
                    'transactions.firstExpenseDesc',
                    'Tap below to log your first expense or income (e.g. ₹120 Coffee via UPI).',
                  )}
                  actionLabel={t('transactions.addFirstExpense', 'Add your first expense')}
                  onAction={() => list.navigate('/transactions/new?type=expense')}
                />
              ) : (
                <Card className="p-0 overflow-hidden divide-y divide-border/50 rounded-2xl border border-border">
                  {list.monthlyRollups.map((m) => (
                    <button
                      key={m.ym}
                      type="button"
                      onClick={() => {
                        list.applyMonthFilter(m.ym)
                        list.navigate('/transactions?view=daily')
                      }}
                      className="w-full px-3 sm:px-4 py-3 grid grid-cols-[minmax(4.25rem,auto)_minmax(0,1fr)_minmax(0,1fr)] items-center gap-x-2 hover:bg-surface-overlay/70 active:scale-[0.98] transition-all text-left"
                    >
                      <div className="min-w-0">
                        <span className="text-sm sm:text-[15px] font-bold text-text block whitespace-nowrap">
                          {formatMonthShort(m.ym, list.locale)}
                        </span>
                        <span className="text-xs text-text-muted whitespace-nowrap">
                          {m.count} {t('transactions.records', 'records')}
                        </span>
                      </div>
                      <span className="text-right text-xs min-[380px]:text-[13px] sm:text-sm font-bold tabular-nums whitespace-nowrap text-income">
                        +{formatMoney(m.incomeMinor, list.baseCurrency, list.locale)}
                      </span>
                      <span className="text-right text-xs min-[380px]:text-[13px] sm:text-sm font-bold tabular-nums whitespace-nowrap text-expense">
                        -{formatMoney(m.expenseMinor, list.baseCurrency, list.locale)}
                      </span>
                    </button>
                  ))}
                </Card>
              )
            ) : list.isYearlyView ? (
              <Card variant="hero" className="p-3 sm:p-5 space-y-3">
                <div className="flex items-center justify-between border-b border-border/50 pb-2">
                  <h3 className="text-sm font-bold text-text">
                    {t('transactions.yearlyOverview', 'Year Summary')}
                  </h3>
                  <span className="text-xs text-text-muted tabular-nums">
                    {list.headerSummary.count} {t('transactions.records', 'records')}
                  </span>
                </div>
                <div
                  data-testid="yearly-summary-values"
                  className="grid grid-cols-3 divide-x divide-border/60 rounded-xl bg-surface-elevated/75 border border-border/60 text-center items-center overflow-x-auto"
                >
                  <div className="px-0.5 py-2 sm:p-3 min-w-0">
                    <span className="text-xs text-text-muted block truncate">
                      {t('reports.income', 'Income')}
                    </span>
                    <span
                      aria-label={`${t('reports.income', 'Income')}: ${formatMoney(list.headerSummary.incomeMinor, list.baseCurrency, list.locale)}`}
                      className="block min-w-0"
                    >
                      <Amount
                        minor={list.headerSummary.incomeMinor}
                        currency={list.baseCurrency}
                        tone="income"
                        showSign={true}
                        className="text-xs sm:text-base font-bold block tabular-nums whitespace-nowrap"
                      />
                    </span>
                  </div>
                  <div className="px-0.5 py-2 sm:p-3 min-w-0">
                    <span className="text-xs text-text-muted block truncate">
                      {t('reports.expenses', 'Expenses')}
                    </span>
                    <span
                      aria-label={`${t('reports.expenses', 'Expenses')}: ${formatMoney(list.headerSummary.expenseMinor, list.baseCurrency, list.locale)}`}
                      className="block min-w-0"
                    >
                      <Amount
                        minor={list.headerSummary.expenseMinor}
                        currency={list.baseCurrency}
                        tone="expense"
                        showSign={true}
                        className="text-xs sm:text-base font-bold block tabular-nums whitespace-nowrap"
                      />
                    </span>
                  </div>
                  <div className="px-0.5 py-2 sm:p-3 min-w-0">
                    <span className="text-xs text-text-muted block truncate">
                      {t('accounts.totalShort', 'Net Total')}
                    </span>
                    <span
                      aria-label={`${t('accounts.totalShort', 'Net Total')}: ${formatMoney(list.headerSummary.netMinor, list.baseCurrency, list.locale)}`}
                      className="block min-w-0"
                    >
                      <Amount
                        minor={list.headerSummary.netMinor}
                        currency={list.baseCurrency}
                        tone={
                          list.headerSummary.netMinor > 0
                            ? 'income'
                            : list.headerSummary.netMinor < 0
                              ? 'expense'
                              : 'neutral'
                        }
                        showSign={true}
                        className={cn(
                          'text-xs sm:text-base font-bold block tabular-nums whitespace-nowrap',
                          list.headerSummary.netMinor < 0 ? 'text-expense' : 'text-text',
                        )}
                      />
                    </span>
                  </div>
                </div>
                {list.monthlyRollups.length > 0 && (
                  <div className="divide-y divide-border/50 pt-1">
                    {list.monthlyRollups.map((m) => (
                      <button
                        key={m.ym}
                        type="button"
                        onClick={() => {
                          list.applyMonthFilter(m.ym)
                          list.navigate('/transactions?view=daily')
                        }}
                        className="w-full py-2.5 grid grid-cols-[minmax(3.75rem,auto)_minmax(0,1fr)_minmax(0,1fr)] items-center gap-x-2 hover:bg-surface-overlay/50 px-1.5 sm:px-2 rounded-lg transition-colors text-left"
                      >
                        <span className="text-xs sm:text-[13px] font-bold text-text whitespace-nowrap min-w-0">
                          {formatMonthShort(m.ym, list.locale)}
                        </span>
                        <span className="text-right text-xs min-[380px]:text-[13px] sm:text-sm font-bold tabular-nums whitespace-nowrap text-income">
                          +{formatMoney(m.incomeMinor, list.baseCurrency, list.locale)}
                        </span>
                        <span className="text-right text-xs min-[380px]:text-[13px] sm:text-sm font-bold tabular-nums whitespace-nowrap text-expense">
                          -{formatMoney(m.expenseMinor, list.baseCurrency, list.locale)}
                        </span>
                      </button>
                    ))}
                  </div>
                )}
              </Card>
            ) : list.groupedByDay.length === 0 ? (
              list.hasOlderTransactions ? (
                <EmptyState
                  icon={<Receipt size={28} />}
                  title={t('transactions.noneInRecentWindow', 'No transactions in the recent window')}
                  description={t(
                    'transactions.olderAvailableDesc',
                    'Older transactions exist earlier in your history.',
                  )}
                  actionLabel={t('transactions.loadOlder', 'Load older transactions')}
                  onAction={list.loadOlderMonth}
                  className="py-16"
                />
              ) : (
                <EmptyState
                  icon={<Receipt size={28} />}
                  title={
                    list.hasActiveFilters
                      ? t('transactions.noMatches', 'No matching transactions')
                      : t('transactions.firstExpenseTitle', 'Add your first expense')
                  }
                  description={
                    list.hasActiveFilters
                      ? t('transactions.tryAdjustingFilters', 'Try adjusting your search query or active filters.')
                      : t(
                          'transactions.firstExpenseDesc',
                          'Tap below to log your first expense or income (e.g. ₹120 Coffee via UPI).',
                        )
                  }
                  actionLabel={
                    list.hasActiveFilters
                      ? t('transactions.clearAll', 'Clear all')
                      : t('transactions.addFirstExpense', 'Add your first expense')
                  }
                  onAction={
                    list.hasActiveFilters
                      ? list.clearAllFilters
                      : () => list.navigate('/transactions/new?type=expense')
                  }
                  className="py-16"
                />
              )
            ) : (
              <>
                <div
                  ref={list.listContainerRef}
                  style={{
                    paddingTop: `${list.paddingTop}px`,
                    paddingBottom: `${list.paddingBottom}px`,
                  }}
                  className="relative"
                >
                  {list.virtualGroups.map((virtualGroup) => {
                    const group = list.groupedByDay[virtualGroup.index]
                    if (!group) return null
                    const parts = list.formatDayParts(group.date)
                    const firstYm = list.groupedByDay[0]?.date.slice(0, 7)
                    const showMonthYear =
                      Boolean(list.dateFrom && list.dateTo && list.dateFrom.slice(0, 7) !== list.dateTo.slice(0, 7)) ||
                      list.groupedByDay.some((g) => g.date.slice(0, 7) !== firstYm) ||
                      (Boolean(firstYm) && firstYm !== list.monthCursor)

                    return (
                      <section
                        key={group.date}
                        data-index={virtualGroup.index}
                        ref={list.groupVirtualizer.measureElement}
                        className="pb-2.5"
                      >
                        <div
                          style={{ top: isHeaderHidden ? '0px' : `${dailyHeaderHeight}px` }}
                          data-testid="day-group-sticky"
                          className="sticky z-10 transition-[top] duration-200 motion-reduce:transition-none"
                        >
                          <div
                            aria-hidden="true"
                            data-testid="day-group-cap"
                            className="pointer-events-none absolute inset-x-0 top-0 h-4 z-0 sticky-card-cap"
                          />
                          <div
                            data-testid="day-group-header"
                            className="relative z-10 flex items-center justify-between gap-2 px-3.5 sm:px-4 py-2.5 bg-day-header border border-border rounded-t-[16px]"
                          >
                            <div className="flex items-center gap-1.5 sm:gap-2 min-w-0 flex-1 overflow-hidden">
                              <span className="text-[15px] font-bold text-text tabular-nums shrink-0">
                                {parts.dayNum}
                              </span>
                              {parts.dayName && (
                                <span className="px-1.5 sm:px-2 py-0.5 rounded-md bg-surface-overlay text-xs font-semibold text-text-muted truncate min-w-0 max-w-[5rem]">
                                  {parts.dayName}
                                </span>
                              )}
                              {showMonthYear && (
                                <span className="text-xs sm:text-[13px] font-medium text-text-muted tabular-nums shrink-0 whitespace-nowrap">
                                  {parts.monthYear}
                                </span>
                              )}
                            </div>
                            <div className="flex items-center gap-1.5 sm:gap-3 text-[13px] font-semibold tabular-nums shrink-0">
                              {group.dayIncomeMinor > 0 && (
                                <span
                                  aria-label={`${t('reports.income', 'Income')}: ${formatMoney(group.dayIncomeMinor, list.baseCurrency, list.locale)}`}
                                  className="whitespace-nowrap"
                                >
                                  <Amount
                                    minor={group.dayIncomeMinor}
                                    currency={list.baseCurrency}
                                    tone="income"
                                    showSign={true}
                                    className="text-[13px] font-semibold tabular-nums"
                                  />
                                </span>
                              )}
                              {group.dayExpenseMinor > 0 && (
                                <span
                                  aria-label={`${t('reports.expenses', 'Expenses')}: ${formatMoney(group.dayExpenseMinor, list.baseCurrency, list.locale)}`}
                                  className="whitespace-nowrap"
                                >
                                  <Amount
                                    minor={group.dayExpenseMinor}
                                    currency={list.baseCurrency}
                                    tone="expense"
                                    showSign={true}
                                    className="text-[13px] font-semibold tabular-nums"
                                  />
                                </span>
                              )}
                            </div>
                          </div>
                        </div>

                        <div className="bg-surface-elevated border-x border-b border-border rounded-b-[16px] overflow-hidden divide-y divide-border/50">
                          {group.items.map((tx) => (
                            <TransactionRow
                              key={tx.id}
                              transaction={tx}
                              category={
                                tx.categoryId
                                  ? list.categoryMap.get(tx.categoryId)
                                  : undefined
                              }
                              account={list.accountMap.get(tx.accountId)}
                              toAccount={
                                tx.toAccountId
                                  ? list.accountMap.get(tx.toAccountId)
                                  : undefined
                              }
                              hasReceipt={list.receiptTxIds.has(tx.id)}
                              isSelectMode={list.isSelectMode}
                              selected={list.selectedIds.has(tx.id)}
                              onSelect={list.toggleSelect}
                              onDelete={list.handleRowDelete}
                              onDuplicate={list.handleRowDuplicate}
                              showActions={true}
                              solidCategoryIcon={true}
                              desktopColumns={true}
                            />
                          ))}
                        </div>
                      </section>
                    )
                  })}
                </div>
                {list.hasOlderTransactions && (
                  <div className="flex justify-center pt-2 pb-4">
                    <Button
                      type="button"
                      variant="secondary"
                      size="sm"
                      onClick={list.loadOlderMonth}
                      data-testid="load-older-transactions"
                    >
                      {t('transactions.loadOlder', 'Load older transactions')}
                    </Button>
                  </div>
                )}
              </>
            )}
          </div>

          {/* Desktop Summary & Quick Filter Rail */}
          <aside
            className={`hidden xl:block xl:col-span-3 space-y-4 sticky transition-[top] duration-200 motion-reduce:transition-none ${
              isHeaderHidden ? 'top-4' : 'top-[8rem]'
            }`}
          >
            {/* Compact Pine Net Worth card (matches Daily desktop mockup) */}
            <Card variant="hero" className="p-4 space-y-3">
              <div className="min-w-0">
                <span className="text-xs font-semibold text-text-muted block">
                  {t('home.totalNetWorth', 'Total Net Worth')}
                </span>
                <div className="mt-0.5 min-w-0">
                  {hideBalances ? (
                    <span className="text-2xl font-bold text-text font-mono tracking-widest select-none block">
                      ••••••
                    </span>
                  ) : (
                    <Amount
                      minor={railNetWorth.netWorth}
                      currency={list.baseCurrency}
                      tone={railNetWorth.netWorth < 0 ? 'expense' : 'neutral'}
                      showSign={railNetWorth.netWorth < 0}
                      className={cn(
                        'text-2xl font-bold tabular-nums break-words block',
                        railNetWorth.netWorth < 0 ? 'text-expense' : 'text-text',
                      )}
                    />
                  )}
                </div>
              </div>
              <div className="flex items-start gap-5 pt-2 border-t border-border/50 text-xs">
                <div className="min-w-0">
                  <span className="text-text-muted block">{t('home.income', 'Income')}</span>
                  <span className="font-bold text-text tabular-nums block mt-0.5">
                    {hideBalances
                      ? '••••'
                      : formatMoney(railMonthSummary.incomeMinor, list.baseCurrency, list.locale)}
                  </span>
                </div>
                <div className="min-w-0">
                  <span className="text-text-muted block">{t('home.spent', 'Spent')}</span>
                  <span className="font-bold text-text tabular-nums block mt-0.5">
                    {hideBalances
                      ? '••••'
                      : formatMoney(railMonthSummary.expenseMinor, list.baseCurrency, list.locale)}
                  </span>
                </div>
              </div>
            </Card>

            {/* Top active Goal card (amber highlight bar matching Daily desktop mockup) */}
            {topRailGoal && (
              <Card className="p-4 space-y-2">
                <div className="flex items-center justify-between gap-2 text-sm">
                  <span className="font-semibold text-text truncate">{topRailGoal.goal.name}</span>
                  <span className="font-bold text-text tabular-nums shrink-0">
                    {Math.round(topRailGoal.progress.percentComplete)}%
                  </span>
                </div>
                <ProgressBar
                  value={topRailGoal.progress.percentComplete}
                  max={100}
                  tone="highlight"
                  size="sm"
                />
                <div className="text-xs text-text-muted flex items-center gap-1 tabular-nums">
                  <Amount
                    minor={topRailGoal.progress.progressMinor}
                    currency={topRailGoal.goal.currency}
                    showSign={false}
                    className="font-medium inline text-xs text-text-muted"
                  />
                  <span>/</span>
                  <Amount
                    minor={topRailGoal.progress.targetMinor}
                    currency={topRailGoal.goal.currency}
                    showSign={false}
                    className="font-medium inline text-xs text-text-muted"
                  />
                </div>
              </Card>
            )}

            <Card className="p-4 rounded-[16px] space-y-3">
              <div className="flex items-center justify-between pb-2 border-b border-border/60">
                <span className="text-xs font-semibold text-text-muted truncate">
                  {list.headerSummary.label}
                </span>
                <span className="text-xs font-mono text-text-muted shrink-0">
                  {list.headerSummary.count} tx
                </span>
              </div>

              <div className="space-y-2 text-xs">
                <div className="flex items-center justify-between">
                  <span className="text-text-muted">{t('reports.income', 'Inflow')}</span>
                  <Amount
                    minor={list.headerSummary.incomeMinor}
                    currency={list.baseCurrency}
                    tone="income"
                    showSign={true}
                    className="font-bold"
                  />
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-text-muted">{t('reports.expenses', 'Outflow')}</span>
                  <Amount
                    minor={list.headerSummary.expenseMinor}
                    currency={list.baseCurrency}
                    tone="expense"
                    showSign={list.headerSummary.expenseMinor > 0}
                    className="font-bold"
                  />
                </div>
                <div className="pt-2 border-t border-border/60 flex items-center justify-between">
                  <span className="font-semibold text-text">{t('reports.net', 'Net')}</span>
                  <Amount
                    minor={list.headerSummary.netMinor}
                    currency={list.baseCurrency}
                    tone={list.headerSummary.netMinor >= 0 ? 'income' : 'expense'}
                    showSign={true}
                    className="font-bold text-sm"
                  />
                </div>
              </div>
            </Card>

            {list.railChartData.length > 1 && (
              <Card className="p-4 rounded-2xl space-y-2.5">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold text-text-muted">
                    {t('transactions.dailyPulse', 'Daily Cashflow Pulse')}
                  </span>
                  <span className="text-xs text-text-muted font-mono">
                    {list.railChartData.length}d
                  </span>
                </div>
                <div className="h-32 w-full">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart
                      data={list.railChartData}
                      margin={{ top: 4, right: 2, left: 2, bottom: 0 }}
                    >
                      <XAxis
                        dataKey="label"
                        tick={{ fontSize: 9, fill: CHART_COLORS.textMuted }}
                        tickLine={false}
                        axisLine={false}
                        stroke={CHART_COLORS.textMuted}
                      />
                      <Tooltip
                        formatter={(val: number) =>
                          formatMoney(val, list.baseCurrency, list.locale)
                        }
                        cursor={CHART_BAR_CURSOR}
                        contentStyle={{
                          ...CHART_TOOLTIP_STYLE,
                          borderRadius: '0.5rem',
                          fontSize: '11px',
                        }}
                        itemStyle={CHART_TOOLTIP_ITEM_STYLE}
                        labelStyle={CHART_TOOLTIP_LABEL_STYLE}
                      />
                      <Bar dataKey="income" name="Income" fill={CHART_COLORS.income} radius={[3, 3, 0, 0]} isAnimationActive={!reduceMotion} />
                      <Bar dataKey="expense" name="Expense" fill={CHART_COLORS.expense} radius={[3, 3, 0, 0]} isAnimationActive={!reduceMotion} />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              </Card>
            )}

            <Card className="p-4 rounded-2xl space-y-3">
              <span className="text-xs font-semibold text-text-muted block">
                {t('transactions.quickType', 'Quick Filter')}
              </span>
              <div className="grid grid-cols-2 gap-1.5">
                {[
                  { id: 'all', label: t('common.all', 'All') },
                  { id: 'expense', label: t('transaction.expense', 'Expense') },
                  { id: 'income', label: t('transaction.income', 'Income') },
                  { id: 'transfer', label: t('transaction.transfer', 'Transfer') },
                ].map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => list.setTypeFilter(opt.id)}
                    className={`px-2.5 py-1.5 rounded-lg text-xs font-medium border text-left transition-colors ${
                      list.typeFilter === opt.id
                        ? 'border-primary bg-primary/10 text-primary font-semibold'
                        : 'border-border bg-surface text-text-muted hover:text-text hover:bg-surface-overlay'
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            </Card>
          </aside>
        </div>

        <TransactionFilterModal
          isOpen={list.isFilterModalOpen}
          onClose={() => list.setIsFilterModalOpen(false)}
          typeFilter={list.typeFilter}
          onTypeChange={list.setTypeFilter}
          accountFilter={list.accountFilter}
          onAccountChange={list.setAccountFilter}
          categoryFilter={list.categoryFilter}
          onCategoryChange={list.setCategoryFilter}
          dateFrom={list.dateFrom}
          onDateFromChange={list.setDateFrom}
          dateTo={list.dateTo}
          onDateToChange={list.setDateTo}
          todayStr={list.todayStr}
          availableYears={list.availableYears}
          onApplyPreset={list.applyDatePreset}
          accounts={list.accounts}
          uniqueCategories={list.uniqueCategories}
          onClearAll={list.clearAllFilters}
          onOpenDuplicateScanner={() => list.setIsDuplicateScannerOpen(true)}
        />

        <BulkEditModal
          isOpen={list.isBulkEditOpen}
          onClose={() => list.setIsBulkEditOpen(false)}
          selectedIds={Array.from(list.selectedIds)}
          onCompleted={() => {
            list.setSelectedIds(new Set())
            list.setIsSelectMode(false)
          }}
        />

        <DuplicateScannerModal
          isOpen={list.isDuplicateScannerOpen}
          onClose={() => list.setIsDuplicateScannerOpen(false)}
        />
      </Page>
    </PullToRefresh>
  )
}
