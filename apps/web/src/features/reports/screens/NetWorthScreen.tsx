import React, { useCallback, useMemo, useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { useTranslation } from 'react-i18next'
import {
  AreaChart,
  Area,
  XAxis,
  YAxis,
  Tooltip,
  ResponsiveContainer,
  CartesianGrid,
} from 'recharts'
import { db } from '../../../db/db'
import { useAllTransactions } from '../../../db/transactionStore'
import { useSettingsStore } from '../../settings/stores/settingsStore'
import { netWorth, netWorthSeries } from '../../../domain/balance'
import { daysInMonth, subtractOneMonth, todayLocal } from '../../../domain/dates'
import { formatMoney } from '../../../lib/money'
import { useReducedMotion } from '../../../lib/reducedMotion'
import {
  Page,
  PageHeader,
  Card,
  Amount,
  Button,
  EmptyState,
  SkeletonCard,
} from '../../../ui'
import {
  CHART_COLORS,
  CHART_LINE_CURSOR,
  CHART_TOOLTIP_ITEM_STYLE,
  CHART_TOOLTIP_LABEL_STYLE,
  CHART_TOOLTIP_STYLE,
  formatCompactAxisCurrency,
} from '../../../ui/chartTheme'
import { ReportHeader } from '../components/ReportHeader'
import { ShieldCheck, TrendingUp, Table as TableIcon, AreaChart as AreaChartIcon } from 'lucide-react'

import { useFxRatesMap } from '../../fx/hooks/useFxRatesMap'
import { CurrencyMigrationGate, FxUnavailableNotice } from '../../fx/components/CurrencyMigrationGate'

export default function NetWorthScreen() {
  const { t } = useTranslation()
  const { baseCurrency, locale, useMarketValueInNetWorth } = useSettingsStore()
  const reduceMotion = useReducedMotion()
  const [viewMode, setViewMode] = useState<'visual' | 'table'>('visual')

  const todayStr = todayLocal()
  const currentMonth = todayStr.substring(0, 7)

  const accounts = useLiveQuery(() => db.accounts.filter((a) => !a.deletedAt).toArray(), [])
  const transactions = useAllTransactions()
  const { convertToSync, getMissingCurrencies } = useFxRatesMap()

  const missingFxCurrencies = useMemo(
    () =>
      getMissingCurrencies(
        (accounts ?? [])
          .filter((a) => !a.archivedAt && !a.excludeFromNetWorth)
          .map((a) => a.currency),
        baseCurrency,
      ),
    [accounts, getMissingCurrencies, baseCurrency],
  )

  const getBaseAmount = useCallback(
    (minor: number, currency: string) => convertToSync(minor, currency, baseCurrency) ?? 0,
    [convertToSync, baseCurrency],
  )

  // Current Net Worth
  const currentNW = useMemo(() => {
    if (!accounts || !transactions) return { assets: 0, liabilities: 0, netWorth: 0 }
    return netWorth(accounts, transactions, getBaseAmount, undefined, useMarketValueInNetWorth)
  }, [accounts, transactions, getBaseAmount, useMarketValueInNetWorth])

  // Month-end points for the last 6 months (computed in a single pass)
  const monthlyHistory = useMemo(() => {
    if (!accounts || !transactions) return []

    let cursor = currentMonth
    const months: string[] = []
    for (let i = 0; i < 6; i++) {
      months.unshift(cursor)
      cursor = subtractOneMonth(cursor)
    }

    const dates = months.map((m) => {
      const parts = m.split('-').map(Number)
      const year = parts[0] ?? 2026
      const month = parts[1] ?? 1
      const lastDay = daysInMonth(year, month)
      return `${m}-${String(lastDay).padStart(2, '0')}`
    })

    const points = netWorthSeries(accounts, transactions, dates, getBaseAmount)

    return months.map((m, idx) => ({
      month: m,
      monthLabel: m.substring(5),
      date: dates[idx]!,
      ...points[idx]!,
    }))
  }, [accounts, transactions, currentMonth, getBaseAmount])

  if (accounts === undefined || transactions === undefined) {
    return (
      <Page width="default" className="space-y-6">
        <ReportHeader />
        <SkeletonCard className="h-44" />
        <SkeletonCard className="h-64" />
      </Page>
    )
  }

  return (
    <Page width="default" className="space-y-6">
      <ReportHeader />

      <PageHeader
        title={t('reports.netWorthHistory', 'Net Worth History')}
        subtitle="Assets vs Liabilities trajectory over the last 6 months"
        hideSubtitleOnMobile
        action={
          <Button
            variant="outline"
            size="sm"
            onClick={() => setViewMode(viewMode === 'visual' ? 'table' : 'visual')}
            aria-label={viewMode === 'visual' ? 'View as table' : 'View chart'}
            className="h-9 px-2.5"
          >
            {viewMode === 'visual' ? <TableIcon size={16} /> : <AreaChartIcon size={16} />}
          </Button>
        }
      />

      <CurrencyMigrationGate>
      <FxUnavailableNotice missingCurrencies={missingFxCurrencies} baseCurrency={baseCurrency} />

      {/* Hero Net Worth Card */}
      <Card variant="hero" className="p-6 rounded-3xl relative overflow-hidden space-y-4">
        <div className="flex items-center justify-between">
          <span className="text-xs font-semibold uppercase tracking-wider text-text-muted">
            Current Net Worth
          </span>
          <div className="w-8 h-8 rounded-xl bg-primary/10 text-primary flex items-center justify-center">
            <ShieldCheck size={18} />
          </div>
        </div>

        <Amount
          minor={currentNW.netWorth}
          currency={baseCurrency}
          tone="neutral"
          showSign={currentNW.netWorth < 0}
          size="display"
          className="font-black block"
        />

        <div className="grid grid-cols-2 gap-4 pt-4 border-t border-border/40 text-xs">
          <div className="min-w-0">
            <span className="text-text-muted block">Total Assets</span>
            <Amount
              minor={currentNW.assets}
              currency={baseCurrency}
              tone="income"
              showSign={false}
              className="block mt-0.5 !text-[clamp(14px,4.2vw,18px)] font-extrabold tabular-nums whitespace-nowrap"
            />
          </div>
          <div className="min-w-0">
            <span className="text-text-muted block">Total Liabilities</span>
            <Amount
              minor={currentNW.liabilities}
              currency={baseCurrency}
              tone="danger"
              showSign={false}
              className="block mt-0.5 !text-[clamp(14px,4.2vw,18px)] font-extrabold tabular-nums whitespace-nowrap"
            />
          </div>
        </div>
      </Card>

      {accounts.length === 0 ? (
        <EmptyState
          icon={<ShieldCheck size={32} />}
          title="No accounts found"
          description="Add bank accounts, credit cards, or investments to start tracking your net worth."
        />
      ) : (
        <div className="space-y-6">
          {viewMode === 'visual' ? (
            <Card className="p-6 rounded-2xl space-y-4">
              <div className="flex items-center justify-between pb-2 border-b border-border/40 text-xs">
                <span className="font-bold text-text-muted uppercase tracking-wider">
                  6-Month Valuation Trajectory
                </span>
                <span className="text-text-muted font-medium">Month-end balances</span>
              </div>

              <div className="h-72 w-full pt-2">
                <ResponsiveContainer width="100%" height="100%">
                  <AreaChart data={monthlyHistory} margin={{ top: 10, right: 10, left: 0, bottom: 0 }}>
                    <defs>
                      <linearGradient id="netWorthGrad" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="5%" stopColor={CHART_COLORS.primary} stopOpacity={0.4} />
                        <stop offset="95%" stopColor={CHART_COLORS.primary} stopOpacity={0.0} />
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
                      cursor={CHART_LINE_CURSOR}
                      contentStyle={CHART_TOOLTIP_STYLE}
                      itemStyle={CHART_TOOLTIP_ITEM_STYLE}
                      labelStyle={CHART_TOOLTIP_LABEL_STYLE}
                    />
                    <Area
                      type="monotone"
                      dataKey="netWorth"
                      name="Net Worth"
                      stroke={CHART_COLORS.primary}
                      strokeWidth={2.5}
                      fillOpacity={1}
                      fill="url(#netWorthGrad)"
                      isAnimationActive={!reduceMotion}
                    />
                  </AreaChart>
                </ResponsiveContainer>
              </div>
            </Card>
          ) : (
            <Card className="p-0 rounded-2xl overflow-hidden">
              <div className="overflow-x-auto">
              <table className="w-full text-xs text-left">
                <thead className="bg-surface-overlay text-text-muted uppercase text-xs tracking-wider border-b border-border/50">
                  <tr>
                    <th className="p-3.5">Month</th>
                    <th className="p-3.5">Assets</th>
                    <th className="p-3.5">Liabilities</th>
                    <th className="p-3.5 text-right">Net Worth</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border/40 text-text">
                  {monthlyHistory.map((row) => (
                    <tr key={row.month} className="hover:bg-surface-overlay/40 transition-colors">
                      <td className="p-3.5 font-bold">{row.month}</td>
                      <td className="p-3.5 text-success font-semibold">
                        {formatMoney(row.assets, baseCurrency, locale)}
                      </td>
                      <td className="p-3.5 text-danger font-semibold">
                        {formatMoney(row.liabilities, baseCurrency, locale)}
                      </td>
                      <td className="p-3.5 text-right font-black">
                        {formatMoney(row.netWorth, baseCurrency, locale)}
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
