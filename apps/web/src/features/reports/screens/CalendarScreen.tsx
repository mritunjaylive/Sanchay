import React, { useState, useMemo } from 'react'
import { useNavigate } from 'react-router-dom'
import { useLiveQuery } from 'dexie-react-hooks'
import { useTranslation } from 'react-i18next'
import { db } from '../../../db/db'
import { useAllTransactions } from '../../../db/transactionStore'
import { CurrencyMigrationGate } from '../../fx/components/CurrencyMigrationGate'
import { useSettingsStore } from '../../settings/stores/settingsStore'
import { calculateDailyTotals, calculatePeriodSummary } from '../../../domain/reports'
import { addOneMonth, subtractOneMonth, todayLocal } from '../../../domain/dates'
import { occurrences } from '../../../domain/recurrence'
import { formatMoney } from '../../../lib/money'
import { formatDayLabel } from '../../../lib/formatDayLabel'
import { cn } from '../../../lib/cn'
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
  ChevronLeft,
  ChevronRight,
  Calendar as CalendarIcon,
  ArrowUpRight,
  ArrowDownLeft,
  Plus,
  Flame,
} from 'lucide-react'
import { ActivityViewTabs } from '../../transactions/components/ActivityViewTabs'

export default function CalendarScreen() {
  const { t } = useTranslation()
  const navigate = useNavigate()
  const { baseCurrency, locale } = useSettingsStore()

  const todayStr = todayLocal()
  const [currentMonth, setCurrentMonth] = useState(todayStr.substring(0, 7)) // YYYY-MM
  const [viewMode, setViewMode] = useState<'month' | 'heatmap'>('month')
  const [heatmapYear, setHeatmapYear] = useState(todayStr.substring(0, 4))
  const [selectedDate, setSelectedDate] = useState<string>(todayStr)

  // Calculate days in the current month
  const { days, startPad, monthStartStr, monthEndStr } = useMemo(() => {
    const parts = currentMonth.split('-').map(Number)
    const year = parts[0] ?? 2026
    const month = parts[1] ?? 1

    const firstDayOfWeek = new Date(year, month - 1, 1).getDay() // 0 = Sunday
    const totalDays = new Date(year, month, 0).getDate()

    const dayList = []
    for (let d = 1; d <= totalDays; d++) {
      dayList.push(`${currentMonth}-${String(d).padStart(2, '0')}`)
    }

    return {
      days: dayList,
      startPad: firstDayOfWeek,
      monthStartStr: `${currentMonth}-01`,
      monthEndStr: `${currentMonth}-${String(totalDays).padStart(2, '0')}`,
    }
  }, [currentMonth])

  const transactions = useAllTransactions()
  const accounts = useLiveQuery(() => db.accounts.filter((a) => !a.deletedAt).toArray(), [])
  const recurringRules = useLiveQuery(() => db.recurringRules.filter((r) => !r.deletedAt).toArray(), [])

  const accountCurrencyMap = useMemo(() => {
    const map = new Map<string, string>()
    accounts?.forEach((a) => map.set(a.id, a.currency))
    return map
  }, [accounts])

  const rangeStartStr = viewMode === 'heatmap' ? `${heatmapYear}-01-01` : monthStartStr
  const rangeEndStr = viewMode === 'heatmap' ? `${heatmapYear}-12-31` : monthEndStr

  const dailyTotals = useMemo(() => {
    if (!transactions) return new Map<string, { incomeMinor: number; expenseMinor: number; count: number }>()
    return calculateDailyTotals(transactions, rangeStartStr, rangeEndStr)
  }, [transactions, rangeStartStr, rangeEndStr])

  const periodSummary = useMemo(() => {
    if (!transactions) return { incomeMinor: 0, expenseMinor: 0, netMinor: 0 }
    const s = calculatePeriodSummary(transactions, rangeStartStr, rangeEndStr)
    return {
      incomeMinor: s.incomeMinor,
      expenseMinor: s.expenseMinor,
      netMinor: s.incomeMinor - s.expenseMinor,
    }
  }, [transactions, rangeStartStr, rangeEndStr])

  const availableYears = useMemo(() => {
    const years = new Set<string>([todayStr.substring(0, 4)])
    transactions?.forEach((tx) => {
      if (tx.occurredOn && tx.occurredOn.length >= 4) years.add(tx.occurredOn.substring(0, 4))
    })
    return Array.from(years).sort((a, b) => b.localeCompare(a))
  }, [transactions, todayStr])

  const yearHeatmapWeeks = useMemo(() => {
    if (viewMode !== 'heatmap') return { weeks: [] as Array<Array<string | null>>, maxExpenseMinor: 0 }
    const yr = parseInt(heatmapYear, 10) || 2026
    const jan1 = new Date(yr, 0, 1)
    const dec31 = new Date(yr, 11, 31)
    const startPadCols = jan1.getDay()
    const weeks: Array<Array<string | null>> = []
    let currentWeek: Array<string | null> = Array.from({ length: startPadCols }, () => null)

    let maxExpenseMinor = 0
    for (let d = new Date(jan1); d <= dec31; d.setDate(d.getDate() + 1)) {
      const m = String(d.getMonth() + 1).padStart(2, '0')
      const day = String(d.getDate()).padStart(2, '0')
      const ds = `${yr}-${m}-${day}`
      const stats = dailyTotals.get(ds)
      if (stats && stats.expenseMinor > maxExpenseMinor) {
        maxExpenseMinor = stats.expenseMinor
      }
      currentWeek.push(ds)
      if (currentWeek.length === 7) {
        weeks.push(currentWeek)
        currentWeek = []
      }
    }
    if (currentWeek.length > 0) {
      while (currentWeek.length < 7) currentWeek.push(null)
      weeks.push(currentWeek)
    }
    return { weeks, maxExpenseMinor }
  }, [viewMode, heatmapYear, dailyTotals])

  // Map dates to due bills in this month
  const billDatesSet = useMemo(() => {
    const set = new Set<string>()
    if (!recurringRules) return set
    for (const rule of recurringRules) {
      const occs = occurrences(rule, monthStartStr, monthEndStr)
      occs.forEach((d: string) => set.add(d))
    }
    return set
  }, [recurringRules, monthStartStr, monthEndStr])

  const selectedDayTransactions = useMemo(() => {
    if (!selectedDate || !transactions) return []
    return transactions.filter((tx) => tx.occurredOn === selectedDate)
  }, [selectedDate, transactions])

  const selectedDayTotals = useMemo(() => {
    const stats = dailyTotals.get(selectedDate)
    return {
      incomeMinor: stats?.incomeMinor ?? 0,
      expenseMinor: stats?.expenseMinor ?? 0,
      count: stats?.count ?? 0,
    }
  }, [dailyTotals, selectedDate])

  const handleDayKeyDown = (e: React.KeyboardEvent, index: number) => {
    let targetIndex = -1
    if (e.key === 'ArrowRight') targetIndex = index + 1
    else if (e.key === 'ArrowLeft') targetIndex = index - 1
    else if (e.key === 'ArrowDown') targetIndex = index + 7
    else if (e.key === 'ArrowUp') targetIndex = index - 7

    if (targetIndex >= 0 && targetIndex < days.length) {
      e.preventDefault()
      const targetBtn = document.getElementById(`calendar-day-${targetIndex}`)
      targetBtn?.focus()
      setSelectedDate(days[targetIndex]!)
    }
  }

  if (transactions === undefined) {
    return (
      <Page width="wide" className="space-y-6">
        <SkeletonCard className="h-20" />
        <SkeletonCard className="h-96" />
      </Page>
    )
  }

  return (
    <Page width="wide" className="space-y-3 md:space-y-5">
      <div>
        <h1 className="sr-only md:not-sr-only text-2xl font-bold text-text tracking-tight">
          {t('calendar.title', 'Financial Calendar')}
        </h1>
        <p className="hidden md:block text-xs sm:text-sm text-text-muted mt-0.5">
          Daily cash flow distribution, transactions, and scheduled bills
        </p>
      </div>

      <ActivityViewTabs />

      <div className="flex items-center justify-between gap-2">
        <div className="inline-flex shrink-0 p-0.5 bg-surface-overlay border border-border rounded-lg text-xs">
          <button
            type="button"
            onClick={() => setViewMode('month')}
            className={`px-2.5 py-1 rounded-md font-semibold flex items-center gap-1 transition-colors whitespace-nowrap ${
              viewMode === 'month' ? 'bg-primary text-primary-foreground' : 'text-text-muted hover:text-text'
            }`}
          >
            <CalendarIcon size={13} />
            <span>Month</span>
          </button>
          <button
            type="button"
            onClick={() => setViewMode('heatmap')}
            className={`px-2.5 py-1 rounded-md font-semibold flex items-center gap-1 transition-colors whitespace-nowrap ${
              viewMode === 'heatmap' ? 'bg-primary text-primary-foreground' : 'text-text-muted hover:text-text'
            }`}
          >
            <Flame size={13} />
            <span>Year Heatmap</span>
          </button>
        </div>

        {viewMode === 'month' ? (
          <div className="flex shrink-0 items-center gap-0.5 bg-surface-elevated border border-border rounded-lg p-1">
            <button
              type="button"
              onClick={() => setCurrentMonth(subtractOneMonth(currentMonth))}
              className="p-1 rounded-md text-text-muted hover:text-text hover:bg-surface-overlay focus:outline-none focus:ring-1 focus:ring-primary min-w-[28px] min-h-[28px] flex items-center justify-center transition-colors"
              aria-label="Previous month"
            >
              <ChevronLeft size={16} />
            </button>
            <span className="px-2 text-xs font-semibold text-text min-w-[66px] text-center whitespace-nowrap">
              {currentMonth}
            </span>
            <button
              type="button"
              onClick={() => setCurrentMonth(addOneMonth(currentMonth))}
              className="p-1 rounded-md text-text-muted hover:text-text hover:bg-surface-overlay focus:outline-none focus:ring-1 focus:ring-primary min-w-[28px] min-h-[28px] flex items-center justify-center transition-colors"
              aria-label="Next month"
            >
              <ChevronRight size={16} />
            </button>
          </div>
        ) : (
          <div className="flex items-center gap-1 overflow-x-auto no-scrollbar">
            {availableYears.map((yr) => (
              <button
                key={yr}
                type="button"
                onClick={() => setHeatmapYear(yr)}
                className={`shrink-0 px-2.5 py-1 rounded-lg text-xs font-semibold border transition-colors ${
                  heatmapYear === yr
                    ? 'bg-primary text-primary-foreground border-primary'
                    : 'bg-surface border-border text-text-muted hover:text-text'
                }`}
              >
                {yr}
              </button>
            ))}
          </div>
        )}
      </div>

      {/* Active Month / Year 3-Column Summary Strip */}
      <CurrencyMigrationGate>
      <Card className="p-0 overflow-hidden">
        <div className="px-3.5 py-1.5 bg-surface-elevated/60 border-b border-border/50 text-xs font-semibold text-text-muted">
          {viewMode === 'heatmap'
            ? `${heatmapYear} (${t('transactions.viewYearly', 'Yearly')})`
            : `${currentMonth} (${t('transactions.viewMonthly', 'Monthly')})`}
        </div>
        <div className="grid grid-cols-3 divide-x divide-border/60 text-center">
          <div
            className="px-1.5 py-2 sm:px-4 min-w-0"
            aria-label={`${t('reports.income', 'Income')}: ${formatMoney(periodSummary.incomeMinor, baseCurrency, locale)}`}
          >
            <span className="text-xs font-medium text-text-muted block truncate">
              {t('reports.income', 'Income')}
            </span>
            <Amount
              minor={periodSummary.incomeMinor}
              currency={baseCurrency}
              tone="income"
              showSign={true}
              className="text-sm sm:text-base font-bold text-income block mt-0.5 tabular-nums break-words"
            />
          </div>
          <div
            className="px-1.5 py-2 sm:px-4 min-w-0"
            aria-label={`${t('reports.expenses', 'Expenses')}: ${formatMoney(periodSummary.expenseMinor, baseCurrency, locale)}`}
          >
            <span className="text-xs font-medium text-text-muted block truncate">
              {t('reports.expenses', 'Expenses')}
            </span>
            <Amount
              minor={periodSummary.expenseMinor}
              currency={baseCurrency}
              tone="expense"
              showSign={true}
              className="text-sm sm:text-base font-bold text-expense block mt-0.5 tabular-nums break-words"
            />
          </div>
          <div
            className="px-1.5 py-2 sm:px-4 min-w-0"
            aria-label={`${t('accounts.totalShort', 'Total')}: ${formatMoney(periodSummary.netMinor, baseCurrency, locale)}`}
          >
            <span className="text-xs font-medium text-text-muted block truncate">
              {t('accounts.totalShort', 'Total')}
            </span>
            <Amount
              minor={periodSummary.netMinor}
              currency={baseCurrency}
              tone={
                periodSummary.netMinor > 0
                  ? 'income'
                  : periodSummary.netMinor < 0
                    ? 'expense'
                    : 'neutral'
              }
              showSign={true}
              className={cn(
                'text-sm sm:text-base font-bold block mt-0.5 tabular-nums break-words',
                periodSummary.netMinor < 0 ? 'text-expense' : 'text-text',
              )}
            />
          </div>
        </div>
      </Card>

      {/* Two-column layout: Calendar Grid / Heatmap Left (8 cols), Selected-Day Panel Right (4 cols) */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
        {viewMode === 'heatmap' ? (
          <Card className="lg:col-span-8 p-4 space-y-4">
            <div className="flex items-center justify-between gap-2 flex-wrap">
              <div>
                <h2 className="text-sm font-bold text-text">{heatmapYear} Daily Spending Heatmap</h2>
                <p className="text-xs text-text-muted">Click any square to inspect transactions for that date</p>
              </div>
              <div className="flex items-center gap-1.5 text-xs text-text-muted">
                <span>Less</span>
                <span className="w-3 h-3 rounded-xs bg-surface-overlay border border-border/50" />
                <span className="w-3 h-3 rounded-xs bg-primary/25" />
                <span className="w-3 h-3 rounded-xs bg-primary/50" />
                <span className="w-3 h-3 rounded-xs bg-primary/80" />
                <span className="w-3 h-3 rounded-xs bg-danger/85" />
                <span>High spend</span>
              </div>
            </div>

            <div className="overflow-x-auto pb-1">
              <div className="inline-flex gap-1 min-w-max">
                {yearHeatmapWeeks.weeks.map((week, wIdx) => (
                  <div key={wIdx} className="flex flex-col gap-1">
                    {week.map((ds, dIdx) => {
                      if (!ds) {
                        return <div key={`empty-${wIdx}-${dIdx}`} className="w-3 h-3 sm:w-3.5 sm:h-3.5" />
                      }
                      const stats = dailyTotals.get(ds)
                      const exp = stats?.expenseMinor ?? 0
                      const max = yearHeatmapWeeks.maxExpenseMinor || 1
                      const ratio = exp > 0 ? exp / max : 0
                      let cellColor = 'bg-surface-overlay border border-border/40'
                      if (ratio > 0.75) cellColor = 'bg-danger/85 border border-danger'
                      else if (ratio > 0.45) cellColor = 'bg-primary/85 border border-primary'
                      else if (ratio > 0.2) cellColor = 'bg-primary/50 border border-primary/40'
                      else if (ratio > 0) cellColor = 'bg-primary/25 border border-primary/20'

                      const isSelected = ds === selectedDate
                      return (
                        <button
                          key={ds}
                          type="button"
                          onClick={() => setSelectedDate(ds)}
                          title={`${ds}: -${formatMoney(exp, baseCurrency, locale)} (${stats?.count ?? 0} tx)`}
                          aria-label={`${ds}, spent ${formatMoney(exp, baseCurrency, locale)}`}
                          className={`w-3 h-3 sm:w-3.5 sm:h-3.5 rounded-xs transition-transform hover:scale-125 ${cellColor} ${
                            isSelected ? 'ring-2 ring-text ring-offset-1 ring-offset-surface' : ''
                          }`}
                        />
                      )
                    })}
                  </div>
                ))}
              </div>
            </div>
          </Card>
        ) : (
        <Card className="lg:col-span-8 p-3 sm:p-4 space-y-3">
          {/* Day of Week Headers */}
          <div className="grid grid-cols-7 gap-1 text-center text-xs font-bold text-text-muted pb-2 border-b border-border/50">
            {['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].map((d) => (
              <div key={d}>{d}</div>
            ))}
          </div>

          {/* Days Grid */}
          <div className="grid grid-cols-7 gap-1 sm:gap-1.5 pt-1" role="grid" aria-label="Calendar grid">
            {/* Empty padding cells for start of month */}
            {Array.from({ length: startPad }).map((_, idx) => (
              <div key={`pad-${idx}`} className="min-h-[64px] sm:min-h-[82px] bg-transparent" />
            ))}

            {days.map((dateStr, idx) => {
              const dayNum = parseInt(dateStr.split('-')[2]!, 10)
              const stats = dailyTotals.get(dateStr)
              const hasBill = billDatesSet.has(dateStr)
              const isToday = dateStr === todayStr
              const isSelected = dateStr === selectedDate

              return (
                <button
                  id={`calendar-day-${idx}`}
                  key={dateStr}
                  type="button"
                  onClick={() => setSelectedDate(dateStr)}
                  onKeyDown={(e) => handleDayKeyDown(e, idx)}
                  aria-label={`${dateStr}${stats ? `, ${stats.count} transactions` : ', 0 transactions'}`}
                  aria-pressed={isSelected}
                  className={`min-h-[64px] sm:min-h-[82px] p-1.5 rounded-2xl border transition-all text-left flex flex-col justify-between focus:outline-none focus:ring-2 focus:ring-primary ${
                    isSelected
                      ? 'border-primary ring-2 ring-primary/40 bg-primary/5 shadow-xs'
                      : isToday
                      ? 'border-primary/60 bg-surface-elevated hover:bg-surface-overlay'
                      : 'border-border/40 hover:bg-surface-overlay/50'
                  }`}
                >
                  <div className="flex justify-between items-center text-xs w-full">
                    <span
                      className={`font-bold rounded-lg w-5 h-5 flex items-center justify-center text-xs ${
                        isToday
                          ? 'bg-primary text-primary-foreground shadow-xs'
                          : isSelected
                          ? 'bg-surface-overlay text-text font-bold'
                          : 'text-text'
                      }`}
                    >
                      {dayNum}
                    </span>

                    {/* Indicator dots: income (green), expense (slate/teal), bills (gold) */}
                    <div className="flex items-center gap-1">
                      {stats && stats.incomeMinor > 0 && (
                        <span className="w-1.5 h-1.5 rounded-full bg-success" title="Income recorded" />
                      )}
                      {stats && stats.expenseMinor > 0 && (
                        <span className="w-1.5 h-1.5 rounded-full bg-text-muted" title="Expense recorded" />
                      )}
                      {hasBill && (
                        <span className="w-1.5 h-1.5 rounded-full bg-amber-500" title="Scheduled Bill" />
                      )}
                    </div>
                  </div>

                  {stats && (stats.incomeMinor > 0 || stats.expenseMinor > 0) ? (
                    <div className="text-xs font-bold space-y-0.5 w-full hidden sm:block">
                      {stats.incomeMinor > 0 && (
                        <div className="text-success truncate">
                          +{formatMoney(stats.incomeMinor, baseCurrency, locale)}
                        </div>
                      )}
                      {stats.expenseMinor > 0 && (
                        <div className="text-text-muted truncate">
                          -{formatMoney(stats.expenseMinor, baseCurrency, locale)}
                        </div>
                      )}
                    </div>
                  ) : (
                    <div className="h-2" />
                  )}
                </button>
              )
            })}
          </div>

          {/* Dot Legend */}
          <div className="flex items-center justify-center gap-4 text-xs text-text-muted pt-3 border-t border-border/40">
            <span className="flex items-center gap-1.5">
              <span className="w-2 h-2 rounded-full bg-success" />
              Income
            </span>
            <span className="flex items-center gap-1.5">
              <span className="w-2 h-2 rounded-full bg-text-muted" />
              Expense
            </span>
            <span className="flex items-center gap-1.5">
              <span className="w-2 h-2 rounded-full bg-amber-500" />
              Bill Due
            </span>
          </div>
        </Card>
        )}

        {/* Selected-Day Panel (Right on Desktop, Below on Mobile) */}
        <Card className="lg:col-span-4 p-5 rounded-3xl space-y-4">
          <div className="flex items-center justify-between pb-3 border-b border-border/40">
            <div>
              <span className="text-xs font-bold text-text-muted block">
                Selected Day
              </span>
              <h3 className="text-base font-bold text-text">{formatDayLabel(selectedDate, locale)}</h3>
              <span className="text-xs font-mono text-text-muted">{selectedDate}</span>
            </div>
            <div className="flex items-center gap-1.5">
              <Button
                variant="outline"
                size="sm"
                onClick={() => navigate(`/transactions?from=${selectedDate}&to=${selectedDate}`)}
                className="h-8 text-xs px-2.5"
              >
                Ledger
              </Button>
              <Button
                variant="outline"
                size="sm"
                leftIcon={<Plus size={14} />}
                onClick={() => navigate(`/transactions/new?date=${selectedDate}`)}
                className="h-8 text-xs px-2.5"
              >
                Add
              </Button>
            </div>
          </div>

          {/* Day Totals Summary */}
          <div className="grid grid-cols-2 gap-3">
            <div className="p-3 rounded-2xl bg-surface-elevated border border-border/40">
              <span className="text-xs font-bold text-text-muted block">
                Income
              </span>
              <Amount
                minor={selectedDayTotals.incomeMinor}
                currency={baseCurrency}
                tone="income"
                showSign={true}
                size="sm"
                className="font-bold mt-0.5 block"
              />
            </div>
            <div className="p-3 rounded-2xl bg-surface-elevated border border-border/40">
              <span className="text-xs font-bold text-text-muted block">
                Expense
              </span>
              <Amount
                minor={selectedDayTotals.expenseMinor}
                currency={baseCurrency}
                tone="expense"
                showSign={selectedDayTotals.expenseMinor > 0}
                size="sm"
                className="font-bold mt-0.5 block"
              />
            </div>
          </div>

          {/* Transactions list on this day */}
          <div className="space-y-2">
            <span className="text-xs font-bold text-text-muted block">
              Transactions ({selectedDayTransactions.length})
            </span>

            {selectedDayTransactions.length === 0 ? (
              <EmptyState
                icon={<CalendarIcon size={24} />}
                title="No transactions"
                description={`No income or expense recorded on ${selectedDate}.`}
              />
            ) : (
              <div className="divide-y divide-border/40 -mx-2 px-2 max-h-[380px] overflow-y-auto no-scrollbar">
                {selectedDayTransactions.map((tx) => (
                  <button
                    key={tx.id}
                    type="button"
                    onClick={() => navigate(`/transactions/${tx.id}`)}
                    className="w-full text-left py-2.5 flex items-center justify-between hover:bg-surface-overlay/50 px-2 rounded-xl transition-colors focus:outline-none focus:ring-1 focus:ring-primary"
                  >
                    <div className="flex items-center gap-2.5 min-w-0 pr-2">
                      <div
                        className={`w-7 h-7 rounded-lg flex items-center justify-center shrink-0 ${
                          tx.type === 'income'
                            ? 'bg-success/10 text-success'
                            : 'bg-surface-overlay text-text-muted'
                        }`}
                      >
                        {tx.type === 'income' ? <ArrowDownLeft size={14} /> : <ArrowUpRight size={14} />}
                      </div>
                      <div className="min-w-0">
                        <p className="text-xs font-bold text-text truncate">
                          {tx.payee || tx.type.toUpperCase()}
                        </p>
                        <p className="text-xs text-text-muted truncate">
                          {tx.note || 'No note'}
                        </p>
                      </div>
                    </div>

                    <Amount
                      minor={tx.amountMinor}
                      currency={accountCurrencyMap.get(tx.accountId) ?? baseCurrency}
                      tone={tx.type === 'income' ? 'income' : tx.type === 'expense' ? 'expense' : tx.type === 'adjustment' ? (tx.adjustmentSign === '+' ? 'income' : 'expense') : 'muted'}
                      showSign={true}
                      size="sm"
                      className="font-bold shrink-0"
                    />
                  </button>
                ))}
              </div>
            )}
          </div>
        </Card>
      </div>
      </CurrencyMigrationGate>
    </Page>
  )
}
