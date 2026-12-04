import React, { useMemo } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { useLiveQuery } from 'dexie-react-hooks'
import { useTranslation } from 'react-i18next'
import { db } from '../../../db/db'
import { useSettingsStore } from '../../settings/stores/settingsStore'
import { useAuthStore } from '../../auth/stores/authStore'
import { periodFor, addOneMonth, subtractOneDay, todayLocal } from '../../../domain/dates'
import { accountBalance, netWorth } from '../../../domain/balance'
import { calculatePeriodSummary } from '../../../domain/reports'
import { calculateGoalProgress } from '../../../domain/goals'
import { calculateSpentForCategories } from '../../../domain/budgets'
import { groupActiveSplitsByTransaction } from '../../../domain/splits'
import { occurrences } from '../../../domain/recurrence'
import { formatDayLabel } from '../../../lib/formatDayLabel'
import { formatMoney } from '../../../lib/money'
import { useFxRatesMap } from '../../fx/hooks/useFxRatesMap'
import {
  Page,
  Card,
  CardTitle,
  Button,
  Badge,
  Amount,
  AnimatedNumber,
  Sparkline,
  ProgressRing,
  SkeletonCard,
  PullToRefresh,
} from '../../../ui'
import { TransactionRow } from '../../transactions'
import {
  ArrowRight,
  Target,
  Receipt,
  Wallet,
  ShieldCheck,
  ChevronRight,
} from 'lucide-react'
import type { RecurringRule, Account, Category } from '@sanchay/shared'

