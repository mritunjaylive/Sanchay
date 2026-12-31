import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { useLiveQuery } from 'dexie-react-hooks'
import { useTranslation } from 'react-i18next'
import { db } from '../../../db/db'
import { useAllTransactions } from '../../../db/transactionStore'
import { useSettingsStore } from '../../settings/stores/settingsStore'
import { useAuthStore } from '../../auth/stores/authStore'
import { periodFor, addOneMonth, subtractOneDay, todayLocal } from '../../../domain/dates'
import { accountBalance, netWorth, netWorthSeries } from '../../../domain/balance'
import { calculateSafeToSpend } from '../../../domain/forecast'
import { calculatePeriodSummary, calculateCategoryBreakdown } from '../../../domain/reports'
import { calculateGoalProgress } from '../../../domain/goals'
import { calculateSpentForCategories } from '../../../domain/budgets'
import { groupActiveSplitsByTransaction } from '../../../domain/splits'
import { occurrences } from '../../../domain/recurrence'
import { formatDayLabel } from '../../../lib/formatDayLabel'
import { formatMoney } from '../../../lib/money'
import { cn } from '../../../lib/cn'
import { perfMark, perfMeasure } from '../../../lib/perfMarks'
import { readHomeSummaryCache, writeHomeSummaryCache } from '../lib/homeSummaryCache'
import { useFxRatesMap } from '../../fx/hooks/useFxRatesMap'
import { CurrencyMigrationGate, FxUnavailableNotice } from '../../fx/components/CurrencyMigrationGate'
import {
  Page,
  Card,
  CardTitle,
  DayBox,
  DayBoxHeader,
  Amount,
  AnimatedNumber,
  Sparkline,
  ProgressBar,
  SkeletonCard,
  PullToRefresh,
} from '../../../ui'
import { ReminderBanners } from '../../notifications/components/ReminderBanners'
import { TransactionRow, useReceiptTransactionIds } from '../../transactions'
import {
  Target,
  Receipt,
  Wallet,
  ShieldCheck,
  ChevronRight,
  ChevronDown,
  Sparkles,
} from 'lucide-react'
import {
  LIABILITY_KINDS,
  type RecurringRule,
  type Account,
  type Category,
  type Transaction,
} from '@sanchay/shared'

function formatDayHeading(isoDate: string, locale: string): string {
  const parts = isoDate.split('-').map(Number)
  if (parts.length !== 3 || !parts[0] || !parts[1] || !parts[2]) return isoDate
  try {
    const dt = new Date(parts[0], parts[1] - 1, parts[2])
    return new Intl.DateTimeFormat(locale || 'en-IN', {
      weekday: 'short',
      day: 'numeric',
      month: 'short',
    }).format(dt)
  } catch {
    return isoDate
  }
}

function formatShortPeriodRange(startIso: string, endIso: string, locale: string): string {
  const sp = startIso.split('-').map(Number)
  const ep = endIso.split('-').map(Number)
  if (sp.length !== 3 || ep.length !== 3 || !sp[0] || !sp[1] || !sp[2] || !ep[0] || !ep[1] || !ep[2]) {
    return `${startIso} – ${endIso}`
  }
  try {
    const loc = locale || 'en-IN'
    const startDate = new Date(sp[0], sp[1] - 1, sp[2])
    const endDate = new Date(ep[0], ep[1] - 1, ep[2])
    const monthFmt = new Intl.DateTimeFormat(loc, { month: 'short' })
    if (sp[0] === ep[0] && sp[1] === ep[1]) {
      return `${sp[2]}–${ep[2]} ${monthFmt.format(endDate)}`
    }
    const dayMonthFmt = new Intl.DateTimeFormat(loc, { day: 'numeric', month: 'short' })
    if (sp[0] === ep[0]) {
      return `${dayMonthFmt.format(startDate)} – ${dayMonthFmt.format(endDate)}`
    }
    const fullFmt = new Intl.DateTimeFormat(loc, { day: 'numeric', month: 'short', year: 'numeric' })
    return `${fullFmt.format(startDate)} – ${fullFmt.format(endDate)}`
  } catch {
    return `${startIso} – ${endIso}`
  }
}

