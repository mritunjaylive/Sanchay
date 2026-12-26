import React, { useState, useMemo } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { useTranslation } from 'react-i18next'
import { ChevronDown, ChevronLeft, ChevronRight, ChevronUp, FileText } from 'lucide-react'
import { db } from '../../../db/db'
import { useAllTransactions } from '../../../db/transactionStore'
import { useSettingsStore } from '../../settings/stores/settingsStore'
import { useAuthStore } from '../../auth/stores/authStore'
import { calculateDescriptionBreakdown } from '../../../domain/reports'
import {
  addOneMonth,
  formatCompactDateRange,
  periodForLabel,
  subtractOneMonth,
  todayLocal,
} from '../../../domain/dates'
import { Amount, Card, EmptyState, Page, ProgressBar, SkeletonCard } from '../../../ui'
import { ReportHeader, ReportPrintButton } from '../components/ReportHeader'
import { CurrencyMigrationGate } from '../../fx/components/CurrencyMigrationGate'
import { TransactionRow, useReceiptTransactionIds } from '../../transactions'
import { cn } from '../../../lib/cn'
import type { Account, Category, Transaction } from '@sanchay/shared'

export default function DescriptionReportScreen() {
  const { t } = useTranslation()
  const { baseCurrency, locale } = useSettingsStore()
  const user = useAuthStore((s) => s.session?.user)
  const monthStartDay = useAuthStore((s) => s.profile?.monthStartDay) ?? 1

  const todayStr = todayLocal()
  const [currentMonth, setCurrentMonth] = useState(todayStr.substring(0, 7))
  const [periodMode, setPeriodMode] = useState<'weekly' | 'monthly' | 'annually'>('monthly')
  const [weekAnchorDate, setWeekAnchorDate] = useState(todayStr)
  const [kind, setKind] = useState<'expense' | 'income'>('expense')
  const [expandedKey, setExpandedKey] = useState<string | null>(null)

  const { start, end, periodLabel } = useMemo(() => {
    if (periodMode === 'annually') {
      const yr = currentMonth.substring(0, 4)
      return { start: `${yr}-01-01`, end: `${yr}-12-31`, periodLabel: yr }
    }
    if (periodMode === 'weekly') {
      const [y, m, d] = weekAnchorDate.split('-').map(Number)
      const anchor = new Date(y || 2026, (m || 1) - 1, d || 1)
      const startDt = new Date(anchor)
      startDt.setDate(anchor.getDate() - anchor.getDay())
      const endDt = new Date(startDt)
      endDt.setDate(startDt.getDate() + 6)
      const fmt = (dt: Date) =>
        `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}-${String(dt.getDate()).padStart(2, '0')}`
      const s = fmt(startDt)
      const e = fmt(endDt)
      return { start: s, end: e, periodLabel: `${s.substring(5)} → ${e.substring(5)}` }
    }
    return { ...periodForLabel(currentMonth, monthStartDay), periodLabel: currentMonth }
  }, [periodMode, currentMonth, weekAnchorDate, monthStartDay])

  const stepPeriod = (dir: -1 | 1) => {
    if (periodMode === 'annually') {
      const nextYr = String((Number(currentMonth.substring(0, 4)) || 2026) + dir)
      setCurrentMonth(`${nextYr}-${currentMonth.substring(5, 7)}`)
    } else if (periodMode === 'weekly') {
      const [y, m, d] = weekAnchorDate.split('-').map(Number)
      const next = new Date(y || 2026, (m || 1) - 1, d || 1)
      next.setDate(next.getDate() + dir * 7)
      setWeekAnchorDate(
        `${next.getFullYear()}-${String(next.getMonth() + 1).padStart(2, '0')}-${String(next.getDate()).padStart(2, '0')}`,
      )
    } else {
      setCurrentMonth((prev) => (dir < 0 ? subtractOneMonth(prev) : addOneMonth(prev)))
    }
  }

  const transactions = useAllTransactions()
  const receiptTxIds = useReceiptTransactionIds()
  const accounts = useLiveQuery(() => db.accounts.filter((a) => !a.deletedAt).toArray(), [])
  const categories = useLiveQuery(() => db.categories.filter((c) => !c.deletedAt).toArray(), [])

  const accountMap = useMemo(() => {
    const map = new Map<string, Account>()
    accounts?.forEach((a) => map.set(a.id, a))
    return map
  }, [accounts])

  const categoryMap = useMemo(() => {
    const map = new Map<string, Category>()
    categories?.forEach((c) => map.set(c.id, c))
    return map
  }, [categories])

  const txMap = useMemo(() => {
    const map = new Map<string, Transaction>()
    transactions?.forEach((tx) => map.set(tx.id, tx))
    return map
  }, [transactions])

  const breakdown = useMemo(() => {
    if (!transactions) return []
    const scoped = user?.id
      ? transactions.filter((tx) => !tx.userId || tx.userId === user.id)
      : transactions
    return calculateDescriptionBreakdown(scoped, start, end, kind)
  }, [transactions, user?.id, start, end, kind])

  const totalAmount = useMemo(
    () => breakdown.reduce((sum, item) => sum + item.amountMinor, 0),
    [breakdown],
  )

  if (!transactions) {
    return (
      <Page width="default" className="space-y-6">
        <ReportHeader />
        <SkeletonCard className="h-32" />
        <SkeletonCard className="h-64" />
      </Page>
    )
  }

  return (
    <Page width="default" className="space-y-3 md:space-y-5 pb-10">
      <ReportHeader />

      <div className="flex flex-col md:flex-row md:items-center justify-between gap-2 md:gap-4">
        <div className="min-w-0 md:flex-1">
          <h1 className="sr-only md:not-sr-only text-2xl font-bold text-text tracking-tight truncate">
            {t('reports.descriptionReportTitle', 'Description & Notes')}
          </h1>
          <p className="hidden md:block text-xs sm:text-sm text-text-muted mt-0.5">
            {kind === 'expense' ? 'Spending' : 'Income'} grouped by note & payee ({formatCompactDateRange(start, end, locale)})
          </p>
        </div>

        <div className="flex flex-nowrap items-center justify-between md:justify-end gap-1.5 overflow-x-auto no-scrollbar whitespace-nowrap py-0.5 max-w-full">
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

          <div className="flex shrink-0 items-center gap-0.5 bg-surface-elevated border border-border/60 rounded-xl p-1 shadow-xs">
            <button
              type="button"
              onClick={() => stepPeriod(-1)}
              className="relative p-1 rounded-lg text-text-muted hover:text-text hover:bg-surface-overlay focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary min-w-[36px] min-h-[36px] flex items-center justify-center before:content-[''] before:absolute before:-inset-1"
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
              className="relative p-1 rounded-lg text-text-muted hover:text-text hover:bg-surface-overlay focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary min-w-[36px] min-h-[36px] flex items-center justify-center before:content-[''] before:absolute before:-inset-1"
              aria-label="Next period"
            >
              <ChevronRight size={16} />
            </button>
          </div>
          <ReportPrintButton />
        </div>
      </div>

      {/* Expense / Income Tab Switcher */}
      <CurrencyMigrationGate>
      <div
        role="tablist"
        className="grid grid-cols-2 rounded-xl border border-border bg-surface-elevated overflow-hidden"
      >
        <button
          type="button"
          role="tab"
          aria-selected={kind === 'expense'}
          onClick={() => {
            setKind('expense')
            setExpandedKey(null)
          }}
          className={cn(
            'px-4 py-2.5 text-xs sm:text-sm font-semibold border-b-2 transition-colors',
            kind === 'expense'
              ? 'border-expense bg-expense/8 text-expense'
              : 'border-transparent text-text-muted hover:text-text',
          )}
        >
          {t('reports.expenses', 'Expenses')}
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={kind === 'income'}
          onClick={() => {
            setKind('income')
            setExpandedKey(null)
          }}
          className={cn(
            'px-4 py-2.5 text-xs sm:text-sm font-semibold border-b-2 transition-colors',
            kind === 'income'
              ? 'border-income bg-income/10 text-income'
              : 'border-transparent text-text-muted hover:text-text',
          )}
        >
          {t('reports.income', 'Income')}
        </button>
      </div>

      {/* Period Total Banner */}
      <Card variant="hero" className="p-4 flex items-center justify-between">
        <div>
          <span className="text-xs font-semibold text-text-muted block">
            {kind === 'expense' ? t('reports.totalExpenses', 'Total Expenses') : t('reports.totalIncome', 'Total Income')}
          </span>
          <span className="text-xs text-text-muted">
            {breakdown.length} {t('reports.uniqueDescriptions', 'unique descriptions / merchants')}
          </span>
        </div>
        <Amount
          minor={totalAmount}
          currency={baseCurrency}
          tone={kind === 'expense' ? 'expense' : 'income'}
          showSign={false}
          size="lg"
          className="font-bold"
        />
      </Card>

      {breakdown.length === 0 ? (
        <EmptyState
          icon={<FileText size={28} />}
          title={t('reports.noDescriptionData', 'No matching transactions')}
          description={t(
            'reports.noDescriptionDataDesc',
            'Record transactions with notes or payees in this period to analyze them here.',
          )}
        />
      ) : (
        <Card className="p-0 overflow-hidden divide-y divide-border/50">
          {breakdown.map((item) => {
            const isExpanded = expandedKey === item.key
            const matchingTxs = isExpanded
              ? item.transactionIds
                  .map((id) => txMap.get(id))
                  .filter((tx): tx is Transaction => Boolean(tx))
                  .sort((a, b) => b.occurredOn.localeCompare(a.occurredOn))
              : []

            return (
              <div key={item.key}>
                <button
                  type="button"
                  onClick={() => setExpandedKey(isExpanded ? null : item.key)}
                  aria-expanded={isExpanded}
                  className="w-full p-4 text-left hover:bg-surface-overlay/60 transition-colors space-y-2"
                >
                  <div className="flex items-center justify-between gap-3">
                    <div className="flex items-center gap-2.5 min-w-0">
                      <span className="inline-flex min-w-[44px] items-center justify-center rounded-md bg-primary/12 text-primary px-1.5 py-0.5 text-xs font-bold tabular-nums shrink-0">
                        {item.percentage}%
                      </span>
                      <div className="min-w-0">
                        <span className="text-sm font-bold text-text block truncate">
                          {item.label}
                        </span>
                        <span className="text-xs text-text-muted">
                          {item.count} {item.count === 1 ? 'transaction' : 'transactions'}
                        </span>
                      </div>
                    </div>

                    <div className="flex items-center gap-2 shrink-0">
                      <Amount
                        minor={item.amountMinor}
                        currency={baseCurrency}
                        tone="neutral"
                        showSign={false}
                        className="text-sm font-bold text-text"
                      />
                      {isExpanded ? (
                        <ChevronUp size={15} className="text-text-muted" />
                      ) : (
                        <ChevronDown size={15} className="text-text-muted" />
                      )}
                    </div>
                  </div>
                  <ProgressBar value={item.percentage} max={100} tone="auto" size="sm" />
                </button>

                {isExpanded && matchingTxs.length > 0 && (
                  <div className="border-t border-border/50 bg-surface-overlay/25 px-2 py-1 divide-y divide-border/30">
                    {matchingTxs.map((tx) => (
                      <TransactionRow
                        key={tx.id}
                        transaction={tx}
                        category={tx.categoryId ? categoryMap.get(tx.categoryId) : undefined}
                        account={accountMap.get(tx.accountId)}
                        toAccount={tx.toAccountId ? accountMap.get(tx.toAccountId) : undefined}
                        hasReceipt={receiptTxIds.has(tx.id)}
                        showDate={true}
                      />
                    ))}
                  </div>
                )}
              </div>
            )
          })}
        </Card>
      )}
      </CurrencyMigrationGate>
    </Page>
  )
}