export default function HomeScreen() {
  const { t } = useTranslation()
  const navigate = useNavigate()
  const { hideBalances, baseCurrency, locale } = useSettingsStore()
  const profile = useAuthStore((s) => s.profile)
  const monthStartDay = profile?.monthStartDay ?? 1

  const todayStr = useMemo(() => todayLocal(), [])
  const next30DaysStr = useMemo(() => addOneMonth(todayStr), [todayStr])
  const { start: monthStart, end: monthEnd } = useMemo(
    () => periodFor(todayStr, monthStartDay),
    [todayStr, monthStartDay],
  )

  // Reactive Dexie queries
  const accounts = useLiveQuery(() => db.accounts.filter((a) => !a.deletedAt).sortBy('sortOrder'), [])
  const transactions = useLiveQuery(() => db.transactions.filter((tx) => !tx.deletedAt).toArray(), [])
  const transactionSplits = useLiveQuery(() => db.transactionSplits.filter((s) => !s.deletedAt).toArray(), [])
  const budgets = useLiveQuery(() => db.budgets.filter((b) => !b.deletedAt).toArray(), [])
  const categories = useLiveQuery(() => db.categories.filter((c) => !c.deletedAt).toArray(), [])
  const goals = useLiveQuery(() => db.goals.filter((g) => !g.deletedAt).toArray(), [])
  const goalContributions = useLiveQuery(
    () => db.goalContributions.filter((c) => !c.deletedAt).toArray(),
    [],
  )
  const recurringRules = useLiveQuery(
    () => db.recurringRules.filter((r) => !r.deletedAt).toArray(),
    [],
  )
  const recurringOverrides = useLiveQuery(
    () => db.recurringOverrides.filter((o) => !o.deletedAt).toArray(),
    [],
  )

  const isLoading = accounts === undefined || transactions === undefined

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
  const { convertToSync, hasRates } = useFxRatesMap()

  const getBaseAmount = (minor: number, currency: string) => {
    return convertToSync(minor, currency, baseCurrency)
  }

  // Net worth calculation
  const nw = useMemo(() => {
    if (!accounts || !transactions) return { assets: 0, liabilities: 0, netWorth: 0 }
    return netWorth(accounts, transactions, getBaseAmount)
  }, [accounts, transactions, convertToSync, baseCurrency])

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
    return last30Days.map((date) => netWorth(accounts, transactions, getBaseAmount, date).netWorth)
  }, [accounts, transactions, last30Days, convertToSync, baseCurrency])

  // Net worth delta (this month's net savings or 30-day delta)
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

    // Total expenses in budgeted categories during this period (with split attribution)
    const splitsByTx = groupActiveSplitsByTransaction(transactionSplits)
    const spentMinor = calculateSpentForCategories(
      transactions,
      monthStart,
      monthEnd,
      budgetCategoryIds,
      splitsByTx,
    )

    const remainingBudgetMinor = Math.max(0, totalBudgetMinor - spentMinor)

    // Calculate days left in current period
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

  // Recent transactions (last 8)
  const recentTransactions = useMemo(() => {
    if (!transactions) return []
    return [...transactions]
      .sort((a, b) => {
        const dateCmp = b.occurredOn.localeCompare(a.occurredOn)
        if (dateCmp !== 0) return dateCmp
        return (b.occurredTime ?? '').localeCompare(a.occurredTime ?? '') || b.createdAt.localeCompare(a.createdAt)
      })
      .slice(0, 8)
  }, [transactions])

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

  if (isLoading) {
    return (
      <Page width="wide" className="space-y-6">
        <div className="flex items-center justify-between">
          <div className="space-y-2">
            <div className="h-7 w-48 bg-surface-elevated animate-pulse rounded-lg" />
            <div className="h-4 w-32 bg-surface-elevated animate-pulse rounded-md" />
          </div>
          <div className="h-10 w-10 bg-surface-elevated animate-pulse rounded-xl" />
        </div>
        <SkeletonCard className="h-48" />
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          <SkeletonCard className="h-28" />
          <SkeletonCard className="h-28" />
          <SkeletonCard className="h-28" />
        </div>
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <div className="lg:col-span-8 space-y-4">
            <SkeletonCard className="h-72" />
          </div>
          <div className="lg:col-span-4 space-y-4">
            <SkeletonCard className="h-44" />
            <SkeletonCard className="h-44" />
          </div>
        </div>
      </Page>
    )
  }

  const handleRefresh = async () => {
    const { syncEngine } = await import('../../sync/services/syncEngine')
    await syncEngine.triggerSync(true)
  }

  return (
    <PullToRefresh onRefresh={handleRefresh}>
      <Page width="wide" className="space-y-4">
        {/* Compact Header */}
        <div className="flex items-baseline justify-between gap-3">
          <div className="flex items-baseline gap-2.5 flex-wrap">
            <h1 className="text-lg sm:text-xl font-bold tracking-tight text-text">
              {greeting}
            </h1>
            <span className="text-xs text-text-muted">{formattedDate}</span>
          </div>
          <span className="text-[11px] font-mono text-text-muted hidden sm:inline">
            {monthStart} – {monthEnd}
          </span>
        </div>

        {/* Band 1: 4-Column Adaptive KPI Ticker */}
        <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-3.5">
          {/* 1. Net Worth */}
          <Card variant="hero" className="p-4 flex flex-col justify-between">
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0">
                <span className="text-[11px] font-semibold uppercase tracking-wider text-text-muted block">
                  {t('home.totalNetWorth', 'Total Net Worth')}
                </span>
                <div className="mt-1 flex items-baseline gap-2 flex-wrap">
                  {hideBalances ? (
                    <span className="text-2xl font-extrabold text-text tracking-tight">••••••</span>
                  ) : (
                    <AnimatedNumber
                      value={nw.netWorth}
                      formatFn={(val) => formatMoney(val, baseCurrency, locale)}
                      className="text-xl sm:text-2xl font-extrabold text-text tracking-tight money"
                    />
                  )}
                  {nwDeltaMinor !== 0 && !hideBalances && (
                    <Badge
                      variant={nwDeltaMinor >= 0 ? 'success' : 'danger'}
                      size="sm"
                      className="text-[10px] font-semibold"
                    >
                      {nwDeltaMinor >= 0 ? '+' : '−'}
                      <Amount
                        minor={Math.abs(nwDeltaMinor)}
                        currency={baseCurrency}
                        showSign={false}
                        className="inline font-semibold"
                      />
                    </Badge>
                  )}
                </div>
              </div>

              {sparklineData.length > 1 && !hideBalances && (
                <div className="w-20 shrink-0 pt-1">
                  <Sparkline data={sparklineData} height={32} className="w-full" />
                </div>
              )}
            </div>

            <div className="grid grid-cols-2 gap-3 mt-3 pt-2.5 border-t border-border/60 text-xs">
              <div>
                <span className="text-text-muted text-[11px] block">
                  {t('accounts.totalAssets', 'Assets')}
                </span>
                <Amount
                  minor={nw.assets}
                  currency={baseCurrency}
                  tone="income"
                  className="text-xs font-bold block mt-0.5"
                />
              </div>
              <div className="text-right">
                <span className="text-text-muted text-[11px] block">
                  {t('accounts.totalLiabilities', 'Liabilities')}
                </span>
                <Amount
                  minor={nw.liabilities}
                  currency={baseCurrency}
                  tone="danger"
                  showSign={false}
                  className="text-xs font-bold block mt-0.5"
                />
              </div>
            </div>
          </Card>

          {/* 2. Monthly Cash Flow */}
          <Card className="p-4 flex flex-col justify-between">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[11px] font-semibold uppercase tracking-wider text-text-muted">
                {t('reports.netSavings', 'Monthly Cashflow')}
              </span>
              <Badge variant={summary.netSavingsMinor >= 0 ? 'success' : 'danger'} size="sm">
                {summary.savingsRatePercent}% {t('reports.saved', 'saved')}
              </Badge>
            </div>

            <div className="mt-1">
              <Amount
                minor={summary.netSavingsMinor}
                currency={baseCurrency}
                tone={summary.netSavingsMinor >= 0 ? 'income' : 'danger'}
                showSign={true}
                className="text-xl sm:text-2xl font-extrabold block tracking-tight"
              />
            </div>

            <div className="grid grid-cols-2 gap-3 mt-3 pt-2.5 border-t border-border/60 text-xs">
              <div>
                <span className="text-text-muted text-[11px] block">{t('reports.income', 'Income')}</span>
                <Amount
                  minor={summary.incomeMinor}
                  currency={baseCurrency}
                  tone="income"
                  showSign={false}
                  className="text-xs font-bold block mt-0.5"
                />
              </div>
              <div className="text-right">
                <span className="text-text-muted text-[11px] block">{t('reports.expenses', 'Expenses')}</span>
                <Amount
                  minor={summary.expenseMinor}
                  currency={baseCurrency}
                  tone="neutral"
                  showSign={false}
                  className="text-xs font-bold block mt-0.5"
                />
              </div>
            </div>
          </Card>

          {/* 3. Safe to Spend */}
          <Card className="p-4 flex flex-col justify-between">
            {safeToSpend ? (
              <>
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[11px] font-semibold uppercase tracking-wider text-text-muted flex items-center gap-1.5">
                    <ShieldCheck size={14} className="text-primary" />
                    <span>{t('home.safeToSpend', 'Safe to Spend')}</span>
                  </span>
                  <span className="text-[11px] font-mono text-text-muted">
                    {safeToSpend.daysLeft}d left
                  </span>
                </div>

                <div className="mt-1">
                  <Amount
                    minor={safeToSpend.dailyMinor}
                    currency={baseCurrency}
                    showSign={false}
                    className="text-xl sm:text-2xl font-extrabold text-text block tracking-tight"
                  />
                  <span className="text-[11px] text-text-muted block mt-0.5">
                    {t('home.safeToSpendPerDay', 'per day')} ·{' '}
                    <Amount
                      minor={safeToSpend.remainingBudgetMinor}
                      currency={baseCurrency}
                      showSign={false}
                      className="inline font-medium text-[11px]"
                    />{' '}
                    left
                  </span>
                </div>

                <div className="w-full h-1.5 bg-surface-overlay rounded-full overflow-hidden mt-3">
                  <div
                    className="h-full bg-primary rounded-full transition-all duration-300"
                    style={{ width: `${Math.min(100, safeToSpend.percentRemaining)}%` }}
                  />
                </div>
              </>
            ) : (
              <div className="flex flex-col justify-between h-full">
                <div>
                  <span className="text-[11px] font-semibold uppercase tracking-wider text-text-muted flex items-center gap-1.5">
                    <ShieldCheck size={14} className="text-primary" />
                    <span>{t('home.safeToSpend', 'Safe to Spend')}</span>
                  </span>
                  <p className="text-xs text-text-muted mt-2">
                    {t('home.noBudgetsSet', 'Set a monthly budget to track daily allowance.')}
                  </p>
                </div>
                <Button
                  variant="outline"
                  size="sm"
                  className="mt-3 w-full text-xs"
                  onClick={() => navigate('/budgets')}
                >
                  {t('budgets.title', 'Set Budget')}
                </Button>
              </div>
            )}
          </Card>

          {/* 4. Upcoming Bills Summary */}
          <Card className="p-4 flex flex-col justify-between">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[11px] font-semibold uppercase tracking-wider text-text-muted flex items-center gap-1.5">
                <Receipt size={14} className="text-primary" />
                <span>{t('home.upcomingBills', 'Upcoming Bills')}</span>
              </span>
              <Link
                to="/bills"
                className="text-[11px] font-semibold text-primary hover:underline flex items-center gap-0.5"
              >
                <span>{t('common.manage', 'Manage')}</span>
                <ChevronRight size={12} />
              </Link>
            </div>

            {upcomingBills.length === 0 ? (
              <div className="py-3">
                <p className="text-sm font-semibold text-text">0 due</p>
                <p className="text-[11px] text-text-muted mt-0.5">
                  {t('home.noUpcomingBills', 'Nothing due in the next 30 days')}
                </p>
              </div>
            ) : (
              <>
                <div className="mt-1">
                  <div className="flex items-baseline justify-between gap-2">
                    <span className="text-sm font-bold text-text truncate">
                      {upcomingBills[0]?.rule.title}
                    </span>
                    <Amount
                      minor={upcomingBills[0]?.amountMinor ?? 0}
                      currency={baseCurrency}
                      tone={upcomingBills[0]?.isOverdue ? 'danger' : 'neutral'}
                      showSign={false}
                      className="text-sm font-bold shrink-0"
                    />
                  </div>
                  <span
                    className={`text-[11px] block mt-0.5 ${
                      upcomingBills[0]?.isOverdue ? 'text-danger font-semibold' : 'text-text-muted'
                    }`}
                  >
                    {upcomingBills[0] ? formatDayLabel(upcomingBills[0].occurrenceDate, locale) : ''}
                    {upcomingBills[0]?.isOverdue ? ' · Overdue' : ''}
                  </span>
                </div>
                <div className="mt-3 pt-2.5 border-t border-border/60 flex items-center justify-between text-[11px] text-text-muted">
                  <span>{upcomingBills.length} upcoming in 30d</span>
                  <Link to="/bills" className="text-primary font-semibold hover:underline">
                    {t('common.viewAll', 'View All')}
                  </Link>
                </div>
              </>
            )}
          </Card>
        </div>

        {/* Band 2: Adaptive Bento Workbench */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
          {/* Left Ledger Column */}
          <Card className="lg:col-span-7 xl:col-span-8 p-4">
            <div className="flex items-center justify-between mb-3 pb-2 border-b border-border/60">
              <CardTitle>{t('home.recentTransactions', 'Recent Transactions')}</CardTitle>
              <Link
                to="/transactions"
                className="text-xs font-semibold text-primary hover:underline flex items-center gap-1"
              >
                <span>{t('common.viewAll', 'View All')}</span>
                <ArrowRight size={13} />
              </Link>
            </div>

            {recentTransactions.length === 0 ? (
              <div className="text-center py-10 text-text-muted text-xs">
                {t('transactions.noTransactions', 'No transactions recorded yet.')}
              </div>
            ) : (
              <div className="divide-y divide-border/40 -mx-1">
                {recentTransactions.map((tx) => (
                  <TransactionRow
                    key={tx.id}
                    transaction={tx}
                    category={tx.categoryId ? categoryMap.get(tx.categoryId) : undefined}
                    account={accountMap.get(tx.accountId)}
                    toAccount={tx.toAccountId ? accountMap.get(tx.toAccountId) : undefined}
                    showDate={true}
                  />
                ))}
              </div>
            )}
          </Card>

          {/* Right Rail: Accounts & Goals */}
          <div className="lg:col-span-5 xl:col-span-4 space-y-4">
            {/* Accounts Summary */}
            <Card className="p-4">
              <div className="flex items-center justify-between mb-2.5 pb-2 border-b border-border/60">
                <CardTitle className="flex items-center gap-1.5">
                  <Wallet size={15} className="text-primary" />
                  <span>{t('home.accounts', 'Accounts')}</span>
                </CardTitle>
                <Link
                  to="/accounts"
                  className="text-xs font-semibold text-primary hover:underline flex items-center gap-0.5"
                >
                  <span>{t('common.viewAll', 'View All')}</span>
                  <ChevronRight size={13} />
                </Link>
              </div>

              {!accounts || accounts.length === 0 ? (
                <p className="text-center py-4 text-xs text-text-muted">
                  {t('home.noAccounts', 'No accounts yet')}
                </p>
              ) : (
                <div className="divide-y divide-border/40">
                  {accounts.slice(0, 5).map((acc) => {
                    const currentBalanceMinor = transactions
                      ? accountBalance(acc, transactions)
                      : acc.openingBalanceMinor

                    return (
                      <button
                        type="button"
                        key={acc.id}
                        onClick={() => navigate(`/accounts/${acc.id}`)}
                        className="w-full text-left flex items-center justify-between py-2.5 px-1.5 rounded-lg hover:bg-surface-overlay/60 transition-colors focus:outline-none focus:ring-2 focus:ring-primary/40"
                      >
                        <div className="flex items-center gap-2.5 min-w-0">
                          <div className="w-7 h-7 rounded-md bg-surface-overlay border border-border flex items-center justify-center text-text text-[11px] font-bold shrink-0">
                            {acc.name.substring(0, 2).toUpperCase()}
                          </div>
                          <div className="min-w-0">
                            <p className="text-xs font-semibold text-text truncate">{acc.name}</p>
                            <span className="text-[10px] text-text-muted uppercase tracking-wider block">
                              {acc.kind.replace('_', ' ')}
                            </span>
                          </div>
                        </div>

                        <Amount
                          minor={currentBalanceMinor}
                          currency={acc.currency}
                          showSign={false}
                          className="text-xs font-bold text-text shrink-0"
                        />
                      </button>
                    )
                  })}
                </div>
              )}
            </Card>

            {/* Savings Goals */}
            <Card className="p-4">
              <div className="flex items-center justify-between mb-2.5 pb-2 border-b border-border/60">
                <CardTitle className="flex items-center gap-1.5">
                  <Target size={15} className="text-primary" />
                  <span>{t('home.savingsGoals', 'Savings Goals')}</span>
                </CardTitle>
                <Link
                  to="/goals"
                  className="text-xs font-semibold text-primary hover:underline flex items-center gap-0.5"
                >
                  <span>{t('common.viewAll', 'View All')}</span>
                  <ChevronRight size={13} />
                </Link>
              </div>

              {!goals || goals.length === 0 ? (
                <div className="text-center py-4 text-xs text-text-muted">
                  <p>{t('home.noGoals', 'No active savings goals')}</p>
                  <Link
                    to="/goals"
                    className="text-primary hover:underline font-semibold inline-block mt-1"
                  >
                    {t('home.setGoal', 'Set a goal')}
                  </Link>
                </div>
              ) : (
                <div className="space-y-2.5">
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
                      <div
                        key={goal.id}
                        className="flex items-center justify-between gap-3 p-2.5 rounded-lg bg-surface border border-border/70"
                      >
                        <div className="min-w-0">
                          <p className="text-xs font-semibold text-text truncate">{goal.name}</p>
                          <div className="text-[10px] text-text-muted mt-0.5 flex items-center gap-1">
                            <Amount
                              minor={progress.progressMinor}
                              currency={goal.currency}
                              showSign={false}
                              className="font-medium inline text-[10px]"
                            />
                            <span>/</span>
                            <Amount
                              minor={progress.targetMinor}
                              currency={goal.currency}
                              showSign={false}
                              className="font-medium inline text-[10px]"
                            />
                          </div>
                        </div>

                        <div className="shrink-0">
                          <ProgressRing value={progress.percentComplete} size={36} tone="primary">
                            <span className="text-[9px] font-bold text-text">
                              {Math.round(progress.percentComplete)}%
                            </span>
                          </ProgressRing>
                        </div>
                      </div>
                    )
                  })}
                </div>
              )}
            </Card>
          </div>
        </div>
      </Page>
    </PullToRefresh>
  )
}