export default function HomeScreen() {
  const { t } = useTranslation()
  const navigate = useNavigate()
  const { hideBalances, baseCurrency, locale, useMarketValueInNetWorth } = useSettingsStore()
  const [forecastExpanded, setForecastExpanded] = useState(false)
  const profile = useAuthStore((s) => s.profile)
  const userId = useAuthStore((s) => s.session?.user?.id ?? s.profile?.userId ?? null)
  const cachedSummary = useMemo(() => readHomeSummaryCache(userId), [userId])
  const monthStartDay = profile?.monthStartDay ?? 1

  const todayStr = useMemo(() => todayLocal(), [])
  const next30DaysStr = useMemo(() => addOneMonth(todayStr), [todayStr])
  const { start: monthStart, end: monthEnd } = useMemo(
    () => periodFor(todayStr, monthStartDay),
    [todayStr, monthStartDay],
  )

  // Consolidated reactive Dexie queries (transactions live in shared in-memory store)
  const transactions = useAllTransactions()
  const coreData = useLiveQuery(async () => {
    const [accounts, categories, loanTerms] = await Promise.all([
      db.accounts.filter((a) => !a.deletedAt).sortBy('sortOrder'),
      db.categories.filter((c) => !c.deletedAt).toArray(),
      db.loanTerms.filter((l) => !l.deletedAt).toArray(),
    ])
    return { accounts, categories, loanTerms }
  }, [])

  const planningData = useLiveQuery(async () => {
    const [
      transactionSplits,
      budgets,
      goals,
      goalContributions,
      recurringRules,
      recurringOverrides,
    ] = await Promise.all([
      db.transactionSplits.filter((s) => !s.deletedAt).toArray(),
      db.budgets.filter((b) => !b.deletedAt).toArray(),
      db.goals.filter((g) => !g.deletedAt).toArray(),
      db.goalContributions.filter((c) => !c.deletedAt).toArray(),
      db.recurringRules.filter((r) => !r.deletedAt).toArray(),
      db.recurringOverrides.filter((o) => !o.deletedAt).toArray(),
    ])
    return {
      transactionSplits,
      budgets,
      goals,
      goalContributions,
      recurringRules,
      recurringOverrides,
    }
  }, [])

  const accounts = coreData?.accounts
  const categories = coreData?.categories
  const loanTerms = coreData?.loanTerms
  const transactionSplits = planningData?.transactionSplits
  const budgets = planningData?.budgets
  const goals = planningData?.goals
  const goalContributions = planningData?.goalContributions
  const recurringRules = planningData?.recurringRules
  const recurringOverrides = planningData?.recurringOverrides

  const isLoading = coreData === undefined || planningData === undefined || transactions === undefined
  const isShowingCachedSnapshot = isLoading && Boolean(cachedSummary)

  const perfMarkedRef = useRef(false)
  useEffect(() => {
    perfMark('sanchay:home-mount')
  }, [])
  useEffect(() => {
    if (!isLoading && !perfMarkedRef.current) {
      perfMarkedRef.current = true
      perfMark('sanchay:home-data-ready')
      perfMeasure('sanchay:home-first-render', 'sanchay:app-start', 'sanchay:home-data-ready')
      perfMeasure('sanchay:home-mount-to-data', 'sanchay:home-mount', 'sanchay:home-data-ready')
    }
  }, [isLoading])

  // Category and Account lookup maps
  const categoryMap = useMemo(() => {
    const map = new Map<string, Category>()
    categories?.forEach((c) => map.set(c.id, c))
    return map
  }, [categories])

  const accountMap = useMemo(() => {
    const map = new Map<string, Account>()
    accounts?.forEach((a) => map.set(a.id, a))
    return map
  }, [accounts])

  // Multi-currency FX conversion for Net Worth
  const { convertToSync, getMissingCurrencies } = useFxRatesMap()

  const missingFxCurrencies = useMemo(() => {
    const activeCurrencies = (accounts ?? [])
      .filter((a) => !a.archivedAt && !a.deletedAt && !a.excludeFromNetWorth)
      .map((a) => a.currency)
    return getMissingCurrencies(activeCurrencies, baseCurrency)
  }, [accounts, getMissingCurrencies, baseCurrency])

  const getBaseAmount = useCallback(
    (minor: number, currency: string) => {
      return convertToSync(minor, currency, baseCurrency) ?? 0
    },
    [convertToSync, baseCurrency],
  )

  // Net worth calculation
  const nw = useMemo(() => {
    if (!accounts || !transactions) return { assets: 0, liabilities: 0, netWorth: 0 }
    return netWorth(accounts, transactions, getBaseAmount, undefined, useMarketValueInNetWorth)
  }, [accounts, transactions, getBaseAmount, useMarketValueInNetWorth])

  // Cashflow forecast ("Safe to Spend": liquid cash minus upcoming obligations in 30d)
  const cashflowForecast = useMemo(() => {
    if (!accounts || !transactions) return null
    return calculateSafeToSpend({
      accounts,
      transactions,
      recurringRules: recurringRules ?? [],
      recurringOverrides: recurringOverrides ?? [],
      loanTerms: loanTerms ?? [],
      asOfDate: todayStr,
      horizonDays: 30,
      getBaseAmount,
    })
  }, [accounts, transactions, recurringRules, recurringOverrides, loanTerms, todayStr, getBaseAmount])

  // 30-day Net worth history for Sparkline
  const last30Days = useMemo(() => {
    const dates: string[] = []
    let cursor = todayStr
    for (let i = 0; i < 30; i++) {
      dates.unshift(cursor)
      cursor = subtractOneDay(cursor)
    }
    return dates
  }, [todayStr])

  const sparklineData = useMemo(() => {
    if (!accounts || !transactions) return []
    return netWorthSeries(accounts, transactions, last30Days, getBaseAmount).map((p) => p.netWorth)
  }, [accounts, transactions, last30Days, getBaseAmount])

  // Net worth 30-day delta
  const nwDeltaMinor = useMemo(() => {
    if (sparklineData.length < 2) return 0
    const startVal = sparklineData[0] !== undefined ? sparklineData[0] : nw.netWorth
    return nw.netWorth - startVal
  }, [sparklineData, nw.netWorth])

  // This month's summary
  const summary = useMemo(() => {
    if (!transactions)
      return {
        incomeMinor: 0,
        expenseMinor: 0,
        netSavingsMinor: 0,
        savingsRatePercent: 0,
        transactionCount: 0,
      }
    return calculatePeriodSummary(transactions, monthStart, monthEnd)
  }, [transactions, monthStart, monthEnd])

  // Safe to spend calculation
  const safeToSpend = useMemo(() => {
    if (!budgets || budgets.length === 0 || !transactions) return null

    const totalBudgetMinor = budgets.reduce((sum, b) => sum + b.amountMinor, 0)
    const hasOverall = budgets.some((b) => b.categoryId === null)
    const budgetCategoryIds = hasOverall
      ? null
      : new Set(budgets.map((b) => b.categoryId).filter((c): c is string => Boolean(c)))

    const splitsByTx = groupActiveSplitsByTransaction(transactionSplits)
    const spentMinor = calculateSpentForCategories(
      transactions,
      monthStart,
      monthEnd,
      budgetCategoryIds,
      splitsByTx,
    )

    const remainingBudgetMinor = Math.max(0, totalBudgetMinor - spentMinor)

    const today = new Date(todayStr)
    const end = new Date(monthEnd)
    const diffTime = end.getTime() - today.getTime()
    const daysLeft = Math.max(1, Math.ceil(diffTime / (1000 * 60 * 60 * 24)) + 1)

    const dailyMinor = Math.round(remainingBudgetMinor / daysLeft)

    return {
      dailyMinor,
      remainingBudgetMinor,
      totalBudgetMinor,
      daysLeft,
      percentRemaining:
        totalBudgetMinor > 0 ? Math.round((remainingBudgetMinor / totalBudgetMinor) * 100) : 0,
    }
  }, [budgets, transactions, transactionSplits, todayStr, monthStart, monthEnd])

  // Upcoming bills in next 30 days
  const upcomingBills = useMemo(() => {
    if (!recurringRules || !recurringOverrides || !transactions) return []

    const items: Array<{
      rule: RecurringRule
      occurrenceDate: string
      isOverdue: boolean
      amountMinor: number
    }> = []

    for (const rule of recurringRules) {
      const ruleOverrides = recurringOverrides.filter((o) => o.ruleId === rule.id)
      const dates = occurrences(rule, rule.startDate, next30DaysStr, ruleOverrides)

      for (const d of dates) {
        const override = ruleOverrides.find((o) => o.occurrenceDate === d)
        if (override?.action === 'skip') continue

        const isPaid = transactions.some(
          (tx) => tx.recurringRuleId === rule.id && tx.recurringOccurrenceDate === d,
        )
        if (isPaid) continue

        const amountMinor =
          override?.action === 'amount_changed' && override.newAmountMinor
            ? override.newAmountMinor
            : rule.amountMinor

        items.push({
          rule,
          occurrenceDate: d,
          isOverdue: d < todayStr,
          amountMinor,
        })
      }
    }

    return items.sort((a, b) => a.occurrenceDate.localeCompare(b.occurrenceDate)).slice(0, 5)
  }, [recurringRules, recurringOverrides, transactions, next30DaysStr, todayStr])

  // Recent 10 transactions grouped into DayBoxes
  const recentTransactions = useMemo(() => {
    if (!transactions) return []
    return transactions.slice(0, 10)
  }, [transactions])
  const recentTxIds = useMemo(() => recentTransactions.map((tx) => tx.id), [recentTransactions])
  const receiptTxIds = useReceiptTransactionIds(recentTxIds)

  const recentGroups = useMemo(() => {
    const map = new Map<
      string,
      {
        date: string
        items: Transaction[]
        incomeMinor: number
        expenseMinor: number
      }
    >()
    for (const tx of recentTransactions) {
      let group = map.get(tx.occurredOn)
      if (!group) {
        group = { date: tx.occurredOn, items: [], incomeMinor: 0, expenseMinor: 0 }
        map.set(tx.occurredOn, group)
      }
      group.items.push(tx)
      const amount = tx.baseAmountMinor ?? tx.amountMinor
      if (tx.type === 'income') group.incomeMinor += amount
      else if (tx.type === 'expense') group.expenseMinor += amount
    }
    return Array.from(map.values())
  }, [recentTransactions])

  // Top spending categories this month
  const topCategories = useMemo(() => {
    if (!transactions || !categories) return []
    return calculateCategoryBreakdown(
      transactions,
      categories,
      monthStart,
      monthEnd,
      'expense',
      transactionSplits,
    ).slice(0, 5)
  }, [transactions, categories, monthStart, monthEnd, transactionSplits])

  // Greeting logic
  const greeting = useMemo(() => {
    const hour = new Date().getHours()
    let timeKey = 'goodMorning'
    if (hour >= 12 && hour < 17) timeKey = 'goodAfternoon'
    else if (hour >= 17) timeKey = 'goodEvening'

    const greetingText = t(`home.${timeKey}`, 'Good day')
    const firstName = profile?.displayName ? profile.displayName.split(' ')[0] : ''
    return firstName ? `${greetingText}, ${firstName}` : greetingText
  }, [t, profile?.displayName])

  const formattedDate = useMemo(() => {
    try {
      const now = new Date()
      return new Intl.DateTimeFormat(locale || 'en-IN', {
        weekday: 'long',
        month: 'short',
        day: 'numeric',
      }).format(now)
    } catch {
      return todayStr
    }
  }, [locale, todayStr])

  useEffect(() => {
    if (isLoading || !userId || !accounts || !transactions) return
    writeHomeSummaryCache({
      userId,
      baseCurrency,
      netWorthMinor: nw.netWorth,
      assetsMinor: nw.assets,
      liabilitiesMinor: nw.liabilities,
      incomeMinor: summary.incomeMinor,
      expenseMinor: summary.expenseMinor,
      netSavingsMinor: summary.netSavingsMinor,
      savingsRatePercent: summary.savingsRatePercent,
      accounts: accounts.slice(0, 5).map((acc) => ({
        id: acc.id,
        name: acc.name,
        kind: acc.kind,
        currency: acc.currency,
        balanceMinor: accountBalance(acc, transactions),
      })),
      updatedAt: new Date().toISOString(),
    })
  }, [isLoading, userId, accounts, transactions, baseCurrency, nw, summary])

  if (isLoading && !cachedSummary) {
    return (
      <Page width="wide" className="space-y-5">
        <div className="flex items-center justify-between">
          <div className="space-y-2">
            <div className="h-7 w-48 bg-surface-elevated animate-pulse rounded-lg" />
            <div className="h-4 w-32 bg-surface-elevated animate-pulse rounded-md" />
          </div>
        </div>
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
          <div className="lg:col-span-8 space-y-4">
            <SkeletonCard className="h-52 rounded-[20px]" />
            <SkeletonCard className="h-64 rounded-[16px]" />
          </div>
          <div className="lg:col-span-4 space-y-4">
            <SkeletonCard className="h-32 rounded-[16px]" />
            <SkeletonCard className="h-32 rounded-[16px]" />
            <SkeletonCard className="h-44 rounded-[16px]" />
          </div>
        </div>
      </Page>
    )
  }

  const handleRefresh = async () => {
    const { syncEngine } = await import('../../sync/services/syncEngine')
    await syncEngine.triggerSync(true)
  }

  const displayNw =
    isShowingCachedSnapshot && cachedSummary
      ? {
          netWorth: cachedSummary.netWorthMinor,
          assets: cachedSummary.assetsMinor,
          liabilities: cachedSummary.liabilitiesMinor,
        }
      : nw
  const displaySummary =
    isShowingCachedSnapshot && cachedSummary
      ? {
          incomeMinor: cachedSummary.incomeMinor,
          expenseMinor: cachedSummary.expenseMinor,
          netSavingsMinor: cachedSummary.netSavingsMinor,
          savingsRatePercent: cachedSummary.savingsRatePercent,
          transactionCount: 0,
        }
      : summary
  const displayCurrency =
    isShowingCachedSnapshot && cachedSummary ? cachedSummary.baseCurrency : baseCurrency
  const displayAccounts =
    isShowingCachedSnapshot && cachedSummary
      ? cachedSummary.accounts
      : (accounts ?? []).slice(0, 5).map((acc) => ({
          id: acc.id,
          name: acc.name,
          kind: acc.kind,
          currency: acc.currency,
          balanceMinor: transactions ? accountBalance(acc, transactions) : acc.openingBalanceMinor,
        }))

  return (
    <PullToRefresh onRefresh={handleRefresh}>
      <Page width="wide" className="space-y-4 sm:space-y-5 stagger-in">
        {/* Greeting Row */}
        <div className="flex items-start justify-between gap-3">
          <div className="space-y-0.5 min-w-0">
            <div className="flex items-center gap-2 flex-wrap">
              <h1 className="text-xl sm:text-2xl font-bold tracking-tight text-text">{greeting}</h1>
              {isShowingCachedSnapshot && (
                <span
                  role="status"
                  aria-live="polite"
                  data-testid="home-updating-badge"
                  className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full bg-surface-overlay border border-border text-xs font-medium text-text-muted"
                >
                  <span aria-hidden="true" className="w-1.5 h-1.5 rounded-full bg-primary animate-pulse" />
                  {t('home.updatingSnapshot', 'Updating…')}
                </span>
              )}
            </div>
            <p className="text-xs text-text-muted">{formattedDate}</p>
          </div>
          <span className="text-xs font-medium text-text-muted hidden sm:inline pt-1 shrink-0 tabular-nums">
            {formatShortPeriodRange(monthStart, monthEnd, locale)}
          </span>
        </div>

        {/* Banners stay above the hero */}
        <ReminderBanners />
        <FxUnavailableNotice missingCurrencies={missingFxCurrencies} baseCurrency={baseCurrency} />

        <CurrencyMigrationGate>
          {/*
            Phone (< lg): flex-col with exact order:
              1 Hero -> 2 Goals -> 3 Recent -> 4 Cashflow -> 5 Forecast -> 6 Bills -> 7 Categories -> 8 Accounts
            Desktop (lg+): 2 columns (no row-height gaps via `contents lg:flex`):
              Left (lg:col-span-8): Hero, Recent, Cashflow, Forecast, Categories
              Right (lg:col-span-4): Goals, Bills, Accounts
          */}
          <div className="flex flex-col gap-4 lg:grid lg:grid-cols-12 lg:items-start">
            {/* LEFT COLUMN (Desktop) */}
            <div className="contents lg:flex lg:flex-col lg:gap-4 lg:col-span-8">
              {/* 1. Net Worth Hero (pine card with Income & Spent inside, Sparkline/30d/Assets/Liabilities below divider) */}
              <div className="order-1">
                <Card
                  variant="hero"
                  data-testid="home-net-worth-card"
                  className="p-5 sm:p-6 flex flex-col justify-between"
                >
                  <div className="min-w-0">
                    <div className="flex items-center justify-between gap-2 min-h-[28px]">
                      <span className="text-xs font-semibold text-text-muted">
                        {t('home.totalNetWorth', 'Total Net Worth')}
                      </span>
                      {sparklineData.length > 1 && !hideBalances && (
                        <div className="w-20 shrink-0">
                          <Sparkline
                            data={sparklineData}
                            height={26}
                            color="hsl(var(--color-sparkline-on-panel))"
                            className="w-full"
                            ariaLabel={
                              nwDeltaMinor !== 0
                                ? t('home.netWorthTrendDeltaAria', {
                                    delta: `${nwDeltaMinor >= 0 ? '+' : '-'}${formatMoney(Math.abs(nwDeltaMinor), baseCurrency, locale)}`,
                                    defaultValue: '30-day net worth trend, change {{delta}}',
                                  })
                                : t('home.netWorthTrendAria', '30-day net worth trend')
                            }
                          />
                        </div>
                      )}
                    </div>

                    <div data-testid="home-net-worth-value" className="mt-1 min-w-0">
                      {hideBalances ? (
                        <span
                          className="text-money-hero text-text font-mono tracking-widest select-none block"
                          aria-label="Hidden Balance"
                        >
                          ••••••
                        </span>
                      ) : (
                        <AnimatedNumber
                          value={displayNw.netWorth}
                          formatFn={(val) => formatMoney(val, displayCurrency, locale)}
                          className={cn(
                            'text-money-hero money block max-w-full break-words',
                            displayNw.netWorth < 0 ? 'text-expense' : 'text-text',
                          )}
                        />
                      )}
                    </div>

                    {/* This month's Income & Spent inside the pine hero (matches mockup) */}
                    <div className="mt-3.5 flex items-start gap-6 sm:gap-10 min-w-0">
                      <div className="min-w-0">
                        <span className="text-xs text-text-muted block">
                          {t('home.income', 'Income')}
                        </span>
                        <span
                          data-testid="home-hero-income"
                          className="text-[15px] sm:text-base font-bold text-text tabular-nums block min-h-[22px]"
                        >
                          {hideBalances
                            ? '••••'
                            : formatMoney(displaySummary.incomeMinor, displayCurrency, locale)}
                        </span>
                      </div>
                      <div className="min-w-0">
                        <span className="text-xs text-text-muted block">
                          {t('home.spent', 'Spent')}
                        </span>
                        <span
                          data-testid="home-hero-spent"
                          className="text-[15px] sm:text-base font-bold text-text tabular-nums block min-h-[22px]"
                        >
                          {hideBalances
                            ? '••••'
                            : formatMoney(displaySummary.expenseMinor, displayCurrency, locale)}
                        </span>
                      </div>
                    </div>
                  </div>

                  {/* Divider: 30d change, Assets & Liabilities */}
                  <div className="mt-4 pt-3 border-t border-border/60 space-y-2">
                    <div
                      data-testid="home-net-worth-delta"
                      className="text-xs sm:text-[13px] text-text-muted truncate leading-snug"
                    >
                      {hideBalances ? (
                        <span>{t('home.thirtyDayChange', '30d change')}: ••••</span>
                      ) : (
                        <span>
                          {t('home.thirtyDayChange', '30d change')}:{' '}
                          <span
                            className={cn(
                              'font-semibold tabular-nums',
                              nwDeltaMinor < 0 ? 'text-expense-on-panel' : 'text-text',
                            )}
                          >
                            {nwDeltaMinor > 0 ? '+' : nwDeltaMinor < 0 ? '-' : ''}
                            {formatMoney(Math.abs(nwDeltaMinor), baseCurrency, locale)}
                          </span>
                        </span>
                      )}
                    </div>

                    <div className="grid grid-cols-2 gap-3 text-xs">
                      <div className="min-w-0">
                        <span className="text-text-muted text-xs block truncate">
                          {t('accounts.totalAssets', 'Assets')}
                        </span>
                        <Amount
                          minor={displayNw.assets}
                          currency={displayCurrency}
                          tone="neutral"
                          className="text-sm font-semibold block mt-0.5 tabular-nums break-words text-text"
                        />
                      </div>
                      <div className="min-w-0 text-right">
                        <span className="text-text-muted text-xs block truncate">
                          {t('accounts.totalLiabilities', 'Liabilities')}
                        </span>
                        <Amount
                          minor={displayNw.liabilities}
                          currency={displayCurrency}
                          tone="neutral"
                          showSign={false}
                          className="text-sm font-semibold block mt-0.5 tabular-nums break-words text-text"
                        />
                      </div>
                    </div>
                  </div>
                </Card>
              </div>

              {/* 3. Recent Transactions grouped into DayBoxes (no Edit/Delete/⋮ on Home) */}
              <div className="order-3 space-y-2.5">
                <div className="flex items-center justify-between gap-2 px-0.5">
                  <h2 className="text-sm font-bold text-text">
                    {t('home.recentTransactions', 'Recent Transactions')}
                  </h2>
                  <Link
                    to="/transactions"
                    aria-label={t('home.viewAllTransactions', 'View all transactions')}
                    className="text-xs font-semibold text-primary hover:underline inline-flex items-center gap-0.5 min-h-[44px] px-1 -my-2"
                  >
                    <span>{t('home.viewAllInDaily', 'View all in Daily')}</span>
                    <ChevronRight size={14} aria-hidden="true" />
                  </Link>
                </div>

                {isShowingCachedSnapshot ? (
                  <SkeletonCard className="h-48 rounded-[16px]" />
                ) : recentGroups.length === 0 ? (
                  <Card className="p-8 text-center text-text-muted text-xs">
                    {t('transactions.noTransactions', 'No transactions recorded yet.')}
                  </Card>
                ) : (
                  <div className="space-y-3" data-testid="home-recent-groups">
                    {recentGroups.map((group) => (
                      <DayBox key={group.date}>
                        <DayBoxHeader
                          label={formatDayHeading(group.date, locale)}
                          income={
                            group.incomeMinor > 0 ? (
                              <Amount
                                minor={group.incomeMinor}
                                currency={baseCurrency}
                                tone="income"
                                size="xs"
                                showSign={true}
                                className="text-xs font-semibold tabular-nums text-income-on-day"
                              />
                            ) : undefined
                          }
                          expense={
                            group.expenseMinor > 0 ? (
                              <Amount
                                minor={group.expenseMinor}
                                currency={baseCurrency}
                                tone="expense"
                                size="xs"
                                showSign={true}
                                className="text-xs font-semibold tabular-nums"
                              />
                            ) : undefined
                          }
                        />
                        <div className="divide-y divide-border/50">
                          {group.items.map((tx) => (
                            <TransactionRow
                              key={tx.id}
                              transaction={tx}
                              category={tx.categoryId ? categoryMap.get(tx.categoryId) : undefined}
                              account={accountMap.get(tx.accountId)}
                              toAccount={tx.toAccountId ? accountMap.get(tx.toAccountId) : undefined}
                              hasReceipt={receiptTxIds.has(tx.id)}
                              showDate={false}
                              showActions={false}
                              solidCategoryIcon={true}
                              desktopColumns={true}
                            />
                          ))}
                        </div>
                      </DayBox>
                    ))}
                  </div>
                )}
              </div>

              {/* 4. Cashflow card (net savings, % saved, daily budget, See recap — NO repeated Income/Expense) */}
              <div className="order-4">
                <Card className="p-4 flex flex-col justify-between gap-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-text-muted">
                      {t('reports.netSavings', 'Monthly Cashflow')}
                    </span>
                    <span className="text-xs font-medium text-text-muted tabular-nums">
                      {displaySummary.savingsRatePercent}% {t('reports.saved', 'saved')}
                    </span>
                  </div>

                  <div className="flex items-baseline justify-between gap-2 min-w-0">
                    <span data-testid="home-net-savings-value" className="min-w-0 truncate">
                      <Amount
                        minor={displaySummary.netSavingsMinor}
                        currency={displayCurrency}
                        tone={displaySummary.netSavingsMinor < 0 ? 'expense' : 'neutral'}
                        showSign={true}
                        className={cn(
                          'text-[15px] font-semibold tabular-nums',
                          displaySummary.netSavingsMinor < 0 ? 'text-expense' : 'text-text',
                        )}
                      />
                    </span>
                    <Link
                      to="/reports/recap"
                      data-testid="home-monthly-recap-link"
                      className="text-xs font-semibold text-primary hover:underline inline-flex items-center gap-1 min-h-[44px] px-1 -my-2 shrink-0"
                    >
                      <Sparkles size={13} aria-hidden="true" />
                      <span>{t('home.monthlyRecapCta', 'See recap')}</span>
                      <ChevronRight size={13} aria-hidden="true" />
                    </Link>
                  </div>

                  {safeToSpend ? (
                    <div className="pt-2 border-t border-border/60 space-y-1.5">
                      <div className="flex items-center justify-between gap-2 flex-wrap text-xs">
                        <span className="text-text-muted flex items-center gap-1 font-medium">
                          <ShieldCheck size={14} className="text-text-muted shrink-0" aria-hidden="true" />
                          <span>{t('home.dailyBudgetLeft', 'Daily budget left')}:</span>
                          <Amount
                            minor={safeToSpend.dailyMinor}
                            currency={baseCurrency}
                            showSign={false}
                            className="text-xs font-bold text-text inline"
                          />
                          <span>/d</span>
                        </span>
                        <span className="font-mono text-text-muted">{safeToSpend.daysLeft}d left</span>
                      </div>
                      <ProgressBar
                        value={Math.min(100, safeToSpend.percentRemaining)}
                        max={100}
                        tone="primary"
                        size="xs"
                      />
                    </div>
                  ) : (
                    <div className="pt-2 border-t border-border/60 flex items-center justify-between text-xs gap-2">
                      <span className="text-text-muted">
                        {t('home.noBudgetsSet', 'No monthly budget set')}
                      </span>
                      <Link
                        to="/budgets"
                        className="text-primary font-semibold hover:underline inline-flex items-center min-h-[44px] px-1 -my-2 shrink-0"
                      >
                        {t('budgets.setBudget', 'Set Budget')}
                      </Link>
                    </div>
                  )}
                </Card>
              </div>

              {/* 5. 30-Day Cashflow Forecast */}
              {cashflowForecast && (
                <div className="order-5">
                  <Card className="p-4 space-y-3">
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                      <div className="min-w-0 flex-1 space-y-1.5">
                        <div className="flex items-center gap-1.5 min-w-0 whitespace-nowrap">
                          <div className="w-6 h-6 rounded-lg bg-surface-overlay text-text-muted flex items-center justify-center shrink-0">
                            <ShieldCheck size={14} aria-hidden="true" />
                          </div>
                          <span className="text-xs font-semibold text-text-muted whitespace-nowrap">
                            {t('home.availableAfterBills', 'Available after upcoming bills')}
                          </span>
                          <span className="px-1.5 py-0.5 rounded-md bg-surface-overlay text-text-muted text-xs font-bold shrink-0">
                            30D
                          </span>
                        </div>
                        <div className="flex items-baseline gap-2.5 flex-wrap">
                          {hideBalances ? (
                            <span className="text-lg font-bold text-text">••••••</span>
                          ) : (
                            <Amount
                              minor={cashflowForecast.safeToSpendMinor}
                              currency={baseCurrency}
                              tone={cashflowForecast.safeToSpendMinor >= 0 ? 'neutral' : 'expense'}
                              showSign={cashflowForecast.safeToSpendMinor < 0}
                              size="md"
                              className={cn(
                                'font-bold',
                                cashflowForecast.safeToSpendMinor >= 0 ? 'text-text' : 'text-expense',
                              )}
                            />
                          )}
                          <span className="text-xs text-text-muted">
                            {t('forecast.liquidLabel', 'Liquid')}:{' '}
                            <strong className="text-text">
                              {hideBalances
                                ? '••••'
                                : formatMoney(
                                    cashflowForecast.liquidAssetsMinor,
                                    baseCurrency,
                                    locale,
                                  )}
                            </strong>{' '}
                            − {t('forecast.dueLabel', 'Obligations')}:{' '}
                            <strong className="text-expense">
                              {hideBalances
                                ? '••••'
                                : formatMoney(
                                    cashflowForecast.upcomingObligationsMinor,
                                    baseCurrency,
                                    locale,
                                  )}
                            </strong>
                          </span>
                        </div>
                      </div>

                      <div className="flex items-center gap-2 shrink-0">
                        {cashflowForecast.obligations.length > 0 && (
                          <button
                            type="button"
                            onClick={() => setForecastExpanded((v) => !v)}
                            aria-expanded={forecastExpanded}
                            aria-label={
                              forecastExpanded
                                ? t('home.hideObligations', 'Hide upcoming obligations')
                                : t('home.showObligations', 'Show upcoming obligations')
                            }
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 min-h-[44px] rounded-lg border border-border bg-surface text-xs font-semibold text-text hover:bg-surface-overlay transition-colors"
                          >
                            <span>
                              {forecastExpanded
                                ? t('common.hide', 'Hide')
                                : `${cashflowForecast.obligations.length} ${t('forecast.dueCount', 'due')}`}
                            </span>
                            <ChevronDown
                              size={14}
                              aria-hidden="true"
                              className={
                                forecastExpanded
                                  ? 'rotate-180 transition-transform'
                                  : 'transition-transform'
                              }
                            />
                          </button>
                        )}
                        <Link
                          to="/reports/forecast"
                          className="text-xs font-semibold text-primary hover:underline inline-flex items-center gap-0.5 min-h-[44px] px-2 -my-1"
                        >
                          <span>{t('forecast.viewChart', 'Forecast')}</span>
                          <ChevronRight size={13} aria-hidden="true" />
                        </Link>
                      </div>
                    </div>

                    {forecastExpanded && cashflowForecast.obligations.length > 0 && (
                      <div className="pt-2 border-t border-border/60 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-0 sm:gap-2 divide-y divide-border/50 sm:divide-y-0">
                        {cashflowForecast.obligations.slice(0, 6).map((ob) => (
                          <div
                            key={ob.id}
                            className="flex items-center justify-between gap-2 py-2 sm:px-3 sm:py-2 sm:rounded-xl sm:bg-surface-overlay/50 sm:border sm:border-border/50 text-xs"
                          >
                            <div className="min-w-0">
                              <p className="font-semibold text-text truncate">{ob.title}</p>
                              <span
                                className={`text-xs block ${
                                  ob.isOverdue ? 'text-danger font-semibold' : 'text-text-muted'
                                }`}
                              >
                                {formatDayLabel(ob.dueDate, locale)}
                                {ob.isOverdue ? ` · ${t('bills.overdue', 'Overdue')}` : ''}
                              </span>
                            </div>
                            <Amount
                              minor={ob.baseAmountMinor}
                              currency={baseCurrency}
                              tone="danger"
                              showSign={false}
                              className="text-xs font-bold shrink-0"
                            />
                          </div>
                        ))}
                      </div>
                    )}
                  </Card>
                </div>
              )}

              {/* 7. Top Spending Categories */}
              {topCategories.length > 0 && (
                <div className="order-7">
                  <Card className="p-4 space-y-3">
                    <div className="flex items-center justify-between pb-2 border-b border-border/60">
                      <CardTitle>{t('home.topCategories', 'Top Spending Categories')}</CardTitle>
                      <Link
                        to="/reports/categories"
                        className="text-xs font-semibold text-primary hover:underline inline-flex items-center gap-0.5 min-h-[44px] px-1 -my-2"
                      >
                        <span>{t('common.insights', 'Explore')}</span>
                        <ChevronRight size={13} aria-hidden="true" />
                      </Link>
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                      {topCategories.map((cat) => (
                        <div key={cat.categoryId} className="space-y-1.5">
                          <div className="flex items-center justify-between gap-2 text-xs">
                            <span className="font-semibold text-text truncate">{cat.name}</span>
                            <div className="flex items-center gap-1.5 shrink-0">
                              <Amount
                                minor={cat.amountMinor}
                                currency={baseCurrency}
                                tone="expense"
                                showSign={true}
                                className="text-xs font-bold"
                              />
                              <span className="text-xs text-text-muted">({cat.percentage}%)</span>
                            </div>
                          </div>
                          <ProgressBar value={cat.percentage} max={100} tone="primary" size="sm" />
                        </div>
                      ))}
                    </div>
                  </Card>
                </div>
              )}
            </div>

            {/* RIGHT COLUMN (Desktop) */}
            <div className="contents lg:flex lg:flex-col lg:gap-4 lg:col-span-4">
              {/* 2. Savings Goals (amber highlight bar matching mockup) */}
              <div className="order-2">
                <Card className="p-4 space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <CardTitle className="flex items-center gap-1.5">
                      <Target size={15} className="text-text-muted" aria-hidden="true" />
                      <span>{t('home.savingsGoals', 'Savings Goals')}</span>
                    </CardTitle>
                    <Link
                      to="/goals"
                      aria-label={t('home.viewAllGoals', 'View all savings goals')}
                      className="text-xs font-semibold text-primary hover:underline inline-flex items-center gap-0.5 min-h-[44px] px-1 -my-2"
                    >
                      <span>{t('common.viewAll', 'View All')}</span>
                      <ChevronRight size={13} aria-hidden="true" />
                    </Link>
                  </div>

                  {!goals || goals.length === 0 ? (
                    <div className="text-center py-3 text-xs text-text-muted">
                      <p>{t('home.noGoals', 'No active savings goals')}</p>
                      <Link
                        to="/goals"
                        className="text-primary hover:underline font-semibold inline-flex items-center min-h-[44px] px-2"
                      >
                        {t('home.setGoal', 'Set a goal')}
                      </Link>
                    </div>
                  ) : (
                    <div className="space-y-3.5">
                      {goals.slice(0, 3).map((goal) => {
                        const linkedAccount = goal.linkedAccountId
                          ? accountMap.get(goal.linkedAccountId)
                          : undefined
                        const linkedBal =
                          linkedAccount && transactions
                            ? accountBalance(linkedAccount, transactions)
                            : undefined
                        const progress = calculateGoalProgress(
                          goal,
                          goalContributions ?? [],
                          linkedBal,
                          todayStr,
                        )

                        return (
                          <div key={goal.id} className="space-y-1.5">
                            <div className="flex items-center justify-between gap-2 text-sm">
                              <span className="font-semibold text-text truncate">{goal.name}</span>
                              <span className="font-bold text-text tabular-nums shrink-0">
                                {Math.round(progress.percentComplete)}%
                              </span>
                            </div>
                            <ProgressBar
                              value={progress.percentComplete}
                              max={100}
                              tone="highlight"
                              size="sm"
                            />
                            <div className="text-xs text-text-muted flex items-center gap-1 tabular-nums">
                              <Amount
                                minor={progress.progressMinor}
                                currency={goal.currency}
                                size="xs"
                                showSign={false}
                                className="font-medium inline text-xs text-text-muted"
                              />
                              <span>/</span>
                              <Amount
                                minor={progress.targetMinor}
                                currency={goal.currency}
                                size="xs"
                                showSign={false}
                                className="font-medium inline text-xs text-text-muted"
                              />
                            </div>
                          </div>
                        )
                      })}
                    </div>
                  )}
                </Card>
              </div>

              {/* 6. Upcoming Bills */}
              <div className="order-6">
                <Card className="p-4">
                  <div className="flex items-center justify-between gap-2 mb-2">
                    <span className="text-xs font-semibold text-text-muted flex items-center gap-1.5">
                      <Receipt size={14} className="text-text-muted" aria-hidden="true" />
                      <span>{t('home.upcomingBills', 'Upcoming Bills')}</span>
                    </span>
                    <Link
                      to="/bills"
                      className="text-xs font-semibold text-primary hover:underline inline-flex items-center gap-0.5 min-h-[44px] px-1 -my-2"
                    >
                      <span>{t('common.manage', 'Manage')}</span>
                      <ChevronRight size={13} aria-hidden="true" />
                    </Link>
                  </div>

                  {upcomingBills.length === 0 ? (
                    <div className="py-1.5">
                      <p className="text-sm font-semibold text-text">{t('home.zeroDue', '0 due')}</p>
                      <p className="text-xs text-text-muted mt-0.5">
                        {t('home.noUpcomingBills', 'Nothing due in the next 30 days')}
                      </p>
                    </div>
                  ) : (
                    <div className="space-y-2.5">
                      {upcomingBills.slice(0, 3).map((bill) => (
                        <div
                          key={`${bill.rule.id}-${bill.occurrenceDate}`}
                          className="flex items-center justify-between gap-2 text-xs"
                        >
                          <div className="min-w-0">
                            <p className="font-semibold text-[13px] text-text truncate">
                              {bill.rule.title}
                            </p>
                            <span
                              className={`text-xs block ${
                                bill.isOverdue ? 'text-danger font-semibold' : 'text-text-muted'
                              }`}
                            >
                              {formatDayLabel(bill.occurrenceDate, locale)}
                              {bill.isOverdue ? ` · ${t('bills.overdue', 'Overdue')}` : ''}
                            </span>
                          </div>
                          <Amount
                            minor={bill.amountMinor}
                            currency={baseCurrency}
                            tone={bill.isOverdue ? 'danger' : 'neutral'}
                            showSign={false}
                            className="text-[13px] font-bold shrink-0"
                          />
                        </div>
                      ))}
                    </div>
                  )}
                </Card>
              </div>

              {/* 8. Accounts Summary */}
              <div className="order-8">
                <Card className="p-4">
                  <div className="flex items-center justify-between mb-2 pb-2 border-b border-border/60">
                    <CardTitle className="flex items-center gap-1.5">
                      <Wallet size={15} className="text-text-muted" aria-hidden="true" />
                      <span>{t('home.accounts', 'Accounts')}</span>
                    </CardTitle>
                    <Link
                      to="/accounts"
                      aria-label={t('home.viewAllAccounts', 'View all accounts')}
                      className="text-xs font-semibold text-primary hover:underline inline-flex items-center gap-0.5 min-h-[44px] px-1 -my-2"
                    >
                      <span>{t('common.viewAll', 'View All')}</span>
                      <ChevronRight size={13} aria-hidden="true" />
                    </Link>
                  </div>

                  {displayAccounts.length === 0 ? (
                    <p className="text-center py-4 text-xs text-text-muted">
                      {t('home.noAccounts', 'No accounts yet')}
                    </p>
                  ) : (
                    <div className="divide-y divide-border/40">
                      {displayAccounts.map((acc) => {
                        const currentBalanceMinor = acc.balanceMinor
                        const kindLabel = t(`home.accountKinds.${acc.kind}`, acc.kind.replace('_', ' '))

                        return (
                          <button
                            type="button"
                            key={acc.id}
                            onClick={() => navigate(`/accounts/${acc.id}`)}
                            aria-label={
                              hideBalances
                                ? t('home.accountRowHiddenAria', {
                                    name: acc.name,
                                    kind: kindLabel,
                                    defaultValue: '{{name}}, {{kind}}, balance hidden',
                                  })
                                : t('home.accountRowAria', {
                                    name: acc.name,
                                    kind: kindLabel,
                                    balance: formatMoney(currentBalanceMinor, acc.currency, locale),
                                    defaultValue: '{{name}}, {{kind}}, balance {{balance}}',
                                  })
                            }
                            className="w-full min-h-[44px] text-left flex items-center justify-between py-2.5 px-1.5 rounded-lg hover:bg-surface-overlay/60 active:scale-[0.98] transition-all focus:outline-none focus:ring-2 focus:ring-primary/40"
                          >
                            <div className="flex items-center gap-2.5 min-w-0">
                              <div
                                aria-hidden="true"
                                className="w-9 h-9 rounded-xl bg-surface-overlay border border-border flex items-center justify-center text-text text-xs font-bold shrink-0"
                              >
                                {acc.name.substring(0, 2).toUpperCase()}
                              </div>
                              <div className="min-w-0">
                                <p className="text-[14px] sm:text-[15px] font-semibold text-text truncate">
                                  {acc.name}
                                </p>
                                <span className="text-xs text-text-muted block">
                                  {kindLabel}
                                </span>
                              </div>
                            </div>

                            <Amount
                              minor={currentBalanceMinor}
                              currency={acc.currency}
                              tone={
                                currentBalanceMinor < 0
                                  ? 'expense'
                                  : currentBalanceMinor > 0 &&
                                      LIABILITY_KINDS.includes(
                                        acc.kind as (typeof LIABILITY_KINDS)[number],
                                      )
                                    ? 'income'
                                    : 'neutral'
                              }
                              showSign={currentBalanceMinor < 0}
                              className="text-[14px] sm:text-[15px] font-bold shrink-0 tabular-nums whitespace-nowrap"
                            />
                          </button>
                        )
                      })}
                    </div>
                  )}
                </Card>
              </div>
            </div>
          </div>
        </CurrencyMigrationGate>
      </Page>
    </PullToRefresh>
  )
}
