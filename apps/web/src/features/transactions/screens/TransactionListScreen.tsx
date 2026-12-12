import { useTranslation } from 'react-i18next'
import { BarChart, Bar, XAxis, Tooltip, ResponsiveContainer } from 'recharts'
import {
  CHART_BAR_CURSOR,
  CHART_COLORS,
  CHART_TOOLTIP_ITEM_STYLE,
  CHART_TOOLTIP_LABEL_STYLE,
  CHART_TOOLTIP_STYLE,
} from '../../../ui/chartTheme'
import { formatMoney } from '../../../lib/money'
import {
  Page,
  Card,
  Amount,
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
  const { isHidden: isHeaderHidden } = useScrollDirection('main-content')

  if (list.isLoading) {
    return (
      <Page width="default" className="space-y-4">
        <div className="flex items-center justify-between">
          <div className="h-8 w-36 bg-surface-elevated animate-pulse rounded-lg" />
          <div className="h-9 w-24 bg-surface-elevated animate-pulse rounded-xl" />
        </div>
        <SkeletonCard className="h-14" />
        <div className="space-y-3 pt-2">
          <SkeletonRow />
          <SkeletonRow />
          <SkeletonRow />
          <SkeletonRow />
        </div>
      </Page>
    )
  }

  return (
    <PullToRefresh onRefresh={list.handleRefresh}>
      <Page width="wide" className="space-y-3 px-4 sm:px-5 lg:px-7 pt-0 sm:pt-0">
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
          onOpenFilterModal={() => list.setIsFilterModalOpen(true)}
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
          <div className="xl:col-span-9 space-y-3">
            <ReminderBanners />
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
                <Card className="-mx-4 sm:mx-0 rounded-none sm:rounded-2xl border-x-0 sm:border-x p-0 overflow-hidden divide-y divide-border/50">
                  {list.monthlyRollups.map((m) => (
                    <button
                      key={m.ym}
                      type="button"
                      onClick={() => {
                        list.applyMonthFilter(m.ym)
                        list.navigate('/transactions?view=daily')
                      }}
                      className="w-full px-4 py-3.5 flex items-center justify-between gap-2 hover:bg-surface-overlay/70 active:scale-[0.98] transition-all text-left"
                    >
                      <div className="min-w-0">
                        <span className="text-[15px] font-bold text-text block whitespace-nowrap">
                          {formatMonthShort(m.ym, list.locale)}
                        </span>
                        <span className="text-xs text-text-muted whitespace-nowrap">
                          {m.count} {t('transactions.records', 'records')}
                        </span>
                      </div>
                      <div className="flex items-center gap-2 sm:gap-3 text-[clamp(11px,3.2vw,14px)] font-bold font-mono tabular-nums shrink-0">
                        <span className="text-blue-500 whitespace-nowrap shrink-0">
                          +{formatMoney(m.incomeMinor, list.baseCurrency, list.locale)}
                        </span>
                        <span className="text-rose-500 whitespace-nowrap shrink-0">
                          -{formatMoney(m.expenseMinor, list.baseCurrency, list.locale)}
                        </span>
                      </div>
                    </button>
                  ))}
                </Card>
              )
            ) : list.isYearlyView ? (
              <Card className="p-5 space-y-4">
                <div className="flex items-center justify-between border-b border-border/50 pb-3">
                  <h3 className="text-sm font-bold text-text">
                    {list.activeYear} · {t('transactions.yearlyOverview', 'Year Summary')}
                  </h3>
                  <span className="text-xs text-text-muted">
                    {list.headerSummary.count} {t('transactions.records', 'records')}
                  </span>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div className="p-3 rounded-xl bg-surface-elevated border border-border/50">
                    <span className="text-xs text-text-muted block">
                      {t('reports.income', 'Income')}
                    </span>
                    <span className="text-lg font-extrabold text-blue-500 tabular-nums">
                      {formatMoney(list.headerSummary.incomeMinor, list.baseCurrency, list.locale)}
                    </span>
                  </div>
                  <div className="p-3 rounded-xl bg-surface-elevated border border-border/50">
                    <span className="text-xs text-text-muted block">
                      {t('reports.expenses', 'Expenses')}
                    </span>
                    <span className="text-lg font-extrabold text-rose-500 tabular-nums">
                      {formatMoney(list.headerSummary.expenseMinor, list.baseCurrency, list.locale)}
                    </span>
                  </div>
                  <div className="p-3 rounded-xl bg-surface-elevated border border-border/50">
                    <span className="text-xs text-text-muted block">
                      {t('accounts.totalShort', 'Net Total')}
                    </span>
                    <span className="text-lg font-extrabold text-text tabular-nums">
                      {formatMoney(list.headerSummary.netMinor, list.baseCurrency, list.locale)}
                    </span>
                  </div>
                </div>
                {list.monthlyRollups.length > 0 && (
                  <div className="divide-y divide-border/50 pt-2">
                    {list.monthlyRollups.map((m) => (
                      <button
                        key={m.ym}
                        type="button"
                        onClick={() => {
                          list.applyMonthFilter(m.ym)
                          list.navigate('/transactions?view=daily')
                        }}
                        className="w-full py-2.5 flex items-center justify-between gap-2 hover:bg-surface-overlay/50 px-2 rounded-lg transition-colors text-left"
                      >
                        <span className="text-xs font-bold text-text whitespace-nowrap shrink-0">
                          {formatMonthShort(m.ym, list.locale)}
                        </span>
                        <div className="flex items-center gap-2.5 sm:gap-4 text-[clamp(11px,3.2vw,14px)] font-bold font-mono tabular-nums shrink-0">
                          <span className="text-blue-500 whitespace-nowrap shrink-0">
                            +{formatMoney(m.incomeMinor, list.baseCurrency, list.locale)}
                          </span>
                          <span className="text-rose-500 whitespace-nowrap shrink-0">
                            -{formatMoney(m.expenseMinor, list.baseCurrency, list.locale)}
                          </span>
                        </div>
                      </button>
                    ))}
                  </div>
                )}
              </Card>
            ) : list.groupedByDay.length === 0 ? (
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
            ) : (
              <div
                ref={list.listContainerRef}
                className="relative -mx-4 sm:mx-0 rounded-none sm:rounded-2xl border-x-0 sm:border-x border-border/0"
              >
                {list.activeStickyGroup && (() => {
                  const parts = list.formatDayParts(list.activeStickyGroup.date)
                  return (
                    <div
                      className={`sticky z-10 px-4 py-2.5 mb-1 bg-surface-elevated/95 backdrop-blur-md border-b border-border flex items-center justify-between gap-2 pointer-events-none transition-[top] duration-200 motion-reduce:transition-none ${
                        isHeaderHidden ? 'top-0' : 'top-[10.5rem] md:top-[7.5rem]'
                      }`}
                    >
                      <div className="flex items-center gap-2 min-w-0">
                        <span className="text-sm font-bold text-text tabular-nums">
                          {parts.dayNum}
                        </span>
                        {parts.dayName && (
                          <span className="px-2 py-0.5 rounded-md bg-surface-overlay text-xs font-semibold text-text-secondary">
                            {parts.dayName}
                          </span>
                        )}
                        <span className="text-xs font-medium text-text-muted tabular-nums">
                          {parts.monthYear}
                        </span>
                      </div>
                      <div className="flex items-center gap-3 text-xs font-semibold tabular-nums shrink-0">
                        {list.activeStickyGroup.dayIncomeMinor > 0 && (
                          <Amount
                            minor={list.activeStickyGroup.dayIncomeMinor}
                            currency={list.baseCurrency}
                            tone="income"
                            showSign={false}
                            className="text-xs font-semibold tabular-nums"
                          />
                        )}
                        {list.activeStickyGroup.dayExpenseMinor > 0 && (
                          <Amount
                            minor={list.activeStickyGroup.dayExpenseMinor}
                            currency={list.baseCurrency}
                            tone="expense"
                            showSign={false}
                            className="text-xs font-semibold tabular-nums"
                          />
                        )}
                      </div>
                    </div>
                  )
                })()}

                <div
                  style={{
                    height: `${list.rowVirtualizer.getTotalSize()}px`,
                    width: '100%',
                    position: 'relative',
                  }}
                >
                  {list.virtualRows.map((virtualRow) => {
                    const item = list.flatItems[virtualRow.index]
                    if (!item) return null

                    return (
                      <div
                        key={item.key}
                        data-index={virtualRow.index}
                        ref={list.rowVirtualizer.measureElement}
                        style={{
                          position: 'absolute',
                          top: 0,
                          left: 0,
                          width: '100%',
                          transform: `translateY(${virtualRow.start - list.rowVirtualizer.options.scrollMargin}px)`,
                        }}
                      >
                        {item.kind === 'header' ? (() => {
                          const parts = list.formatDayParts(item.date)
                          return (
                            <div
                              className={
                                item.isFirstGroup
                                  ? 'flex items-center justify-between gap-2 px-4 py-2.5 bg-surface-elevated border-y sm:border border-border rounded-none sm:rounded-t-2xl'
                                  : 'mt-3 flex items-center justify-between gap-2 px-4 py-2.5 bg-surface-elevated border-y sm:border border-border rounded-none sm:rounded-t-2xl'
                              }
                            >
                              <div className="flex items-center gap-2 min-w-0">
                                <span className="text-sm font-bold text-text tabular-nums">
                                  {parts.dayNum}
                                </span>
                                {parts.dayName && (
                                  <span className="px-2 py-0.5 rounded-md bg-surface-overlay text-xs font-semibold text-text-secondary">
                                    {parts.dayName}
                                  </span>
                                )}
                                <span className="text-xs font-medium text-text-muted tabular-nums">
                                  {parts.monthYear}
                                </span>
                              </div>
                              <div className="flex items-center gap-3 text-xs font-semibold tabular-nums shrink-0">
                                {item.dayIncomeMinor > 0 && (
                                  <Amount
                                    minor={item.dayIncomeMinor}
                                    currency={list.baseCurrency}
                                    tone="income"
                                    showSign={false}
                                    className="text-xs font-semibold tabular-nums"
                                  />
                                )}
                                {item.dayExpenseMinor > 0 && (
                                  <Amount
                                    minor={item.dayExpenseMinor}
                                    currency={list.baseCurrency}
                                    tone="expense"
                                    showSign={false}
                                    className="text-xs font-semibold tabular-nums"
                                  />
                                )}
                              </div>
                            </div>
                          )
                        })() : (
                          <div
                            className={
                              item.isLastInGroup
                                ? 'bg-surface border-x-0 sm:border-x border-b border-border rounded-none sm:rounded-b-2xl overflow-hidden'
                                : 'bg-surface border-x-0 sm:border-x border-b border-border/50 overflow-hidden'
                            }
                          >
                            <TransactionRow
                              transaction={item.tx}
                              category={
                                item.tx.categoryId
                                  ? list.categoryMap.get(item.tx.categoryId)
                                  : undefined
                              }
                              account={list.accountMap.get(item.tx.accountId)}
                              toAccount={
                                item.tx.toAccountId
                                  ? list.accountMap.get(item.tx.toAccountId)
                                  : undefined
                              }
                              isSelectMode={list.isSelectMode}
                              selected={list.selectedIds.has(item.tx.id)}
                              onSelect={list.toggleSelect}
                              onDelete={list.handleRowDelete}
                              onDuplicate={list.handleRowDuplicate}
                            />
                          </div>
                        )}
                      </div>
                    )
                  })}
                </div>
              </div>
            )}
          </div>

          {/* Desktop Summary & Quick Filter Rail */}
          <aside
            className={`hidden xl:block xl:col-span-3 space-y-4 sticky transition-[top] duration-200 motion-reduce:transition-none ${
              isHeaderHidden ? 'top-4' : 'top-[8rem]'
            }`}
          >
            <Card className="p-4 space-y-3">
              <div className="flex items-center justify-between pb-2 border-b border-border/60">
                <span className="text-xs font-semibold uppercase tracking-wider text-text-muted truncate">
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
                    tone={list.headerSummary.netMinor >= 0 ? 'income' : 'danger'}
                    showSign={true}
                    className="font-bold text-sm"
                  />
                </div>
              </div>
            </Card>

            {list.railChartData.length > 1 && (
              <Card className="p-4 space-y-2.5">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold uppercase tracking-wider text-text-muted">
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
                      <Bar dataKey="income" name="Income" fill="#10B981" radius={[3, 3, 0, 0]} />
                      <Bar dataKey="expense" name="Expense" fill="#EF4444" radius={[3, 3, 0, 0]} />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              </Card>
            )}

            <Card className="p-4 space-y-3">
              <span className="text-xs font-semibold uppercase tracking-wider text-text-muted block">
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
