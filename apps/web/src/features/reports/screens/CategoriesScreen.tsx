import React, { useState, useMemo } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { useTranslation } from 'react-i18next'
import { PieChart as RechartsPie, Pie, Cell, ResponsiveContainer, Tooltip } from 'recharts'
import { db } from '../../../db/db'
import { useAllTransactions } from '../../../db/transactionStore'
import { useSettingsStore } from '../../settings/stores/settingsStore'
import { useAuthStore } from '../../auth/stores/authStore'
import { calculateCategoryBreakdown } from '../../../domain/reports'
import {
  periodForLabel,
  addOneMonth,
  subtractOneMonth,
  todayLocal,
  formatCompactDateRange,
} from '../../../domain/dates'
import { formatMoney } from '../../../lib/money'
import { useReducedMotion } from '../../../lib/reducedMotion'
import {
  Page,
  Card,
  Amount,
  Button,
  CategoryIcon,
  EmptyState,
  SkeletonCard,
  ProgressBar,
} from '../../../ui'
import {
  CHART_TOOLTIP_ITEM_STYLE,
  CHART_TOOLTIP_LABEL_STYLE,
  CHART_TOOLTIP_STYLE,
} from '../../../ui/chartTheme'
import { ReportHeader, ReportPrintButton } from '../components/ReportHeader'
import { CurrencyMigrationGate } from '../../fx/components/CurrencyMigrationGate'
import { PieChart, Table as TableIcon, ChevronLeft, ChevronRight, FolderMinus } from 'lucide-react'
import { cn } from '../../../lib/cn'

const DEFAULT_COLORS = [
  '#0F766E', // teal
  '#D97706', // amber/gold
  '#2563EB', // blue
  '#7C3AED', // violet
  '#EC4899', // pink
  '#10B981', // emerald
  '#F59E0B', // yellow
  '#6366F1', // indigo
  '#14B8A6', // cyan
  '#64748B', // slate
]

