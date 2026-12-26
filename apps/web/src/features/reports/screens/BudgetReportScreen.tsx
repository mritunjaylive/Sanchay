import React, { useState, useMemo } from 'react'
import { useNavigate } from 'react-router-dom'
import { useLiveQuery } from 'dexie-react-hooks'
import { useTranslation } from 'react-i18next'
import {
  BarChart,
  Bar,
  XAxis,
  YAxis,
  Tooltip,
  ResponsiveContainer,
  CartesianGrid,
} from 'recharts'
import { db } from '../../../db/db'
import { useAllTransactions } from '../../../db/transactionStore'
import { useSettingsStore } from '../../settings/stores/settingsStore'
import { useAuthStore } from '../../auth/stores/authStore'
import { calculateBudgetStatus, getEffectiveBudget } from '../../../domain/budgets'
import { addOneMonth, subtractOneMonth, todayLocal, formatYearMonthLabel } from '../../../domain/dates'
import { formatMoney } from '../../../lib/money'
import { useReducedMotion } from '../../../lib/reducedMotion'
import {
  Page,
  Card,
  Amount,
  Badge,
  Button,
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
import { CurrencyMigrationGate } from '../../fx/components/CurrencyMigrationGate'
import { ChevronLeft, ChevronRight, Table as TableIcon, BarChart2, Target } from 'lucide-react'

export default function BudgetReportScreen() {
  const { t } = useTranslation()
  const navigate = useNavigate()
  const { baseCurrency, locale } = useSettingsStore()
  const reduceMotion = useReducedMotion()
  const monthStartDay = useAuthStore((s) => s.profile?.monthStartDay) ?? 1
  const [viewMode, setViewMode] = useState<'visual' | 'table'>('visual')

  const todayStr = todayLocal()
  const [currentMonth, setCurrentMonth] = useState(todayStr.substring(0, 7))

  const allBudgets = useLiveQuery(() => db.budgets.filter((b) => !b.deletedAt).toArray(), [])
  const categories = useLiveQuery(() => db.categories.filter((c) => !c.deletedAt).toArray(), [])
  const transactions = useAllTransactions()
  const transactionSplits = useLiveQuery(() => db.transactionSplits.filter((s) => !s.deletedAt).toArray(), [])

  const categoryMap = useMemo(() => {
    const map = new Map<string, string>()
    categories?.forEach((c) => map.set(c.id, c.name))
    return map
  }, [categories])

  const reports = useMemo(() => {
    if (!allBudgets || !transactions) return []

    const list = []
    const overallEffective = getEffectiveBudget(allBudgets, null, currentMonth)
    if (overallEffective) list.push(overallEffective)

    const categoryIds = Array.from(new Set(allBudgets.map((b) => b.categoryId).filter(Boolean))) as string[]
    for (const catId of categoryIds) {
      const eff = getEffectiveBudget(allBudgets, catId, currentMonth)
      if (eff) list.push(eff)
    }

    return list.map((b) =>
      calculateBudgetStatus(
        b,
        allBudgets,
        transactions,
        `${currentMonth}-01`,
        monthStartDay,
        todayStr,
        categories ?? [],
        transactionSplits ?? [],
      ),
    )
  }, [allBudgets, transactions, categories, transactionSplits, currentMonth, monthStartDay, todayStr])

  const chartData = useMemo(() => {
    return reports.map((item) => {
      const title = item.budget.categoryId
        ? categoryMap.get(item.budget.categoryId) ?? 'Category'
        : 'Overall'
      return {
        name: title,
        budget: item.totalAllowedMinor,
        spent: item.spentMinor,
        remaining: item.remainingMinor,
        status: item.status,
      }
    })
  }, [reports, categoryMap])

  if (allBudgets === undefined || transactions === undefined || categories === undefined) {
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

      {/* On <md, ReportHeader already shows "Budget vs Actual" active tab; keep H1 sr-only + 1 compact controls row */}
      <div className="flex items-center justify-between gap-2 md:gap-4">
        <div className="min-w-0 md:flex-1">
          <h1 className="sr-only md:not-sr-only text-2xl font-bold text-text tracking-tight truncate">
            {t('reports.budgetVsActual', 'Budget vs Actual')}
          </h1>
          <p className="hidden md:block text-xs sm:text-sm text-text-muted mt-0.5">
            Adherence and variance for {formatYearMonthLabel(currentMonth, locale)}
          </p>
        </div>

        <div className="flex items-center gap-1.5 sm:gap-2 flex-1 md:flex-none justify-between md:justify-end min-w-0">
          {/* Month Switcher */}
          <div className="flex flex-1 md:flex-none items-center justify-between gap-1 bg-surface-elevated border border-border/60 rounded-xl p-1 shadow-xs min-w-0">
            <button
              type="button"
              onClick={() => setCurrentMonth(subtractOneMonth(currentMonth))}
              className="p-1 rounded-lg text-text-muted hover:text-text hover:bg-surface-overlay focus:outline-none focus:ring-1 focus:ring-primary min-w-[36px] min-h-[36px] sm:min-w-[32px] sm:min-h-[32px] flex items-center justify-center transition-colors shrink-0"
              aria-label="Previous month"
            >
              <ChevronLeft size={16} />
            </button>
            <span className="px-2 text-xs font-bold text-text min-w-[78px] text-center whitespace-nowrap truncate">
              {formatYearMonthLabel(currentMonth, locale)}
            </span>
            <button
              type="button"
              onClick={() => setCurrentMonth(addOneMonth(currentMonth))}
              className="p-1 rounded-lg text-text-muted hover:text-text hover:bg-surface-overlay focus:outline-none focus:ring-1 focus:ring-primary min-w-[36px] min-h-[36px] sm:min-w-[32px] sm:min-h-[32px] flex items-center justify-center transition-colors shrink-0"
              aria-label="Next month"
            >
              <ChevronRight size={16} />
            </button>
          </div>

          <Button
            variant="outline"
            size="sm"
            onClick={() => setViewMode(viewMode === 'visual' ? 'table' : 'visual')}
            aria-label={viewMode === 'visual' ? 'View as table' : 'View chart'}
            className="min-h-[44px] min-w-[44px] sm:min-h-0 sm:h-9 px-2.5 shrink-0"
          >
            {viewMode === 'visual' ? <TableIcon size={16} /> : <BarChart2 size={16} />}
          </Button>
          <ReportPrintButton />
        </div>
      </div>

      <CurrencyMigrationGate>
      {reports.length === 0 ? (
        <EmptyState
          className="py-5 sm:py-8"
          icon={<Target size={28} />}
          title={t('budgets.noBudgetsTitle', 'No budgets configured')}
          description={`Set up spending limits in Budgets to compare against expenses for ${formatYearMonthLabel(currentMonth, locale)}.`}
          actionLabel={t('budgets.setBudget', 'Set Budget')}
          onAction={() => navigate('/budgets')}
        />
      ) : (
        <div className="space-y-4 sm:space-y-6 stagger-in">
          {viewMode === 'visual' ? (
            <Card data-testid="budget-chart-card" className="p-3.5 sm:p-5 rounded-2xl space-y-2.5 sm:space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 pb-2 border-b border-border/40 text-xs">
                <span className="font-bold text-text-muted whitespace-nowrap">
                  Limits vs Actual Spending
                </span>
                <div className="flex items-center gap-3 font-medium text-text shrink-0 whitespace-nowrap">
                  <span className="inline-flex items-center gap-1.5">
                    <span className="w-2.5 h-2.5 rounded-full bg-[#94A3B8] shrink-0" />
                    <span>{t('budgets.limitLabel', 'Limit')}</span>
                  </span>
                  <span className="inline-flex items-center gap-1.5">
                    <span className="w-2.5 h-2.5 rounded-full bg-primary shrink-0" />
                    <span>{t('budgets.spentLabel', 'Spent')}</span>
                  </span>
                </div>
              </div>

              <div
                className="w-full pt-1"
                style={{
                  height: chartData.length <= 1 ? 104 : Math.max(136, chartData.length * 56),
                }}
              >
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart
                    layout="vertical"
                    data={chartData}
                    margin={{ top: 8, right: 12, left: 0, bottom: 0 }}
                    barGap={6}
                  >
                    <CartesianGrid strokeDasharray="3 3" stroke={CHART_COLORS.border} opacity={0.35} />
                    <XAxis
                      type="number"
                      stroke={CHART_COLORS.textMuted}
                      tick={{ fill: CHART_COLORS.textMuted }}
                      fontSize={12}
                      tickLine={false}
                      tickFormatter={(val) => formatCompactAxisCurrency(Number(val), baseCurrency)}
                    />
                    <YAxis
                      type="category"
                      dataKey="name"
                      stroke={CHART_COLORS.text}
                      tick={{ fill: CHART_COLORS.text }}
                      fontSize={12}
                      tickLine={false}
                      width={68}
                    />
                    <Tooltip
                      formatter={(val: number) => formatMoney(val, baseCurrency, locale)}
                      cursor={CHART_BAR_CURSOR}
                      contentStyle={CHART_TOOLTIP_STYLE}
                      itemStyle={CHART_TOOLTIP_ITEM_STYLE}
                      labelStyle={CHART_TOOLTIP_LABEL_STYLE}
                    />
                    <Bar dataKey="budget" name="Budget" fill="#94A3B8" radius={[0, 4, 4, 0]} barSize={18} isAnimationActive={!reduceMotion} />
                    <Bar dataKey="spent" name="Spent" fill={CHART_COLORS.primary} radius={[0, 4, 4, 0]} barSize={18} isAnimationActive={!reduceMotion} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </Card>
          ) : (
            <Card className="p-0 rounded-2xl overflow-hidden">
              <div className="overflow-x-auto">
              <table className="w-full text-xs text-left">
                <thead className="bg-surface-overlay text-text-muted text-xs border-b border-border/50">
                  <tr>
                    <th className="p-3.5">Category</th>
                    <th className="p-3.5">Budget</th>
                    <th className="p-3.5">Actual Spent</th>
                    <th className="p-3.5">Remaining</th>
                    <th className="p-3.5 text-right">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border/40 text-text">
                  {reports.map((item) => {
                    const title = item.budget.categoryId
                      ? categoryMap.get(item.budget.categoryId) ?? 'Category'
                      : 'Overall Budget'
                    const isOver = item.status === 'over'
                    const isWarning = item.status === 'warning'

                    return (
                      <tr key={item.budget.id} className="hover:bg-surface-overlay/40 transition-colors">
                        <td className="p-3.5 font-bold">{title}</td>
                        <td className="p-3.5 font-semibold text-text-muted">
                          {formatMoney(item.totalAllowedMinor, baseCurrency, locale)}
                        </td>
                        <td className="p-3.5 font-bold text-text">
                          {formatMoney(item.spentMinor, baseCurrency, locale)}
                        </td>
                        <td
                          className={`p-3.5 font-bold ${
                            item.remainingMinor < 0 ? 'text-danger' : 'text-success'
                          }`}
                        >
                          {formatMoney(item.remainingMinor, baseCurrency, locale)}
                        </td>
                        <td className="p-3.5 text-right">
                          <Badge
                            variant={isOver ? 'danger' : isWarning ? 'warning' : 'success'}
                            size="sm"
                          >
                            {isOver ? 'Over' : isWarning ? 'Warning' : 'On Track'}
                          </Badge>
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
      </CurrencyMigrationGate>
    </Page>
  )
}
