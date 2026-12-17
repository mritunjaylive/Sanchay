import React, { useMemo, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import {
  ComposedChart,
  Area,
  Bar,
  XAxis,
  YAxis,
  Tooltip,
  ResponsiveContainer,
  CartesianGrid,
} from 'recharts'
import { useAllTransactions } from '../../../db/transactionStore'
import { CurrencyMigrationGate } from '../../fx/components/CurrencyMigrationGate'
import { useSettingsStore } from '../../settings/stores/settingsStore'
import { calculateMonthlyTrends } from '../../../domain/reports'
import { subtractOneMonth, todayLocal } from '../../../domain/dates'
import { formatMoney } from '../../../lib/money'
import { useReducedMotion } from '../../../lib/reducedMotion'
import {
  Page,
  Card,
  Amount,
  Button,
  Badge,
  EmptyState,
  SkeletonCard,
} from '../../../ui'
import {
  CHART_BAR_CURSOR,
  CHART_COLORS,
  CHART_TOOLTIP_ITEM_STYLE,
  CHART_TOOLTIP_LABEL_STYLE,
  CHART_TOOLTIP_STYLE,
  formatCompactAxisCurrency,
} from '../../../ui/chartTheme'
import { ReportHeader, ReportPrintButton } from '../components/ReportHeader'
import { Table as TableIcon, BarChart3, TrendingUp, TrendingDown, LineChart, ArrowUpRight } from 'lucide-react'

type Horizon = '3m' | '6m' | '12m' | '24m' | 'all'

export default function TrendsScreen() {
  const { t } = useTranslation()
  const navigate = useNavigate()
  const { baseCurrency, locale } = useSettingsStore()
  const reduceMotion = useReducedMotion()
  const [viewMode, setViewMode] = useState<'visual' | 'table'>('visual')
  const [horizon, setHorizon] = useState<Horizon>('6m')
  const [selectedMonth, setSelectedMonth] = useState<string | null>(null)

  const todayStr = todayLocal()
  const currentMonth = todayStr.substring(0, 7)

  const transactions = useAllTransactions()

  // Dynamic month list for selected horizon (supports 3M, 6M, 12M, 24M, or full multi-year history)
  const monthList = useMemo(() => {
    let count = horizon === '3m' ? 3 : horizon === '6m' ? 6 : horizon === '12m' ? 12 : 24
    if (horizon === 'all' && transactions && transactions.length > 0) {
      let earliestYm = currentMonth
      for (const tx of transactions) {
        const ym = tx.occurredOn.substring(0, 7)
        if (ym && ym < earliestYm) earliestYm = ym
      }
      const [ey, em] = earliestYm.split('-').map(Number)
      const [cy, cm] = currentMonth.split('-').map(Number)
      const diff = ((cy ?? 2026) - (ey ?? 2026)) * 12 + ((cm ?? 1) - (em ?? 1)) + 1
      count = Math.min(60, Math.max(1, diff))
    }

    const list: string[] = []
    let cursor = currentMonth
    for (let i = 0; i < count; i++) {
      list.unshift(cursor)
      cursor = subtractOneMonth(cursor)
    }
    return list
  }, [currentMonth, horizon, transactions])

  const trends = useMemo(() => {
    if (!transactions) return []
    return calculateMonthlyTrends(transactions, monthList)
  }, [transactions, monthList])

  const chartData = useMemo(() => {
    return trends.map((item) => ({
      month: item.month,
      monthLabel: item.month.length >= 7 ? `${item.month.substring(2, 4)}-${item.month.substring(5)}` : item.month,
      income: item.incomeMinor,
      expense: item.expenseMinor,
      savings: item.incomeMinor - item.expenseMinor,
    }))
  }, [trends])

  const inspectedMonthItem = useMemo(() => {
    const key = selectedMonth ?? trends[trends.length - 1]?.month
    return trends.find((t) => t.month === key) ?? null
  }, [trends, selectedMonth])

  const totals = useMemo(() => {
    const totalIncome = trends.reduce((acc, t) => acc + t.incomeMinor, 0)
    const totalExpense = trends.reduce((acc, t) => acc + t.expenseMinor, 0)
    const count = trends.length || 1
    return {
      avgIncome: Math.round(totalIncome / count),
      avgExpense: Math.round(totalExpense / count),
      netSavings: totalIncome - totalExpense,
    }
  }, [trends])

  if (transactions === undefined) {
    return (
      <Page width="default" className="space-y-6">
        <ReportHeader />
        <SkeletonCard className="h-40" />
        <SkeletonCard className="h-64" />
      </Page>
    )
  }

  return (
    <Page width="wide" className="space-y-3 md:space-y-5">
      <ReportHeader />

      <div className="space-y-2 sm:space-y-3">
        <div>
          <h1 className="sr-only md:not-sr-only text-2xl font-bold text-text tracking-tight">
            {t('reports.monthlyTrends', 'Monthly Cash Flow Trends')}
          </h1>
          <p className="hidden md:block text-xs sm:text-sm text-text-muted mt-0.5">
            Income vs Expense across {monthList.length} month(s)
          </p>
        </div>

        {/* Single-Row Interactive Horizon Pills + View Mode Toggle + Print */}
        <div className="flex items-center justify-between gap-1.5 sm:gap-2">
          <div className="flex flex-nowrap items-center gap-1.5 overflow-x-auto no-scrollbar whitespace-nowrap flex-1 min-w-0 py-0.5">
            {(
              [
                { id: '3m', label: '3M' },
                { id: '6m', label: '6M' },
                { id: '12m', label: '12M' },
                { id: '24m', label: '24M' },
                { id: 'all', label: t('common.all', 'All History') },
              ] as Array<{ id: Horizon; label: string }>
            ).map((h) => (
              <button
                key={h.id}
                type="button"
                onClick={() => setHorizon(h.id)}
                className={`shrink-0 px-3 py-1.5 min-h-[36px] rounded-lg text-xs font-semibold border transition-colors ${
                  horizon === h.id
                    ? 'bg-primary text-primary-foreground border-primary'
                    : 'bg-surface border-border text-text-muted hover:text-text hover:bg-surface-overlay'
                }`}
              >
                {h.label}
              </button>
            ))}
          </div>

          <Button
            variant="outline"
            size="sm"
            onClick={() => setViewMode(viewMode === 'visual' ? 'table' : 'visual')}
            aria-label={viewMode === 'visual' ? 'View as table' : 'View chart'}
            className="min-h-[44px] min-w-[44px] sm:min-h-0 sm:h-9 px-2.5 shrink-0"
          >
            {viewMode === 'visual' ? <TableIcon size={16} /> : <BarChart3 size={16} />}
          </Button>
          <ReportPrintButton />
        </div>
      </div>

      {/* Desktop Split: Left 6-Month Summary Rail + Right Trajectory Chart/Table */}
      <CurrencyMigrationGate>
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 sm:gap-5 items-start">
      <div data-testid="trends-kpi-grid" className="lg:col-span-4 grid grid-cols-1 sm:grid-cols-3 lg:grid-cols-1 gap-2.5 sm:gap-3.5 stagger-in">
        <Card className="p-3.5 sm:p-4 rounded-2xl space-y-1.5 sm:space-y-2">
          <div className="flex items-center justify-between text-xs text-text-muted">
            <span className="font-semibold">Avg Monthly Income</span>
            <div className="w-7 h-7 rounded-lg bg-success/10 text-success flex items-center justify-center">
              <TrendingUp size={14} />
            </div>
          </div>
          <Amount
            minor={totals.avgIncome}
            currency={baseCurrency}
            tone="income"
            showSign={false}
            size="lg"
            className="font-bold block"
          />
        </Card>

        <Card className="p-4 rounded-2xl space-y-2">
          <div className="flex items-center justify-between text-xs text-text-muted">
            <span className="font-semibold">Avg Monthly Expense</span>
            <div className="w-7 h-7 rounded-lg bg-danger/10 text-danger flex items-center justify-center">
              <TrendingDown size={14} />
            </div>
          </div>
          <Amount
            minor={totals.avgExpense}
            currency={baseCurrency}
            tone="expense"
            showSign={totals.avgExpense > 0}
            size="lg"
            className="font-bold block"
          />
        </Card>

        <Card className="p-4 rounded-2xl space-y-2">
          <div className="flex items-center justify-between text-xs text-text-muted">
            <span className="font-semibold">{monthList.length}M Net Savings</span>
            <div className="w-7 h-7 rounded-lg bg-primary/10 text-primary flex items-center justify-center">
              <LineChart size={14} />
            </div>
          </div>
          <Amount
            minor={totals.netSavings}
            currency={baseCurrency}
            tone={totals.netSavings >= 0 ? 'income' : 'expense'}
            showSign={totals.netSavings < 0}
            size="lg"
            className="font-bold block"
          />
        </Card>

        {inspectedMonthItem && (
          <Card className="p-4 rounded-2xl space-y-2.5 sm:col-span-3 lg:col-span-1">
            <div className="flex items-center justify-between text-xs">
              <span className="font-bold text-text">Inspecting {inspectedMonthItem.month}</span>
              <Badge variant={inspectedMonthItem.netMinor >= 0 ? 'success' : 'danger'} size="sm">
                Net {inspectedMonthItem.netMinor >= 0 ? '+' : ''}
                {formatMoney(inspectedMonthItem.netMinor, baseCurrency, locale)}
              </Badge>
            </div>
            <div className="grid grid-cols-2 gap-2 text-xs">
              <div>
                <span className="text-text-muted block text-xs">Income</span>
                <Amount minor={inspectedMonthItem.incomeMinor} currency={baseCurrency} tone="income" showSign={true} className="font-bold text-xs" />
              </div>
              <div className="text-right">
                <span className="text-text-muted block text-xs">Expense</span>
                <Amount minor={inspectedMonthItem.expenseMinor} currency={baseCurrency} tone="expense" showSign={inspectedMonthItem.expenseMinor > 0} className="font-bold text-xs" />
              </div>
            </div>
            <button
              type="button"
              onClick={() => navigate(`/transactions?from=${inspectedMonthItem.month}-01&to=${inspectedMonthItem.month}-31`)}
              className="text-xs font-semibold text-primary hover:underline inline-flex items-center gap-1 pt-0.5"
            >
              <span>View Month in Ledger</span>
              <ArrowUpRight size={13} />
            </button>
          </Card>
        )}
      </div>

      <div className="lg:col-span-8">
      {trends.length === 0 ? (
        <EmptyState
          icon={<LineChart size={32} />}
          title="No trend data available"
          description="Log income and expense transactions to see historical trends here."
        />
      ) : (
        <div className="space-y-6">
          {viewMode === 'visual' ? (
            <Card className="p-3.5 sm:p-5 rounded-2xl space-y-2.5 sm:space-y-4">
              {/* Legend */}
              <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 text-xs pb-2 border-b border-border/40">
                <span className="font-bold text-text-muted">
                  {monthList.length}-Month Trajectory
                </span>
                <div className="flex items-center gap-3 font-medium shrink-0">
                  <div className="flex items-center gap-1.5">
                    <span className="w-2.5 h-2.5 rounded-full bg-income" />
                    <span className="text-text">{t('reports.income', 'Income')}</span>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <span className="w-2.5 h-2.5 rounded-full bg-primary" />
                    <span className="text-text">{t('reports.expenses', 'Expenses')}</span>
                  </div>
                </div>
              </div>

              {/* Recharts ComposedChart: Area (Income) + Bar (Expense) */}
              <div className="h-52 sm:h-72 w-full pt-1">
                <ResponsiveContainer width="100%" height="100%">
                  <ComposedChart data={chartData} margin={{ top: 10, right: 10, left: 0, bottom: 0 }}>
                    <defs>
                      <linearGradient id="incomeTrendGrad" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="5%" stopColor="#10B981" stopOpacity={0.4} />
                        <stop offset="95%" stopColor="#10B981" stopOpacity={0.0} />
                      </linearGradient>
                    </defs>
                    <CartesianGrid strokeDasharray="3 3" stroke={CHART_COLORS.border} opacity={0.35} />
                    <XAxis
                      dataKey="monthLabel"
                      stroke={CHART_COLORS.textMuted}
                      tick={{ fill: CHART_COLORS.textMuted }}
                      fontSize={11}
                      tickLine={false}
                    />
                    <YAxis
                      stroke={CHART_COLORS.textMuted}
                      tick={{ fill: CHART_COLORS.textMuted }}
                      fontSize={11}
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
                    <Area
                      type="monotone"
                      dataKey="income"
                      name="Income"
                      stroke="#10B981"
                      strokeWidth={2.5}
                      fillOpacity={1}
                      fill="url(#incomeTrendGrad)"
                      isAnimationActive={!reduceMotion}
                    />
                    <Bar
                      dataKey="expense"
                      name="Expense"
                      fill={CHART_COLORS.primary}
                      radius={[4, 4, 0, 0]}
                      maxBarSize={36}
                      isAnimationActive={!reduceMotion}
                    />
                  </ComposedChart>
                </ResponsiveContainer>
              </div>
            </Card>
          ) : (
            <Card className="p-0 rounded-2xl overflow-hidden">
              <div className="overflow-x-auto">
              <table className="w-full text-xs text-left">
                <thead className="bg-surface-overlay text-text-muted text-xs border-b border-border/50">
                  <tr>
                    <th className="p-3.5">Month</th>
                    <th className="p-3.5">Income</th>
                    <th className="p-3.5">Expense</th>
                    <th className="p-3.5 text-right">Net Savings</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border/40 text-text">
                  {trends.map((item) => {
                    const net = item.incomeMinor - item.expenseMinor
                    return (
                      <tr
                        key={item.month}
                        onClick={() => setSelectedMonth(item.month)}
                        className={`cursor-pointer hover:bg-surface-overlay/50 transition-colors ${
                          inspectedMonthItem?.month === item.month ? 'bg-primary/5' : ''
                        }`}
                      >
                        <td className="p-3.5 font-bold">{item.month}</td>
                        <td className="p-3.5 text-success font-semibold">
                          +{formatMoney(item.incomeMinor, baseCurrency, locale)}
                        </td>
                        <td className="p-3.5 text-danger font-semibold">
                          -{formatMoney(item.expenseMinor, baseCurrency, locale)}
                        </td>
                        <td className={`p-3.5 text-right font-bold ${net >= 0 ? 'text-success' : 'text-danger'}`}>
                          {net >= 0 ? '+' : ''}{formatMoney(net, baseCurrency, locale)}
                        </td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
              </div>
            </Card>
          )}
        </div>
      )}
      </div>
      </div>
      </CurrencyMigrationGate>
    </Page>
  )
}
