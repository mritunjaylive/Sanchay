import React, { useMemo, useState } from 'react'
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
  ReferenceLine,
} from 'recharts'
import { db } from '../../../db/db'
import { useAllTransactions } from '../../../db/transactionStore'
import { useSettingsStore } from '../../settings/stores/settingsStore'
import { useFxRatesMap } from '../../fx/hooks/useFxRatesMap'
import { calculateSafeToSpend } from '../../../domain/forecast'
import { todayLocal } from '../../../domain/dates'
import { formatMoney } from '../../../lib/money'
import { formatDayLabel } from '../../../lib/formatDayLabel'
import { useReducedMotion } from '../../../lib/reducedMotion'
import {
  Page,
  Card,
  Amount,
  Badge,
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
import { ReportHeader, ReportPrintButton } from '../components/ReportHeader'
import { CurrencyMigrationGate, FxUnavailableNotice } from '../../fx/components/CurrencyMigrationGate'
import { ShieldCheck, CalendarClock, CreditCard, Receipt, Building } from 'lucide-react'

export default function ForecastScreen() {
  const { t } = useTranslation()
  const { baseCurrency, locale } = useSettingsStore()
  const reduceMotion = useReducedMotion()
  const [horizonDays, setHorizonDays] = useState<7 | 14 | 30 | 60>(30)

  const todayStr = todayLocal()
  const accounts = useLiveQuery(() => db.accounts.filter((a) => !a.deletedAt).toArray(), [])
  const transactions = useAllTransactions()
  const recurringRules = useLiveQuery(() => db.recurringRules.filter((r) => !r.deletedAt).toArray(), [])
  const recurringOverrides = useLiveQuery(
    () => db.recurringOverrides.filter((o) => !o.deletedAt).toArray(),
    [],
  )
  const loanTerms = useLiveQuery(() => db.loanTerms.filter((l) => !l.deletedAt).toArray(), [])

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

  const isLoading =
    accounts === undefined ||
    transactions === undefined ||
    recurringRules === undefined ||
    recurringOverrides === undefined ||
    loanTerms === undefined

  const forecast = useMemo(() => {
    if (isLoading) return null
    return calculateSafeToSpend({
      accounts,
      transactions,
      recurringRules,
      recurringOverrides,
      loanTerms,
      asOfDate: todayStr,
      horizonDays,
      getBaseAmount: (minor, curr) => convertToSync(minor, curr, baseCurrency) ?? 0,
    })
  }, [
    isLoading,
    accounts,
    transactions,
    recurringRules,
    recurringOverrides,
    loanTerms,
    todayStr,
    horizonDays,
    convertToSync,
    baseCurrency,
  ])

  const chartData = useMemo(() => {
    if (!forecast) return []
    return forecast.timeline.map((pt) => ({
      date: pt.date,
      label: pt.date.slice(5),
      projected: Math.round(pt.projectedLiquidMinor / 100),
      projectedMinor: pt.projectedLiquidMinor,
      outflowMinor: pt.outflowMinor,
    }))
  }, [forecast])

  if (isLoading || !forecast) {
    return (
      <Page width="default" className="space-y-6">
        <ReportHeader />
        <SkeletonCard className="h-44" />
        <SkeletonCard className="h-64" />
      </Page>
    )
  }

  const kindIcon = (kind: string) => {
    if (kind === 'card_due') return <CreditCard size={15} className="text-amber-500" />
    if (kind === 'loan_emi') return <Building size={15} className="text-expense" />
    return <Receipt size={15} className="text-primary" />
  }

  return (
    <Page width="default" className="space-y-3 md:space-y-5 pb-20">
      <ReportHeader />

      {/* On <md, hide duplicate "Forecast" H1 and expand 7d/14d/30d/60d segmented control across one controls row */}
      <div className="flex items-center justify-between gap-2 md:gap-4">
        <div className="min-w-0 md:flex-1">
          <h1 className="sr-only md:not-sr-only text-2xl font-bold text-text tracking-tight truncate">
            {t('forecast.title', 'Cashflow Forecast')}
          </h1>
          <p className="hidden md:block text-xs sm:text-sm text-text-muted mt-0.5">
            {t(
              'forecast.subtitle',
              'Liquid cash minus upcoming card dues, scheduled bills, and loan EMIs',
            )}
          </p>
        </div>

        <div className="flex items-center gap-1.5 sm:gap-2 flex-1 md:flex-none min-w-0">
          <div className="grid grid-cols-4 flex-1 md:inline-flex md:flex-none rounded-xl border border-border bg-surface-overlay/85 p-0.5 gap-0.5 whitespace-nowrap">
            {([7, 14, 30, 60] as const).map((days) => (
              <button
                key={days}
                type="button"
                onClick={() => setHorizonDays(days)}
                className={`px-2.5 py-1.5 min-h-[36px] text-xs font-semibold rounded-lg transition-colors text-center ${
                  horizonDays === days
                    ? 'bg-primary text-primary-foreground shadow-xs'
                    : 'text-text-muted hover:text-text'
                }`}
              >
                {days}d
              </button>
            ))}
          </div>
          <ReportPrintButton />
        </div>
      </div>

      {/* Safe to Spend Hero */}
      <CurrencyMigrationGate>
      <FxUnavailableNotice missingCurrencies={missingFxCurrencies} baseCurrency={baseCurrency} />
      <Card data-testid="forecast-hero-card" variant="hero" className="p-4 sm:p-6 rounded-2xl sm:rounded-3xl space-y-3 sm:space-y-4 overflow-hidden">
        <div className="flex items-center justify-between">
          <span className="text-xs font-semibold text-text-muted">
            {t('forecast.safeToSpendLabel', 'Safe to Spend ({{days}}-Day Horizon)', {
              days: horizonDays,
            })}
          </span>
          <div className="w-8 h-8 rounded-xl bg-primary/10 text-primary flex items-center justify-center">
            <ShieldCheck size={18} />
          </div>
        </div>

        <Amount
          minor={forecast.safeToSpendMinor}
          currency={baseCurrency}
          tone={forecast.safeToSpendMinor >= 0 ? 'income' : 'expense'}
          showSign={forecast.safeToSpendMinor < 0}
          size="display"
          className="font-bold block"
        />

        <div className="grid grid-cols-2 gap-4 pt-4 border-t border-border/40 text-xs">
          <div className="min-w-0">
            <span className="text-text-muted block">
              {t('forecast.liquidCash', 'Liquid Cash (Cash + Bank + Wallets)')}
            </span>
            <Amount
              minor={forecast.liquidAssetsMinor}
              currency={baseCurrency}
              tone="income"
              showSign={false}
              size="lg"
              className="text-base sm:text-lg font-bold block mt-0.5 tabular-nums break-words"
            />
          </div>
          <div className="min-w-0">
            <span className="text-text-muted block">
              {t('forecast.upcomingObligations', 'Upcoming Obligations')} ({forecast.obligations.length})
            </span>
            <Amount
              minor={forecast.upcomingObligationsMinor}
              currency={baseCurrency}
              tone={forecast.upcomingObligationsMinor > 0 ? 'expense' : 'neutral'}
              showSign={false}
              size="lg"
              className="text-base sm:text-lg font-bold block mt-0.5 tabular-nums break-words"
            />
          </div>
        </div>
      </Card>

      {/* Projected Liquid Balance Chart */}
      <Card className="p-5 sm:p-6 rounded-2xl space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-1 pb-2 border-b border-border/40 text-xs">
          <span className="font-semibold text-text">
            {t('forecast.projectedBalanceCurve', 'Projected Liquid Balance Curve')}
          </span>
          <span className="text-text-muted font-mono whitespace-nowrap">
            {forecast.asOfDate} – {forecast.endDate}
          </span>
        </div>

        <div className="h-52 sm:h-64 w-full">
          <ResponsiveContainer width="100%" height="100%">
            <AreaChart data={chartData} margin={{ top: 10, right: 12, left: 0, bottom: 0 }}>
              <defs>
                <linearGradient id="forecastGrad" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="5%" stopColor={CHART_COLORS.primary} stopOpacity={0.35} />
                  <stop offset="95%" stopColor={CHART_COLORS.primary} stopOpacity={0} />
                </linearGradient>
              </defs>
              <CartesianGrid strokeDasharray="3 3" stroke={CHART_COLORS.border} opacity={0.4} />
              <XAxis
                dataKey="label"
                stroke={CHART_COLORS.textMuted}
                tick={{ fontSize: 12, fill: CHART_COLORS.textMuted }}
                axisLine={false}
                tickLine={false}
                minTickGap={20}
              />
              <YAxis
                stroke={CHART_COLORS.textMuted}
                tick={{ fontSize: 12, fill: CHART_COLORS.textMuted }}
                axisLine={false}
                tickLine={false}
                width={48}
                tickFormatter={(val) => formatCompactAxisCurrency(Number(val) * 100, baseCurrency)}
              />
              <ReferenceLine y={0} stroke={CHART_COLORS.danger} strokeDasharray="3 3" />
              <Tooltip
                cursor={CHART_LINE_CURSOR}
                contentStyle={CHART_TOOLTIP_STYLE}
                labelStyle={CHART_TOOLTIP_LABEL_STYLE}
                itemStyle={CHART_TOOLTIP_ITEM_STYLE}
                formatter={(_value, _name, item) => [
                  formatMoney(
                    (item?.payload as { projectedMinor?: number } | undefined)?.projectedMinor ?? 0,
                    baseCurrency,
                    locale,
                  ),
                  t('forecast.projectedLiquid', 'Projected Cash'),
                ]}
              />
              <Area
                type="monotone"
                dataKey="projected"
                stroke={CHART_COLORS.primary}
                strokeWidth={2.5}
                fillOpacity={1}
                fill="url(#forecastGrad)"
                isAnimationActive={!reduceMotion}
              />
            </AreaChart>
          </ResponsiveContainer>
        </div>
      </Card>

      {/* Itemized Obligations */}
      <Card className="p-5 sm:p-6 rounded-2xl space-y-4">
        <div className="flex items-center justify-between pb-2 border-b border-border/40">
          <h2 className="text-sm font-bold text-text flex items-center gap-2">
            <CalendarClock size={16} className="text-primary" />
            <span>{t('forecast.scheduledObligations', 'Scheduled Obligations Breakdown')}</span>
          </h2>
          <Badge variant="neutral" size="sm">
            {forecast.obligations.length}
          </Badge>
        </div>

        {forecast.obligations.length === 0 ? (
          <EmptyState
            icon={<ShieldCheck size={28} />}
            title={t('forecast.noObligations', 'No upcoming obligations')}
            description={t(
              'forecast.noObligationsDesc',
              'No unpaid credit card statements, recurring bills, or loan EMIs fall within this window.',
            )}
          />
        ) : (
          <div className="divide-y divide-border/50">
            {forecast.obligations.map((item) => (
              <div
                key={item.id}
                className="py-3 flex items-center justify-between gap-3 text-xs"
              >
                <div className="flex items-center gap-3 min-w-0">
                  <div className="w-8 h-8 rounded-lg bg-surface-overlay border border-border/60 flex items-center justify-center shrink-0">
                    {kindIcon(item.kind)}
                  </div>
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5 flex-wrap">
                      <span className="font-semibold text-text truncate">{item.title}</span>
                      {item.isOverdue && (
                        <Badge variant="danger" size="sm">
                          {t('bills.overdue', 'Overdue')}
                        </Badge>
                      )}
                    </div>
                    <span className="text-xs text-text-muted block">
                      {formatDayLabel(item.dueDate, locale)} ·{' '}
                      {item.kind === 'card_due'
                        ? t('forecast.kindCard', 'Card Statement Due')
                        : item.kind === 'loan_emi'
                          ? t('forecast.kindLoan', 'Loan EMI')
                          : t('forecast.kindBill', 'Recurring Bill')}
                    </span>
                  </div>
                </div>

                <Amount
                  minor={item.baseAmountMinor}
                  currency={baseCurrency}
                  tone="danger"
                  showSign={false}
                  className="font-bold shrink-0 tabular-nums"
                />
              </div>
            ))}
          </div>
        )}
      </Card>
      </CurrencyMigrationGate>
    </Page>
  )
}