export default function CategoriesScreen() {
  const { t } = useTranslation()
  const { baseCurrency, locale } = useSettingsStore()
  const reduceMotion = useReducedMotion()
  const monthStartDay = useAuthStore((s) => s.profile?.monthStartDay) ?? 1

  const todayStr = todayLocal()
  const [currentMonth, setCurrentMonth] = useState(todayStr.substring(0, 7))
  const [periodMode, setPeriodMode] = useState<'weekly' | 'monthly' | 'annually'>('monthly')
  const [anchorDate, setAnchorDate] = useState(todayStr)
  const [kind, setKind] = useState<'expense' | 'income'>('expense')
  const [viewMode, setViewMode] = useState<'visual' | 'table'>('visual')

  const { start, end, periodLabel } = useMemo(() => {
    if (periodMode === 'annually') {
      const year = currentMonth.slice(0, 4)
      return { start: `${year}-01-01`, end: `${year}-12-31`, periodLabel: year }
    }
    if (periodMode === 'weekly') {
      const parts = anchorDate.split('-').map(Number)
      const d = new Date(parts[0]!, parts[1]! - 1, parts[2]!)
      const day = d.getDay()
      const diffToMon = (day + 6) % 7
      const startDate = new Date(d)
      startDate.setDate(d.getDate() - diffToMon)
      const endDate = new Date(startDate)
      endDate.setDate(startDate.getDate() + 6)
      const fmt = (dt: Date) =>
        `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}-${String(dt.getDate()).padStart(2, '0')}`
      const s = fmt(startDate)
      const e = fmt(endDate)
      return {
        start: s,
        end: e,
        periodLabel: `${startDate.toLocaleDateString(locale || 'en', { month: 'short', day: 'numeric' })} - ${endDate.toLocaleDateString(locale || 'en', { month: 'short', day: 'numeric' })}`,
      }
    }
    const { start: mStart, end: mEnd } = periodForLabel(currentMonth, monthStartDay)
    const parts = currentMonth.split('-').map(Number)
    const labelDate = new Date(parts[0]!, parts[1]! - 1, 1)
    const label = labelDate.toLocaleDateString(locale || 'en', { month: 'short', year: 'numeric' })
    return { start: mStart, end: mEnd, periodLabel: label }
  }, [periodMode, currentMonth, anchorDate, monthStartDay, locale])

  const stepPeriod = (dir: -1 | 1) => {
    if (periodMode === 'annually') {
      const nextYr = Number(currentMonth.slice(0, 4)) + dir
      setCurrentMonth(`${nextYr}-${currentMonth.slice(5, 7)}`)
    } else if (periodMode === 'weekly') {
      const parts = anchorDate.split('-').map(Number)
      const d = new Date(parts[0]!, parts[1]! - 1, parts[2]!)
      d.setDate(d.getDate() + dir * 7)
      setAnchorDate(
        `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`,
      )
    } else {
      setCurrentMonth(dir < 0 ? subtractOneMonth(currentMonth) : addOneMonth(currentMonth))
    }
  }

  const transactions = useAllTransactions()
  const categories = useLiveQuery(() => db.categories.filter((c) => !c.deletedAt).toArray(), [])
  const transactionSplits = useLiveQuery(() => db.transactionSplits.filter((s) => !s.deletedAt).toArray(), [])

  const categoryMap = useMemo(() => {
    const map = new Map<string, (typeof categories extends (infer U)[] | undefined ? U : never)>()
    categories?.forEach((c) => map.set(c.id, c))
    return map
  }, [categories])

  const incomeBreakdown = useMemo(() => {
    if (!transactions || !categories) return []
    return calculateCategoryBreakdown(transactions, categories, start, end, 'income', transactionSplits)
  }, [transactions, categories, start, end, transactionSplits])

  const expenseBreakdown = useMemo(() => {
    if (!transactions || !categories) return []
    return calculateCategoryBreakdown(transactions, categories, start, end, 'expense', transactionSplits)
  }, [transactions, categories, start, end, transactionSplits])

  const totalIncomeMinor = useMemo(
    () => incomeBreakdown.reduce((sum, item) => sum + item.amountMinor, 0),
    [incomeBreakdown],
  )
  const totalExpenseMinor = useMemo(
    () => expenseBreakdown.reduce((sum, item) => sum + item.amountMinor, 0),
    [expenseBreakdown],
  )

  const breakdown = kind === 'income' ? incomeBreakdown : expenseBreakdown
  const totalAmount = kind === 'income' ? totalIncomeMinor : totalExpenseMinor

  const chartData = useMemo(() => {
    return breakdown.map((item, idx) => ({
      name: item.name,
      value: item.amountMinor,
      percentage: item.percentage,
      color: item.color || DEFAULT_COLORS[idx % DEFAULT_COLORS.length] || '#0F766E',
    }))
  }, [breakdown])

  if (transactions === undefined || categories === undefined) {
    return (
      <Page width="default" className="space-y-6">
        <ReportHeader />
        <SkeletonCard className="h-40" />
        <SkeletonCard className="h-64" />
      </Page>
    )
  }

  return (
    <Page width="default" className="space-y-3 md:space-y-5">
      <ReportHeader />

      <div className="flex flex-col md:flex-row md:items-center justify-between gap-2 md:gap-4">
        <div className="min-w-0 md:flex-1">
          <h1 className="sr-only md:not-sr-only text-2xl font-bold text-text tracking-tight truncate">
            {t('reports.categoryBreakdown', 'Category Breakdown')}
          </h1>
          <p className="hidden md:block text-xs sm:text-sm text-text-muted mt-0.5">
            {kind === 'expense' ? 'Spending distribution' : 'Income distribution'} ({formatCompactDateRange(start, end, locale)})
          </p>
        </div>

        <div className="flex flex-nowrap items-center justify-between md:justify-end gap-1.5 overflow-x-auto no-scrollbar whitespace-nowrap py-0.5 max-w-full">
          {/* Period Granularity Selector: Weekly | Monthly | Annually */}
          <div className="inline-flex shrink-0 rounded-xl border border-border/60 bg-surface-elevated p-0.5 text-xs">
            {(['weekly', 'monthly', 'annually'] as const).map((pm) => (
              <button
                key={pm}
                type="button"
                onClick={() => setPeriodMode(pm)}
                className={cn(
                  'min-h-[40px] sm:min-h-[34px] rounded-lg px-2.5 py-1 font-semibold capitalize transition-colors shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary',
                  periodMode === pm
                    ? 'bg-primary text-primary-foreground'
                    : 'text-text-muted hover:text-text',
                )}
              >
                {t(`reports.period_${pm}`, pm)}
              </button>
            ))}
          </div>

          {/* Period Switcher */}
          <div className="flex shrink-0 items-center gap-0.5 bg-surface-elevated border border-border/60 rounded-xl p-1 shadow-xs">
            <button
              type="button"
              onClick={() => stepPeriod(-1)}
              className="relative p-1 rounded-lg text-text-muted hover:text-text hover:bg-surface-overlay focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary min-w-[36px] min-h-[36px] flex items-center justify-center transition-colors before:content-[''] before:absolute before:-inset-1"
              aria-label="Previous period"
            >
              <ChevronLeft size={16} />
            </button>
            <span className="px-1.5 text-xs font-bold text-text min-w-[64px] text-center whitespace-nowrap">
              {periodLabel}
            </span>
            <button
              type="button"
              onClick={() => stepPeriod(1)}
              className="relative p-1 rounded-lg text-text-muted hover:text-text hover:bg-surface-overlay focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary min-w-[36px] min-h-[36px] flex items-center justify-center transition-colors before:content-[''] before:absolute before:-inset-1"
              aria-label="Next period"
            >
              <ChevronRight size={16} />
            </button>
          </div>

          {/* View Mode Toggle + Print */}
          <Button
            variant="outline"
            size="sm"
            onClick={() => setViewMode(viewMode === 'visual' ? 'table' : 'visual')}
            aria-label={viewMode === 'visual' ? 'View as table' : 'View chart'}
            className="min-h-[44px] min-w-[44px] sm:min-h-0 sm:h-9 px-2.5 shrink-0"
          >
            {viewMode === 'visual' ? <TableIcon size={16} /> : <PieChart size={16} />}
          </Button>
          <ReportPrintButton />
        </div>
      </div>

      {/* Money Manager 2-Tab Header Showing Live Totals (Income ₹... | Expenses ₹...) */}
      <CurrencyMigrationGate>
      <div
        role="tablist"
        aria-label={t('reports.categoryKindTabs', 'Category breakdown kind')}
        className="grid grid-cols-2 rounded-xl border border-border bg-surface-elevated overflow-hidden"
      >
        <button
          type="button"
          role="tab"
          aria-selected={kind === 'income'}
          onClick={() => setKind('income')}
          className={cn(
            'flex items-center justify-between gap-2 px-4 py-2.5 text-xs sm:text-sm font-semibold border-b-2 transition-colors',
            kind === 'income'
              ? 'border-income bg-income/10 text-income'
              : 'border-transparent text-text-muted hover:text-text',
          )}
        >
          <span>{t('reports.income', 'Income')}</span>
          <span className="font-mono tabular-nums font-bold">
            {formatMoney(totalIncomeMinor, baseCurrency, locale)}
          </span>
        </button>

        <button
          type="button"
          role="tab"
          aria-selected={kind === 'expense'}
          onClick={() => setKind('expense')}
          className={cn(
            'flex items-center justify-between gap-2 px-4 py-2.5 text-xs sm:text-sm font-semibold border-b-2 transition-colors border-l border-border/60',
            kind === 'expense'
              ? 'border-b-expense bg-expense/8 text-expense'
              : 'border-b-transparent text-text-muted hover:text-text',
          )}
        >
          <span>{t('reports.expenses', 'Expenses')}</span>
          <span className="font-mono tabular-nums font-bold">
            {formatMoney(totalExpenseMinor, baseCurrency, locale)}
          </span>
        </button>
      </div>

      {breakdown.length === 0 ? (
        <EmptyState
          icon={<FolderMinus size={32} />}
          title={t('reports.noDataForPeriod', 'No category data recorded for this month.')}
          description="Transactions recorded in this period will appear with full breakdown and donut chart."
        />
      ) : (
        <div className="space-y-6 stagger-in">
          {/* Total Hero Banner */}
          <Card variant="hero" className="p-5 flex items-center justify-between">
            <span className="text-xs font-bold text-text-muted">
              Total {kind === 'expense' ? 'Spent' : 'Earned'}
            </span>
            <Amount
              minor={totalAmount}
              currency={baseCurrency}
              tone={kind === 'expense' ? 'neutral' : 'income'}
              showSign={false}
              size="lg"
              className="font-bold"
            />
          </Card>

          {viewMode === 'visual' ? (
            <div className="grid grid-cols-1 md:grid-cols-12 gap-6 items-start">
              {/* Donut Chart with Center Total */}
              <Card className="md:col-span-5 p-6 rounded-2xl flex flex-col items-center justify-center relative">
                <div className="w-full h-64 relative flex items-center justify-center">
                  <ResponsiveContainer width="100%" height="100%">
                    <RechartsPie>
                      <Tooltip
                        formatter={(val: number) => formatMoney(val, baseCurrency, locale)}
                        contentStyle={CHART_TOOLTIP_STYLE}
                        itemStyle={CHART_TOOLTIP_ITEM_STYLE}
                        labelStyle={CHART_TOOLTIP_LABEL_STYLE}
                      />
                      <Pie
                        data={chartData}
                        dataKey="value"
                        nameKey="name"
                        cx="50%"
                        cy="50%"
                        innerRadius={68}
                        outerRadius={92}
                        paddingAngle={3}
                        stroke="none"
                        isAnimationActive={!reduceMotion}
                      >
                        {chartData.map((entry, index) => (
                          <Cell key={`cell-${index}`} fill={entry.color} />
                        ))}
                      </Pie>
                    </RechartsPie>
                  </ResponsiveContainer>

                  {/* Donut Center Label */}
                  <div className="absolute inset-0 flex flex-col items-center justify-center pointer-events-none text-center px-4">
                    <span className="text-xs font-bold text-text-muted">
                      {breakdown.length} Categories
                    </span>
                    <span className="text-base font-bold text-text mt-0.5 truncate max-w-[120px]">
                      {formatMoney(totalAmount, baseCurrency, locale)}
                    </span>
                  </div>
                </div>
              </Card>

              {/* Category Breakdown List */}
              <Card className="md:col-span-7 p-5 rounded-2xl divide-y divide-border/40 space-y-3">
                <div className="flex items-center justify-between pb-2">
                  <h3 className="text-xs font-bold text-text-muted">
                    Ranked Breakdown
                  </h3>
                  <span className="text-xs text-text-muted">100% Total</span>
                </div>

                {breakdown.map((item, idx) => {
                  const cat = categoryMap.get(item.categoryId)
                  const color = item.color || DEFAULT_COLORS[idx % DEFAULT_COLORS.length] || '#0F766E'

                  return (
                    <div key={item.categoryId} className="pt-3 first:pt-0 space-y-1.5">
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-2 min-w-0">
                          <span
                            className="inline-flex min-w-[40px] items-center justify-center rounded-md px-1.5 py-0.5 text-xs font-bold text-white tabular-nums shrink-0"
                            style={{ backgroundColor: color }}
                          >
                            {item.percentage}%
                          </span>
                          <CategoryIcon
                            icon={cat?.icon ?? 'folder'}
                            name={item.name}
                            color={color}
                            size="xs"
                          />
                          <span className="font-bold text-sm text-text truncate">{item.name}</span>
                        </div>
                        <Amount
                          minor={item.amountMinor}
                          currency={baseCurrency}
                          tone="neutral"
                          showSign={false}
                          className="font-bold text-sm text-text shrink-0"
                        />
                      </div>

                      <ProgressBar
                        value={item.percentage}
                        max={100}
                        tone="auto"
                        size="sm"
                      />

                      {item.subcategories && item.subcategories.length > 0 && (
                        <div className="pl-9 pt-1 space-y-1 text-xs text-text-muted">
                          {item.subcategories.map((sub) => (
                            <div key={sub.categoryId} className="flex justify-between">
                              <span>↳ {sub.name}</span>
                              <span>
                                {formatMoney(sub.amountMinor, baseCurrency, locale)} ({sub.percentage}%)
                              </span>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  )
                })}
              </Card>
            </div>
          ) : (
            <Card className="p-0 rounded-2xl overflow-hidden">
              <div className="overflow-x-auto">
              <table className="w-full text-xs text-left">
                <thead className="bg-surface-overlay text-text-muted text-xs border-b border-border/50">
                  <tr>
                    <th className="p-3.5">Category</th>
                    <th className="p-3.5">Transactions</th>
                    <th className="p-3.5">Share</th>
                    <th className="p-3.5 text-right">Amount</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border/40 text-text">
                  {breakdown.map((item) => (
                    <tr key={item.categoryId} className="hover:bg-surface-overlay/40 transition-colors">
                      <td className="p-3.5 font-bold flex items-center gap-2">
                        <span
                          className="w-2.5 h-2.5 rounded-full shrink-0"
                          style={{ backgroundColor: item.color || '#0F766E' }}
                        />
                        {item.name}
                      </td>
                      <td className="p-3.5 text-text-muted">{item.transactionCount}</td>
                      <td className="p-3.5 font-medium">{item.percentage}%</td>
                      <td className="p-3.5 text-right font-bold">
                        {formatMoney(item.amountMinor, baseCurrency, locale)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
              </div>
            </Card>
          )}
        </div>
      )}
      </CurrencyMigrationGate>
    </Page>
  )
}
