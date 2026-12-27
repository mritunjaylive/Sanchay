import React, { useEffect, useMemo, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import {
  AreaChart,
  Area,
  BarChart,
  Bar,
  Cell,
  XAxis,
  YAxis,
  Tooltip,
  ResponsiveContainer,
  CartesianGrid,
} from 'recharts'
import { useAllTransactions } from '../../../db/transactionStore'
import { CurrencyMigrationGate } from '../../fx/components/CurrencyMigrationGate'
import { useSettingsStore } from '../../settings/stores/settingsStore'
import { useAuthStore } from '../../auth/stores/authStore'
import {
  calculatePeriodSummary,
  calculateTopPayees,
  calculateWeekdaySpendPattern,
  calculateCumulativeCashflowSeries,
} from '../../../domain/reports'
import {
  periodFor,
  periodForLabel,
  subtractOneMonth,
  todayLocal,
  formatCompactDateRange,
} from '../../../domain/dates'
import { formatMoney } from '../../../lib/money'
import { perfMark, perfMeasure } from '../../../lib/perfMarks'
import {
  Page,
  Card,
  Amount,
  ProgressBar,
  Badge,
  Input,
  EmptyState,
  SkeletonCard,
} from '../../../ui'
import {
  CHART_BAR_CURSOR,
  CHART_COLORS,
  CHART_LINE_CURSOR,
  CHART_TOOLTIP_ITEM_STYLE,
  CHART_TOOLTIP_LABEL_STYLE,
  CHART_TOOLTIP_STYLE,
  formatCompactAxisCurrency,
} from '../../../ui/chartTheme'
import { ReportHeader, ReportPrintButton } from '../components/ReportHeader'
import { useReducedMotion } from '../../../lib/reducedMotion'
import { TrendingUp, TrendingDown, PiggyBank, Receipt, CalendarRange, ArrowUpRight } from 'lucide-react'

type RangePreset = '7d' | '30d' | '90d' | 'thisMonth' | 'lastMonth' | 'thisYear' | 'all' | 'custom'

function shiftDaysBack(dateStr: string, daysBack: number): string {
  const parts = dateStr.split('-').map(Number)
  const dt = new Date(parts[0] ?? 2026, (parts[1] ?? 1) - 1, parts[2] ?? 1)
  dt.setDate(dt.getDate() - daysBack)
  const y = dt.getFullYear()
  const m = String(dt.getMonth() + 1).padStart(2, '0')
  const d = String(dt.getDate()).padStart(2, '0')
  return `${y}-${m}-${d}`
}

export default function SummaryScreen() {
  const { t } = useTranslation()
  const navigate = useNavigate()
  const { baseCurrency, locale } = useSettingsStore()
  const reduceMotion = useReducedMotion()
  const monthStartDay = useAuthStore((s) => s.profile?.monthStartDay) ?? 1

  const todayStr = todayLocal()
  const [periodPreset, setPeriodPreset] = useState<RangePreset>('thisMonth')
  const [customStart, setCustomStart] = useState<string>(() => shiftDaysBack(todayStr, 29))
  const [customEnd, setCustomEnd] = useState<string>(todayStr)
  const [selectedWeekday, setSelectedWeekday] = useState<number | null>(null)

  const transactions = useAllTransactions()

  const perfMarkedRef = useRef(false)
  useEffect(() => {
    perfMark('sanchay:summary-mount')
  }, [])
  useEffect(() => {
    if (transactions !== undefined && !perfMarkedRef.current) {
      perfMarkedRef.current = true
      perfMark('sanchay:summary-data-ready')
      perfMeasure('sanchay:summary-ready', 'sanchay:summary-mount', 'sanchay:summary-data-ready')
    }
  }, [transactions])

  const { start, end } = useMemo(() => {
    if (periodPreset === '7d') {
      return { start: shiftDaysBack(todayStr, 6), end: todayStr }
    }
    if (periodPreset === '30d') {
      return { start: shiftDaysBack(todayStr, 29), end: todayStr }
    }
    if (periodPreset === '90d') {
      return { start: shiftDaysBack(todayStr, 89), end: todayStr }
    }
    if (periodPreset === 'thisMonth') {
      return periodFor(todayStr, monthStartDay)
    }
    if (periodPreset === 'lastMonth') {
      const currentPeriod = periodFor(todayStr, monthStartDay)
      const lastMonthStr = subtractOneMonth(currentPeriod.label)
      return periodForLabel(lastMonthStr, monthStartDay)
    }
    if (periodPreset === 'thisYear') {
      const year = todayStr.substring(0, 4)
      return { start: `${year}-01-01`, end: `${year}-12-31` }
    }
    if (periodPreset === 'custom') {
      const s = customStart || todayStr
      const e = customEnd || todayStr
      return s <= e ? { start: s, end: e } : { start: e, end: s }
    }
    // all time
    let earliest = todayStr
    let latest = todayStr
    if (transactions && transactions.length > 0) {
      for (const tx of transactions) {
        if (tx.occurredOn < earliest) earliest = tx.occurredOn
        if (tx.occurredOn > latest) latest = tx.occurredOn
      }
    }
    return { start: earliest, end: latest }
  }, [periodPreset, todayStr, monthStartDay, customStart, customEnd, transactions])

  const summary = useMemo(() => {
    if (!transactions) {
      return { incomeMinor: 0, expenseMinor: 0, netSavingsMinor: 0, savingsRatePercent: 0, transactionCount: 0 }
    }
    return calculatePeriodSummary(transactions, start, end)
  }, [transactions, start, end])

  const topPayees = useMemo(() => {
    if (!transactions) return []
    return calculateTopPayees(transactions, start, end, 8)
  }, [transactions, start, end])

  const weekdayPattern = useMemo(() => {
    if (!transactions) return []
    return calculateWeekdaySpendPattern(transactions, start, end)
  }, [transactions, start, end])

  const cumulativeSeries = useMemo(() => {
    if (!transactions) return []
    return calculateCumulativeCashflowSeries(transactions, start, end)
  }, [transactions, start, end])

  const activeWeekdayItem = useMemo(() => {
    if (selectedWeekday === null) return null
    return weekdayPattern.find((w) => w.weekdayIndex === selectedWeekday) ?? null
  }, [weekdayPattern, selectedWeekday])

  if (transactions === undefined) {
    return (
      <Page width="default" className="space-y-6">
        <ReportHeader />
        <SkeletonCard className="h-40" />
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          <SkeletonCard className="h-28" />
          <SkeletonCard className="h-28" />
          <SkeletonCard className="h-28" />
        </div>
      </Page>
    )
  }

  const PRESETS: Array<{ id: RangePreset; label: string }> = [
    { id: '7d', label: '7D' },
    { id: '30d', label: '30D' },
    { id: '90d', label: '90D' },
    { id: 'thisMonth', label: t('reports.thisMonth', 'This Month') },
    { id: 'lastMonth', label: t('reports.lastMonth', 'Last Month') },
    { id: 'thisYear', label: t('reports.thisYear', 'This Year') },
    { id: 'all', label: t('reports.allTime', 'All Time') },
    { id: 'custom', label: t('reports.customRange', 'Custom') },
  ]

  return (
    <Page width="wide" className="space-y-3 md:space-y-5">
      <ReportHeader />

      <div className="space-y-2 sm:space-y-3">
        <div className="flex items-center justify-between gap-2 md:gap-4">
          <div className="min-w-0 flex-1">
            <h1 className="sr-only md:not-sr-only text-2xl font-bold text-text tracking-tight truncate">
              {t('reports.financialSummary', 'Financial Summary')}
            </h1>
            <p className="text-xs sm:text-sm text-text-muted md:mt-0.5 tabular-nums truncate">
              {formatCompactDateRange(start, end, locale)}
            </p>
          </div>
          <ReportPrintButton />
        </div>

        {/* Interactive Date Range Pills & Custom Picker */}
        <div className="flex flex-nowrap items-center gap-1.5 overflow-x-auto no-scrollbar whitespace-nowrap -mx-1 px-1 py-0.5">
          {PRESETS.map((preset) => (
            <button
              key={preset.id}
              type="button"
              onClick={() => setPeriodPreset(preset.id)}
              className={`shrink-0 min-h-[44px] sm:min-h-[36px] px-3 py-1.5 rounded-lg text-xs font-semibold border transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary ${
                periodPreset === preset.id
                  ? 'bg-primary text-primary-foreground border-primary'
                  : 'bg-surface border-border text-text-muted hover:text-text hover:bg-surface-overlay'
              }`}
            >
              {preset.label}
            </button>
          ))}
        </div>

        {periodPreset === 'custom' && (
          <div className="flex flex-wrap items-end gap-3 p-3 rounded-xl bg-surface-elevated border border-border">
            <CalendarRange size={16} className="text-primary mb-2 hidden sm:block" />
            <Input
              type="date"
              label={t('transactions.fromDate', 'From Date')}
              value={customStart}
              onChange={(e) => setCustomStart(e.target.value)}
              className="w-44"
            />
            <Input
              type="date"
              label={t('transactions.toDate', 'To Date')}
              value={customEnd}
              onChange={(e) => setCustomEnd(e.target.value)}
              className="w-44"
            />
          </div>
        )}
      </div>

      {/* Desktop Split: Left KPI Stack + Right Top Payees */}
      <CurrencyMigrationGate>
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
        {/* Overview Metric Cards — Income & Expense side by side on phone */}
        <div className="lg:col-span-4 grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-1 gap-2.5 sm:gap-3.5 stagger-in">
          {/* Income */}
          <Card className="p-3 sm:p-4 rounded-2xl relative overflow-hidden space-y-1.5 sm:space-y-2">
            <div className="flex items-center justify-between text-text-muted text-xs gap-1">
              <span className="font-semibold truncate">{t('reports.totalIncome','Income')}</span>
              <div className="w-7 h-7 sm:w-8 sm:h-8 rounded-xl bg-success/10 text-success flex items-center justify-center shrink-0">
                <TrendingUp size={15} />
              </div>
            </div>
            <Amount
              minor={summary.incomeMinor}
              currency={baseCurrency}
              tone="income"
              showSign={false}
              className="text-[13px] min-[400px]:text-sm sm:text-xl font-bold block whitespace-nowrap"
            />
          </Card>

          {/* Expense */}
          <Card className="p-3 sm:p-4 rounded-2xl relative overflow-hidden space-y-1.5 sm:space-y-2">
            <div className="flex items-center justify-between text-text-muted text-xs gap-1">
              <span className="font-semibold truncate">{t('reports.totalExpense','Expense')}</span>
              <div className="w-7 h-7 sm:w-8 sm:h-8 rounded-xl bg-danger/10 text-danger flex items-center justify-center shrink-0">
                <TrendingDown size={15} />
              </div>
            </div>
            <Amount
              minor={summary.expenseMinor}
              currency={baseCurrency}
              tone="expense"
              showSign={summary.expenseMinor > 0}
              className="text-[13px] min-[400px]:text-sm sm:text-xl font-bold block whitespace-nowrap"
            />
          </Card>

          {/* Net Savings */}
          <Card variant="hero" className="col-span-2 sm:col-span-1 p-4 rounded-2xl space-y-2">
            <div className="flex items-center justify-between text-text-muted text-xs">
              <span className="font-semibold">{t('reports.netSavings','Net Savings')}</span>
              <div className="flex items-center gap-1.5">
                <Badge variant={summary.netSavingsMinor >= 0 ? 'success' : 'danger'} size="sm">
                  {summary.savingsRatePercent}%
                </Badge>
                <div className="w-8 h-8 rounded-xl bg-primary/10 text-primary flex items-center justify-center">
                  <PiggyBank size={16} />
                </div>
              </div>
            </div>
            <Amount
              minor={summary.netSavingsMinor}
              currency={baseCurrency}
              tone={summary.netSavingsMinor >= 0 ? 'income' : 'expense'}
              showSign={summary.netSavingsMinor < 0}
              size="lg"
              className="font-bold block"
            />
            <p className="text-xs text-text-muted">
              {summary.transactionCount} transactions recorded
            </p>
          </Card>
        </div>

        {/* Interactive Analytics & Top Payees Column */}
        <div className="lg:col-span-8 space-y-5 stagger-in">
          {/* Cumulative Cashflow Trajectory */}
          <Card className="p-5 rounded-2xl space-y-3">
            <div className="flex items-center justify-between gap-2 flex-wrap">
              <div>
                <h2 className="text-sm font-bold text-text">
                  {t('reports.cumulativeCashflow', 'Cumulative Cashflow')}
                </h2>
                <span className="text-xs text-text-muted">
                  Running income vs spending over{' '}
                  <span className="whitespace-nowrap">
                    {formatCompactDateRange(start, end, locale)}
                  </span>
                </span>
              </div>
              <div className="flex items-center gap-3 text-xs font-semibold text-text">
                <span className="flex items-center gap-1.5">
                  <span className="w-2.5 h-2.5 rounded-full bg-success" />
                  Income
                </span>
                <span className="flex items-center gap-1.5">
                  <span className="w-2.5 h-2.5 rounded-full bg-danger" />
                  Expense
                </span>
              </div>
            </div>

            {cumulativeSeries.length === 0 ? (
              <p className="text-xs text-text-muted py-10 text-center">
                No income or expense activity inside this date range.
              </p>
            ) : (
              <div className="h-56 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <AreaChart data={cumulativeSeries} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
                    <defs>
                      <linearGradient id="cumIncGrad" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="5%" stopColor="#10B981" stopOpacity={0.35} />
                        <stop offset="95%" stopColor="#10B981" stopOpacity={0} />
                      </linearGradient>
                      <linearGradient id="cumExpGrad" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="5%" stopColor="#EF4444" stopOpacity={0.3} />
                        <stop offset="95%" stopColor="#EF4444" stopOpacity={0} />
                      </linearGradient>
                    </defs>
                    <CartesianGrid strokeDasharray="3 3" stroke={CHART_COLORS.border} opacity={0.35} />
                    <XAxis
                      dataKey="label"
                      stroke={CHART_COLORS.textMuted}
                      tick={{ fill: CHART_COLORS.textMuted }}
                      fontSize={12}
                      tickLine={false}
                    />
                    <YAxis
                      stroke={CHART_COLORS.textMuted}
                      tick={{ fill: CHART_COLORS.textMuted }}
                      fontSize={12}
                      tickLine={false}
                      width={48}
                      tickFormatter={(val) => formatCompactAxisCurrency(val, baseCurrency)}
                    />
                    <Tooltip
                      labelFormatter={(_label, payload) => payload?.[0]?.payload?.date ?? _label}
                      formatter={(val: number) => formatMoney(val, baseCurrency, locale)}
                      cursor={CHART_LINE_CURSOR}
                      contentStyle={CHART_TOOLTIP_STYLE}
                      itemStyle={CHART_TOOLTIP_ITEM_STYLE}
                      labelStyle={CHART_TOOLTIP_LABEL_STYLE}
                    />
                    <Area
                      type="monotone"
                      dataKey="cumulativeIncomeMinor"
                      name="Cumulative Income"
                      stroke="#10B981"
                      strokeWidth={2}
                      fill="url(#cumIncGrad)"
                      isAnimationActive={!reduceMotion}
                    />
                    <Area
                      type="monotone"
                      dataKey="cumulativeExpenseMinor"
                      name="Cumulative Expense"
                      stroke="#EF4444"
                      strokeWidth={2}
                      fill="url(#cumExpGrad)"
                      isAnimationActive={!reduceMotion}
                    />
                  </AreaChart>
                </ResponsiveContainer>
              </div>
            )}
          </Card>

          {/* Interactive Day-of-Week Spending Pattern */}
          <Card className="p-5 rounded-2xl space-y-3">
            <div className="flex items-center justify-between gap-2 flex-wrap">
              <div>
                <h2 className="text-sm font-bold text-text">
                  {t('reports.weekdaySpend', 'Spending by Day of Week')}
                </h2>
                <span className="text-xs text-text-muted">
                  Tap any bar or weekday pill to inspect average daily spend
                </span>
              </div>
              {activeWeekdayItem && (
                <Badge variant="neutral" size="sm">
                  {activeWeekdayItem.label}: {formatMoney(activeWeekdayItem.avgExpenseMinor, baseCurrency, locale)} avg · {activeWeekdayItem.count} tx
                </Badge>
              )}
            </div>

            <div className="h-44 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={weekdayPattern} margin={{ top: 6, right: 6, left: 0, bottom: 0 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke={CHART_COLORS.border} opacity={0.3} />
                  <XAxis
                    dataKey="label"
                    stroke={CHART_COLORS.textMuted}
                    tick={{ fill: CHART_COLORS.textMuted }}
                    fontSize={12}
                    tickLine={false}
                  />
                  <YAxis
                    stroke={CHART_COLORS.textMuted}
                    tick={{ fill: CHART_COLORS.textMuted }}
                    fontSize={12}
                    tickLine={false}
                    width={48}
                    tickFormatter={(val) => formatCompactAxisCurrency(val, baseCurrency)}
                  />
                  <Tooltip
                    formatter={(val: number) => formatMoney(val, baseCurrency, locale)}
                    cursor={CHART_BAR_CURSOR}
                    contentStyle={CHART_TOOLTIP_STYLE}
                    itemStyle={CHART_TOOLTIP_ITEM_STYLE}
                    labelStyle={CHART_TOOLTIP_LABEL_STYLE}
                  />
                  <Bar
                    dataKey="expenseMinor"
                    name="Total Spent"
                    radius={[5, 5, 0, 0]}
                    isAnimationActive={!reduceMotion}
                    onClick={(data) => {
                      const idx = (data as { weekdayIndex?: number })?.weekdayIndex
                      if (typeof idx === 'number') {
                        setSelectedWeekday((prev) => (prev === idx ? null : idx))
                      }
                    }}
                    className="cursor-pointer"
                  >
                    {weekdayPattern.map((entry) => (
                      <Cell
                        key={entry.weekdayIndex}
                        fill={
                          selectedWeekday === entry.weekdayIndex
                            ? CHART_COLORS.danger
                            : selectedWeekday === null
                            ? CHART_COLORS.primary
                            : 'hsl(var(--color-primary) / 0.35)'
                        }
                      />
                    ))}
                  </Bar>
                </BarChart>
              </ResponsiveContainer>
            </div>

            <div className="grid grid-cols-7 gap-1 pt-1">
              {weekdayPattern.map((w) => (
                <button
                  key={w.weekdayIndex}
                  type="button"
                  onClick={() =>
                    setSelectedWeekday((prev) => (prev === w.weekdayIndex ? null : w.weekdayIndex))
                  }
                  className={`px-1 py-1.5 text-center rounded-md text-xs font-semibold border transition-colors truncate ${
                    selectedWeekday === w.weekdayIndex
                      ? 'bg-primary text-primary-foreground border-primary'
                      : 'bg-surface border-border text-text-muted hover:text-text'
                  }`}
                >
                  {w.label}
                </button>
              ))}
            </div>
          </Card>

          {/* Clickable Top Payees / Merchants */}
          <Card className="p-5 rounded-2xl space-y-4">
        <div className="flex items-center justify-between">
          <h2 className="text-sm font-bold text-text">{t('reports.topPayees', 'Top Payees / Merchants')}</h2>
          <span className="text-xs text-text-muted">{topPayees.length} payees · click to filter</span>
        </div>

        {topPayees.length === 0 ? (
          <EmptyState
            icon={<Receipt size={28} />}
            title={t('reports.noPayeeData', 'No expense payees in this period.')}
            description="Add transactions to see your top merchants and payees ranked here."
          />
        ) : (
          <div className="space-y-3">
            {topPayees.map((p, idx) => {
              const percentOfTotal =
                summary.expenseMinor > 0 ? (p.amountMinor / summary.expenseMinor) * 100 : 0

              return (
                <button
                  key={p.payee}
                  type="button"
                  onClick={() =>
                    navigate(`/transactions?q=${encodeURIComponent(p.payee)}&from=${start}&to=${end}&type=expense`)
                  }
                  className="w-full text-left space-y-1.5 p-2 -mx-2 rounded-xl hover:bg-surface-overlay/70 transition-colors group"
                >
                  <div className="flex justify-between items-center text-xs font-semibold">
                    <span className="text-text flex items-center gap-2 min-w-0">
                      <span className="text-xs text-text-muted w-4 font-normal">{idx + 1}.</span>
                      <span className="truncate">{p.payee}</span>
                      <ArrowUpRight size={12} className="text-text-muted opacity-0 group-hover:opacity-100 transition-opacity" />
                    </span>
                    <span className="text-danger shrink-0">
                      -{formatMoney(p.amountMinor, baseCurrency, locale)}{' '}
                      <span className="text-xs text-text-muted font-normal">
                        ({Math.round(percentOfTotal)}%)
                      </span>
                    </span>
                  </div>
                  <ProgressBar
                    value={percentOfTotal}
                    max={100}
                    tone="primary"
                    size="sm"
                  />
                </button>
              )
            })}
          </div>
        )}
      </Card>
        </div>
      </div>
      </CurrencyMigrationGate>
    </Page>
  )
}
