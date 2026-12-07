import React, { useState, useMemo, useRef, useLayoutEffect, useEffect } from 'react'
import { useVirtualizer } from '@tanstack/react-virtual'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { useLiveQuery } from 'dexie-react-hooks'
import { useTranslation } from 'react-i18next'
import { BarChart, Bar, XAxis, Tooltip, ResponsiveContainer } from 'recharts'
import {
  CHART_BAR_CURSOR,
  CHART_COLORS,
  CHART_TOOLTIP_ITEM_STYLE,
  CHART_TOOLTIP_LABEL_STYLE,
  CHART_TOOLTIP_STYLE,
} from '../../../ui/chartTheme'
import { db } from '../../../db/db'
import { transactionRepo } from '../../../db/repositories/transactionRepo'
import { useSettingsStore } from '../../settings/stores/settingsStore'
import { useAuthStore } from '../../auth/stores/authStore'
import { useToastStore } from '../../../ui/Toast'
import { todayLocal, addOneMonth, subtractOneMonth } from '../../../domain/dates'
import { formatMoney, minorToDecimalString } from '../../../lib/money'
import { loadBookmarks, removeBookmark, type TransactionBookmark } from '../lib/bookmarks'
import {
  Page,
  Card,
  Button,
  Input,
  Amount,
  EmptyState,
  Modal,
  Select,
  SkeletonCard,
  SkeletonRow,
  PullToRefresh,
  confirmDialog,
} from '../../../ui'
import { TransactionRow } from '../components/TransactionRow'
import { DailyHeader } from '../components/DailyHeader'
import { FilterBar } from '../components/FilterBar'
import { BulkActionBar } from '../components/BulkActionBar'
import { ReminderBanners } from '../../notifications/components/ReminderBanners'
import { Receipt } from 'lucide-react'
import type { Transaction, Account, Category } from '@sanchay/shared'

type VirtualTxItem =
  | {
      kind: 'header'
      key: string
      date: string
      dayIncomeMinor: number
      dayExpenseMinor: number
      isFirstGroup: boolean
    }
  | {
      kind: 'tx'
      key: string
      tx: Transaction
      isLastInGroup: boolean
    }

export default function TransactionListScreen() {
  const { t } = useTranslation()
  const navigate = useNavigate()
  const [searchParams] = useSearchParams()
  const user = useAuthStore((s) => s.session?.user)
  const { baseCurrency, locale } = useSettingsStore()
  const showToast = useToastStore((s) => s.showToast)

  const [searchQuery, setSearchQuery] = useState(() => searchParams.get('q') ?? '')
  const [typeFilter, setTypeFilter] = useState<string>(() => searchParams.get('type') ?? 'all')
  const [accountFilter, setAccountFilter] = useState<string>(() => searchParams.get('accountId') ?? 'all')
  const [categoryFilter, setCategoryFilter] = useState<string>(() => searchParams.get('categoryId') ?? 'all')
  const [dateFrom, setDateFrom] = useState<string>(() => searchParams.get('from') ?? '')
  const [dateTo, setDateTo] = useState<string>(() => searchParams.get('to') ?? '')
  const [isFilterModalOpen, setIsFilterModalOpen] = useState(false)
  const listContainerRef = useRef<HTMLDivElement>(null)
  const [scrollMargin, setScrollMargin] = useState(0)

  useEffect(() => {
    const qParam = searchParams.get('q')
    const typeParam = searchParams.get('type')
    const fromParam = searchParams.get('from')
    const toParam = searchParams.get('to')
    const accParam = searchParams.get('accountId')
    const catParam = searchParams.get('categoryId')
    if (qParam !== null) setSearchQuery(qParam)
    if (typeParam !== null) setTypeFilter(typeParam)
    if (fromParam !== null) setDateFrom(fromParam)
    if (toParam !== null) setDateTo(toParam)
    if (accParam !== null) setAccountFilter(accParam)
    if (catParam !== null) setCategoryFilter(catParam)
  }, [searchParams])

  const todayStr = useMemo(() => todayLocal(), [])
  const rawView = searchParams.get('view')
  const activeView: 'daily' | 'monthly' | 'yearly' =
    rawView === 'monthly'
      ? 'monthly'
      : rawView === 'yearly' || rawView === 'total'
        ? 'yearly'
        : 'daily'
  const isYearlyView = activeView === 'yearly'
  const [monthCursor, setMonthCursor] = useState(() => todayStr.substring(0, 7))
  const [summaryScope, setSummaryScope] = useState<'month' | 'day'>('month')
  const [bookmarks, setBookmarks] = useState<TransactionBookmark[]>(() => loadBookmarks(user?.id))
  const [isSearchVisible, setIsSearchVisible] = useState(() => Boolean(searchParams.get('q')))

  const [isSelectMode, setIsSelectMode] = useState(false)
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set())

  const transactions = useLiveQuery(async () => {
    const list = await db.transactions.filter((tx) => !tx.deletedAt).toArray()
    return list.sort((a, b) => {
      const dateCmp = b.occurredOn.localeCompare(a.occurredOn)
      if (dateCmp !== 0) return dateCmp
      return (b.occurredTime ?? '').localeCompare(a.occurredTime ?? '') || b.createdAt.localeCompare(a.createdAt)
    })
  }, [])
  const accounts = useLiveQuery(() => db.accounts.filter((a) => !a.deletedAt).toArray(), [])
  const categories = useLiveQuery(() => db.categories.filter((c) => !c.deletedAt).toArray(), [])

  const isLoading = transactions === undefined || accounts === undefined || categories === undefined

  const uniqueCategories = useMemo(() => {
    if (!categories) return []
    const seen = new Set<string>()
    const list: Category[] = []
    for (const c of categories) {
      if (user?.id && c.userId && c.userId !== user.id) continue
      const norm = `${c.kind}:${c.name.trim().toLowerCase()}`
      if (!seen.has(norm)) {
        seen.add(norm)
        list.push(c)
      }
    }
    return list
  }, [categories, user?.id])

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

  const availableYears = useMemo(() => {
    if (!transactions) return []
    const years = new Set<string>()
    for (const tx of transactions) {
      if (tx.occurredOn && tx.occurredOn.length >= 4) {
        years.add(tx.occurredOn.substring(0, 4))
      }
    }
    return Array.from(years).sort((a, b) => b.localeCompare(a))
  }, [transactions])

  const filteredNonDate = useMemo(() => {
    if (!transactions) return []
    return transactions.filter((tx) => {
      if (typeFilter !== 'all' && tx.type !== typeFilter) return false
      if (
        accountFilter !== 'all' &&
        tx.accountId !== accountFilter &&
        tx.toAccountId !== accountFilter
      ) {
        return false
      }
      if (categoryFilter !== 'all' && tx.categoryId !== categoryFilter) return false
      if (searchQuery.trim()) {
        const query = searchQuery.trim().toLowerCase()
        const payeeMatch = tx.payee?.toLowerCase().includes(query) ?? false
        const noteMatch = tx.note?.toLowerCase().includes(query) ?? false
        const catName = categoryMap.get(tx.categoryId ?? '')?.name.toLowerCase() ?? ''
        if (!payeeMatch && !noteMatch && !catName.includes(query)) return false
      }
      return true
    })
  }, [transactions, typeFilter, accountFilter, categoryFilter, searchQuery, categoryMap])

  const filtered = useMemo(() => {
    return filteredNonDate.filter((tx) => {
      if (dateFrom && tx.occurredOn < dateFrom) return false
      if (dateTo && tx.occurredOn > dateTo) return false
      return true
    })
  }, [filteredNonDate, dateFrom, dateTo])

  const groupedByDay = useMemo(() => {
    const map = new Map<
      string,
      {
        date: string
        items: Transaction[]
        dayIncomeMinor: number
        dayExpenseMinor: number
      }
    >()

    for (const tx of filtered) {
      let group = map.get(tx.occurredOn)
      if (!group) {
        group = {
          date: tx.occurredOn,
          items: [],
          dayIncomeMinor: 0,
          dayExpenseMinor: 0,
        }
        map.set(tx.occurredOn, group)
      }
      group.items.push(tx)
      const amount = tx.baseAmountMinor ?? tx.amountMinor
      if (tx.type === 'income') group.dayIncomeMinor += amount
      else if (tx.type === 'expense') group.dayExpenseMinor += amount
    }

    return Array.from(map.values())
  }, [filtered])

  const activeYear = useMemo(() => {
    if (dateFrom && dateFrom.length >= 4) return dateFrom.substring(0, 4)
    return monthCursor.substring(0, 4)
  }, [dateFrom, monthCursor])

  const headerSummary = useMemo(() => {
    let scoped: Transaction[]
    let label: string

    if (isYearlyView) {
      scoped = filteredNonDate.filter((tx) => tx.occurredOn.startsWith(activeYear))
      label = `${activeYear} (${t('transactions.viewYearly', 'Yearly')})`
    } else if (activeView === 'daily' && summaryScope === 'day') {
      scoped = filteredNonDate.filter((tx) => tx.occurredOn === todayStr)
      label = `${t('common.today', 'Today')} (${todayStr})`
    } else if (dateFrom || dateTo) {
      scoped = filtered
      label = dateFrom === dateTo && dateFrom ? dateFrom : `${dateFrom || '…'} – ${dateTo || '…'}`
    } else {
      scoped = filteredNonDate.filter((tx) => tx.occurredOn.startsWith(monthCursor))
      const [y, m] = monthCursor.split('-').map(Number)
      const dt = y && m ? new Date(y, m - 1, 1) : null
      label = dt
        ? dt.toLocaleDateString(locale || 'en', { month: 'short', year: 'numeric' })
        : monthCursor
    }

    let incomeMinor = 0
    let expenseMinor = 0
    for (const tx of scoped) {
      const amount = tx.baseAmountMinor ?? tx.amountMinor
      if (tx.type === 'income') incomeMinor += amount
      else if (tx.type === 'expense') expenseMinor += amount
    }

    return {
      incomeMinor,
      expenseMinor,
      netMinor: incomeMinor - expenseMinor,
      label,
      count: scoped.length,
    }
  }, [
    isYearlyView,
    activeView,
    summaryScope,
    filteredNonDate,
    filtered,
    activeYear,
    todayStr,
    dateFrom,
    dateTo,
    monthCursor,
    locale,
    t,
  ])

  const railChartData = useMemo(() => {
    return groupedByDay
      .slice(0, 14)
      .reverse()
      .map((g) => ({
        date: g.date,
        label: g.date.substring(5),
        income: g.dayIncomeMinor,
        expense: g.dayExpenseMinor,
      }))
  }, [groupedByDay])

  const flatItems = useMemo<VirtualTxItem[]>(() => {
    const items: VirtualTxItem[] = []
    groupedByDay.forEach((group, groupIdx) => {
      items.push({
        kind: 'header',
        key: `hdr-${group.date}`,
        date: group.date,
        dayIncomeMinor: group.dayIncomeMinor,
        dayExpenseMinor: group.dayExpenseMinor,
        isFirstGroup: groupIdx === 0,
      })
      group.items.forEach((tx, txIdx) => {
        items.push({
          kind: 'tx',
          key: `tx-${tx.id}`,
          tx,
          isLastInGroup: txIdx === group.items.length - 1,
        })
      })
    })
    return items
  }, [groupedByDay])

  const formatDayParts = (isoDate: string) => {
    const parts = isoDate.split('-')
    if (parts.length !== 3) return { dayNum: isoDate, dayName: '', monthYear: '' }
    const y = Number(parts[0])
    const m = Number(parts[1])
    const d = Number(parts[2])
    const dt = new Date(y, m - 1, d)
    const dayName = dt.toLocaleDateString(locale || 'en', { weekday: 'short' })
    return {
      dayNum: parts[2]!,
      dayName,
      monthYear: `${parts[1]}.${parts[0]}`,
    }
  }

  const monthCursorLabel = useMemo(() => {
    const [y, m] = monthCursor.split('-').map(Number)
    if (!y || !m) return monthCursor
    const dt = new Date(y, m - 1, 1)
    return dt.toLocaleDateString(locale || 'en', { month: 'short', year: 'numeric' })
  }, [monthCursor, locale])

  const applyMonthFilter = (ym: string) => {
    const [y, m] = ym.split('-').map(Number)
    if (!y || !m) return
    const lastDay = new Date(y, m, 0).getDate()
    setMonthCursor(ym)
    setDateFrom(`${ym}-01`)
    setDateTo(`${ym}-${String(lastDay).padStart(2, '0')}`)
  }

  const stepMonthFilter = (dir: -1 | 1) => {
    if (isYearlyView) {
      const nextYear = String((parseInt(activeYear, 10) || 2026) + dir)
      const mm = monthCursor.split('-')[1] ?? '01'
      setMonthCursor(`${nextYear}-${mm}`)
      setDateFrom(`${nextYear}-01-01`)
      setDateTo(`${nextYear}-12-31`)
      return
    }
    const nextYm = dir < 0 ? subtractOneMonth(monthCursor) : addOneMonth(monthCursor)
    applyMonthFilter(nextYm)
  }

  const monthlyRollups = useMemo(() => {
    const map = new Map<
      string,
      { ym: string; incomeMinor: number; expenseMinor: number; count: number }
    >()
    const sourceList = dateFrom || dateTo ? filtered : filteredNonDate.filter((tx) => tx.occurredOn.startsWith(activeYear))
    for (const tx of sourceList) {
      const ym = tx.occurredOn.substring(0, 7)
      let row = map.get(ym)
      if (!row) {
        row = { ym, incomeMinor: 0, expenseMinor: 0, count: 0 }
        map.set(ym, row)
      }
      row.count += 1
      const amt = tx.baseAmountMinor ?? tx.amountMinor
      if (tx.type === 'income') row.incomeMinor += amt
      else if (tx.type === 'expense') row.expenseMinor += amt
    }
    return Array.from(map.values()).sort((a, b) => b.ym.localeCompare(a.ym))
  }, [filtered, filteredNonDate, dateFrom, dateTo, activeYear])

  const hasActiveFilters =
    typeFilter !== 'all' ||
    accountFilter !== 'all' ||
    categoryFilter !== 'all' ||
    searchQuery !== '' ||
    dateFrom !== '' ||
    dateTo !== ''

  useLayoutEffect(() => {
    const el = listContainerRef.current
    const scrollParent = document.getElementById('main-content')
    if (!el || !scrollParent) return

    const updateMargin = () => {
      const parentRect = scrollParent.getBoundingClientRect()
      const elRect = el.getBoundingClientRect()
      setScrollMargin(Math.max(0, elRect.top - parentRect.top + scrollParent.scrollTop))
    }

    updateMargin()
    const observer = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(updateMargin) : null
    observer?.observe(scrollParent)
    window.addEventListener('resize', updateMargin)
    return () => {
      observer?.disconnect()
      window.removeEventListener('resize', updateMargin)
    }
  }, [isSelectMode, hasActiveFilters, groupedByDay.length])

  const rowVirtualizer = useVirtualizer({
    count: flatItems.length,
    getScrollElement: () =>
      typeof document !== 'undefined' ? document.getElementById('main-content') : null,
    estimateSize: (index) => {
      const item = flatItems[index]
      if (!item) return 68
      return item.kind === 'header' ? (item.isFirstGroup ? 38 : 54) : 68
    },
    overscan: 10,
    scrollMargin,
    initialRect: { width: 390, height: 800 },
  })

  const virtualRows = rowVirtualizer.getVirtualItems()
  const activeStickyGroup = useMemo(() => {
    if (virtualRows.length === 0 || flatItems.length === 0) return null
    const firstVisible = virtualRows[0]
    if (!firstVisible || firstVisible.index === 0) return null
    for (let i = firstVisible.index; i >= 0; i--) {
      const item = flatItems[i]
      if (item?.kind === 'header') {
        return item
      }
    }
    return null
  }, [virtualRows, flatItems])

  const clearAllFilters = () => {
    setTypeFilter('all')
    setAccountFilter('all')
    setCategoryFilter('all')
    setSearchQuery('')
    setDateFrom('')
    setDateTo('')
  }

  const applyDatePreset = (preset: 'all' | 'thisMonth' | 'last30' | string) => {
    if (preset === 'all') {
      setDateFrom('')
      setDateTo('')
    } else if (preset === 'thisMonth') {
      const ym = todayStr.substring(0, 7)
      applyMonthFilter(ym)
    } else if (preset === 'last30') {
      const d = new Date(todayStr)
      d.setDate(d.getDate() - 29)
      const y = d.getFullYear()
      const m = String(d.getMonth() + 1).padStart(2, '0')
      const day = String(d.getDate()).padStart(2, '0')
      setDateFrom(`${y}-${m}-${day}`)
      setDateTo(todayStr)
    } else if (/^\d{4}$/.test(preset)) {
      setDateFrom(`${preset}-01-01`)
      setDateTo(`${preset}-12-31`)
    }
  }

  const toggleSelect = (id: string, isSelected: boolean) => {
    const next = new Set(selectedIds)
    if (isSelected) next.add(id)
    else next.delete(id)
    setSelectedIds(next)
  }

  const selectAll = () => {
    if (selectedIds.size === filtered.length) {
      setSelectedIds(new Set())
    } else {
      setSelectedIds(new Set(filtered.map((tx) => tx.id)))
    }
  }

  const handleRowDelete = async (tx: Transaction) => {
    await transactionRepo.delete(tx.id)
    showToast({
      message: t('transactions.deleted', 'Transaction deleted'),
      type: 'info',
      durationMs: 8000,
      action: {
        label: t('common.undo', 'Undo'),
        onClick: async () => {
          await transactionRepo.restore(tx.id)
        },
      },
    })
  }

  const handleRowDuplicate = async (tx: Transaction) => {
    const copy = await transactionRepo.duplicate(tx.id)
    showToast({
      message: t('transactions.duplicated', 'Transaction duplicated'),
      type: 'success',
      durationMs: 4000,
      action: {
        label: t('common.edit', 'Edit'),
        onClick: () => navigate(`/transactions/${copy.id}`),
      },
    })
  }

  const handleBulkDelete = async () => {
    if (selectedIds.size === 0) return
    const idsToDelete = Array.from(selectedIds)

    const confirmed = await confirmDialog({
      title: t('transactions.delete', 'Delete transactions'),
      message: t('transactions.bulkDeleteConfirm', {
        count: idsToDelete.length,
        defaultValue: `Delete ${idsToDelete.length} transactions?`,
      }),
      confirmLabel: t('common.delete', 'Delete'),
      variant: 'danger',
    })
    if (confirmed) {
      await transactionRepo.bulkDelete(idsToDelete)
      setSelectedIds(new Set())
      setIsSelectMode(false)

      showToast({
        message: t('transactions.deletedCount', {
          count: idsToDelete.length,
          defaultValue: `Deleted ${idsToDelete.length} transactions`,
        }),
        type: 'info',
        durationMs: 8000,
        action: {
          label: t('common.undo', 'Undo'),
          onClick: async () => {
            for (const id of idsToDelete) {
              await transactionRepo.restore(id)
            }
          },
        },
      })
    }
  }

  const handleExportCSV = () => {
    if (filtered.length === 0) return

    const headers = [
      'Date',
      'Time',
      'Type',
      'Amount',
      'Currency',
      'Account',
      'To Account',
      'Category',
      'Payee',
      'Note',
    ]
    const rows = filtered.map((tx) => {
      const txCurr = accountMap.get(tx.accountId)?.currency ?? baseCurrency
      return [
        tx.occurredOn,
        tx.occurredTime ?? '',
        tx.type,
        minorToDecimalString(tx.amountMinor, txCurr),
        txCurr,
        accountMap.get(tx.accountId)?.name ?? '',
        tx.toAccountId ? accountMap.get(tx.toAccountId)?.name ?? '' : '',
        tx.categoryId ? categoryMap.get(tx.categoryId)?.name ?? '' : '',
        `"${(tx.payee ?? '').replace(/"/g, '""')}"`,
        `"${(tx.note ?? '').replace(/"/g, '""')}"`,
      ]
    })

    const csvContent = [headers.join(','), ...rows.map((r) => r.join(','))].join('\n')
    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' })
    const url = URL.createObjectURL(blob)
    const link = document.createElement('a')
    link.href = url
    link.download = `sanchay-transactions-${todayStr}.csv`
    link.click()
    URL.revokeObjectURL(url)
  }

  if (isLoading) {
    return (
      <Page width="default" className="space-y-4">
        <div className="flex items-center justify-between">
          <div className="h-8 w-36 bg-surface-elevated animate-pulse rounded-lg" />
          <div className="h-9 w-24 bg-surface-elevated animate-pulse rounded-xl" />
        </div>
        <SkeletonCard className="h-14" />
        <div className="space-y-3 pt-2">
          <SkeletonRow />
          <SkeletonRow />
          <SkeletonRow />
          <SkeletonRow />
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
      <Page width="wide" className="space-y-3 pt-0 sm:pt-0">
        {/* Sticky Daily Header */}
        <DailyHeader
          monthCursor={monthCursor}
          monthCursorLabel={monthCursorLabel}
          dateFrom={dateFrom}
          dateTo={dateTo}
          onStepMonth={stepMonthFilter}
          onSelectMonth={applyMonthFilter}
          onClearMonth={() => {
            setDateFrom('')
            setDateTo('')
          }}
          isSearchVisible={isSearchVisible}
          searchQuery={searchQuery}
          onToggleSearch={() => setIsSearchVisible((v) => !v)}
          hasActiveFilters={hasActiveFilters}
          onOpenFilterModal={() => setIsFilterModalOpen(true)}
          bookmarks={bookmarks}
          onRefreshBookmarks={() => setBookmarks(loadBookmarks(user?.id))}
          onRemoveBookmark={(id) => setBookmarks(removeBookmark(id, user?.id))}
          isSelectMode={isSelectMode}
          onToggleSelectMode={() => {
            setIsSelectMode(!isSelectMode)
            setSelectedIds(new Set())
          }}
          hasTransactions={filtered.length > 0}
          onExportCSV={handleExportCSV}
          incomeMinor={headerSummary.incomeMinor}
          expenseMinor={headerSummary.expenseMinor}
          netMinor={headerSummary.netMinor}
          summaryLabel={headerSummary.label}
          summaryScope={summaryScope}
          onToggleSummaryScope={
            activeView === 'daily'
              ? () => setSummaryScope((prev) => (prev === 'month' ? 'day' : 'month'))
              : undefined
          }
          isYearlyView={isYearlyView}
          baseCurrency={baseCurrency}
          locale={locale}
        />

        <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-start">
          <div className="xl:col-span-9 space-y-3">
            <ReminderBanners />
            <FilterBar
              isSearchVisible={isSearchVisible}
              searchQuery={searchQuery}
              onSearchChange={setSearchQuery}
              dateFrom={dateFrom}
              dateTo={dateTo}
              todayStr={todayStr}
              availableYears={availableYears}
              onApplyPreset={applyDatePreset}
              typeFilter={typeFilter}
              onClearType={() => setTypeFilter('all')}
              accountFilter={accountFilter}
              onClearAccount={() => setAccountFilter('all')}
              categoryFilter={categoryFilter}
              onClearCategory={() => setCategoryFilter('all')}
              onClearDates={() => {
                setDateFrom('')
                setDateTo('')
              }}
              onClearAll={clearAllFilters}
              accountMap={accountMap}
              categoryMap={categoryMap}
              hasActiveFilters={hasActiveFilters}
            />

            {isSelectMode && (
              <BulkActionBar
                selectedCount={selectedIds.size}
                totalCount={filtered.length}
                onSelectAll={selectAll}
                onBulkDelete={() => void handleBulkDelete()}
              />
            )}

            {activeView === 'monthly' ? (
              monthlyRollups.length === 0 ? (
                <EmptyState
                  icon={<Receipt size={28} />}
                  title={t('transactions.firstExpenseTitle', 'Add your first expense')}
                  description={t(
                    'transactions.firstExpenseDesc',
                    'Tap below to log your first expense or income (e.g. ₹120 Coffee via UPI).',
                  )}
                  actionLabel={t('transactions.addFirstExpense', 'Add your first expense')}
                  onAction={() => navigate('/transactions/new?type=expense')}
                />
              ) : (
                <Card className="p-0 overflow-hidden divide-y divide-border/50">
                  {monthlyRollups.map((m) => (
                    <button
                      key={m.ym}
                      type="button"
                      onClick={() => {
                        applyMonthFilter(m.ym)
                        navigate('/transactions?view=daily')
                      }}
                      className="w-full px-4 py-3 flex items-center justify-between gap-3 hover:bg-surface-overlay/70 transition-colors text-left"
                    >
                      <div>
                        <span className="text-sm font-bold text-text block">{m.ym}</span>
                        <span className="text-[11px] text-text-muted">
                          {m.count} {t('transactions.records', 'records')}
                        </span>
                      </div>
                      <div className="flex items-center gap-4 text-xs font-mono tabular-nums">
                        <span className="text-blue-500 font-semibold">
                          +{formatMoney(m.incomeMinor, baseCurrency, locale)}
                        </span>
                        <span className="text-rose-500 font-semibold">
                          -{formatMoney(m.expenseMinor, baseCurrency, locale)}
                        </span>
                      </div>
                    </button>
                  ))}
                </Card>
              )
            ) : isYearlyView ? (
              <Card className="p-5 space-y-4">
                <div className="flex items-center justify-between border-b border-border/50 pb-3">
                  <h3 className="text-sm font-bold text-text">
                    {activeYear} · {t('transactions.yearlyOverview', 'Year Summary')}
                  </h3>
                  <span className="text-xs text-text-muted">
                    {headerSummary.count} {t('transactions.records', 'records')}
                  </span>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div className="p-3 rounded-xl bg-surface-elevated border border-border/50">
                    <span className="text-xs text-text-muted block">
                      {t('reports.income', 'Income')}
                    </span>
                    <span className="text-lg font-extrabold text-blue-500 tabular-nums">
                      {formatMoney(headerSummary.incomeMinor, baseCurrency, locale)}
                    </span>
                  </div>
                  <div className="p-3 rounded-xl bg-surface-elevated border border-border/50">
                    <span className="text-xs text-text-muted block">
                      {t('reports.expenses', 'Expenses')}
                    </span>
                    <span className="text-lg font-extrabold text-rose-500 tabular-nums">
                      {formatMoney(headerSummary.expenseMinor, baseCurrency, locale)}
                    </span>
                  </div>
                  <div className="p-3 rounded-xl bg-surface-elevated border border-border/50">
                    <span className="text-xs text-text-muted block">
                      {t('accounts.totalShort', 'Net Total')}
                    </span>
                    <span className="text-lg font-extrabold text-text tabular-nums">
                      {formatMoney(headerSummary.netMinor, baseCurrency, locale)}
                    </span>
                  </div>
                </div>
                {monthlyRollups.length > 0 && (
                  <div className="divide-y divide-border/50 pt-2">
                    {monthlyRollups.map((m) => (
                      <button
                        key={m.ym}
                        type="button"
                        onClick={() => {
                          applyMonthFilter(m.ym)
                          navigate('/transactions?view=daily')
                        }}
                        className="w-full py-2.5 flex items-center justify-between gap-3 hover:bg-surface-overlay/50 px-2 rounded-lg transition-colors text-left"
                      >
                        <span className="text-xs font-bold text-text">{m.ym}</span>
                        <div className="flex items-center gap-4 text-xs font-mono tabular-nums">
                          <span className="text-blue-500 font-semibold">
                            +{formatMoney(m.incomeMinor, baseCurrency, locale)}
                          </span>
                          <span className="text-rose-500 font-semibold">
                            -{formatMoney(m.expenseMinor, baseCurrency, locale)}
                          </span>
                        </div>
                      </button>
                    ))}
                  </div>
                )}
              </Card>
            ) : groupedByDay.length === 0 ? (
              <EmptyState
                icon={<Receipt size={28} />}
                title={
                  hasActiveFilters
                    ? t('transactions.noMatches', 'No matching transactions')
                    : t('transactions.firstExpenseTitle', 'Add your first expense')
                }
                description={
                  hasActiveFilters
                    ? t('transactions.tryAdjustingFilters', 'Try adjusting your search query or active filters.')
                    : t(
                        'transactions.firstExpenseDesc',
                        'Tap below to log your first expense or income (e.g. ₹120 Coffee via UPI).',
                      )
                }
                actionLabel={
                  hasActiveFilters
                    ? t('transactions.clearAll', 'Clear all')
                    : t('transactions.addFirstExpense', 'Add your first expense')
                }
                onAction={
                  hasActiveFilters ? clearAllFilters : () => navigate('/transactions/new?type=expense')
                }
                className="py-16"
              />
            ) : (
              <div ref={listContainerRef} className="relative">
                {activeStickyGroup && (() => {
                  const parts = formatDayParts(activeStickyGroup.date)
                  return (
                    <div className="sticky top-[8.25rem] z-10 px-3.5 py-2 mb-1 bg-surface-elevated/95 backdrop-blur-md border-b border-border flex items-center justify-between text-xs pointer-events-none">
                      <div className="flex items-center gap-2">
                        <span className="text-base font-extrabold text-text tabular-nums">
                          {parts.dayNum}
                        </span>
                        {parts.dayName && (
                          <span className="px-1.5 py-0.5 rounded bg-surface-overlay text-[10px] font-semibold text-text-secondary">
                            {parts.dayName}
                          </span>
                        )}
                        <span className="text-[11px] font-medium text-text-muted tabular-nums">
                          {parts.monthYear}
                        </span>
                      </div>
                      <div className="flex items-center gap-3 font-semibold">
                        {activeStickyGroup.dayIncomeMinor > 0 && (
                          <Amount
                            minor={activeStickyGroup.dayIncomeMinor}
                            currency={baseCurrency}
                            tone="income"
                            showSign={false}
                            className="text-xs font-bold"
                          />
                        )}
                        {activeStickyGroup.dayExpenseMinor > 0 && (
                          <Amount
                            minor={activeStickyGroup.dayExpenseMinor}
                            currency={baseCurrency}
                            tone="expense"
                            showSign={false}
                            className="text-xs font-bold"
                          />
                        )}
                      </div>
                    </div>
                  )
                })()}

                <div
                  style={{
                    height: `${rowVirtualizer.getTotalSize()}px`,
                    width: '100%',
                    position: 'relative',
                  }}
                >
                  {virtualRows.map((virtualRow) => {
                    const item = flatItems[virtualRow.index]
                    if (!item) return null

                    return (
                      <div
                        key={item.key}
                        data-index={virtualRow.index}
                        ref={rowVirtualizer.measureElement}
                        style={{
                          position: 'absolute',
                          top: 0,
                          left: 0,
                          width: '100%',
                          transform: `translateY(${virtualRow.start - rowVirtualizer.options.scrollMargin}px)`,
                        }}
                      >
                        {item.kind === 'header' ? (() => {
                          const parts = formatDayParts(item.date)
                          return (
                            <div
                              className={
                                item.isFirstGroup
                                  ? 'flex items-center justify-between px-3.5 py-2 bg-surface-elevated border border-border rounded-t-xl text-xs'
                                  : 'mt-2.5 flex items-center justify-between px-3.5 py-2 bg-surface-elevated border border-border rounded-t-xl text-xs'
                              }
                            >
                              <div className="flex items-center gap-2">
                                <span className="text-base font-extrabold text-text tabular-nums">
                                  {parts.dayNum}
                                </span>
                                {parts.dayName && (
                                  <span className="px-1.5 py-0.5 rounded bg-surface-overlay text-[10px] font-semibold text-text-secondary">
                                    {parts.dayName}
                                  </span>
                                )}
                                <span className="text-[11px] font-medium text-text-muted tabular-nums">
                                  {parts.monthYear}
                                </span>
                              </div>
                              <div className="flex items-center gap-3 font-semibold">
                                {item.dayIncomeMinor > 0 && (
                                  <Amount
                                    minor={item.dayIncomeMinor}
                                    currency={baseCurrency}
                                    tone="income"
                                    showSign={false}
                                    className="text-xs font-bold"
                                  />
                                )}
                                {item.dayExpenseMinor > 0 && (
                                  <Amount
                                    minor={item.dayExpenseMinor}
                                    currency={baseCurrency}
                                    tone="expense"
                                    showSign={false}
                                    className="text-xs font-bold"
                                  />
                                )}
                              </div>
                            </div>
                          )
                        })() : (
                          <div
                            className={
                              item.isLastInGroup
                                ? 'bg-surface border-x border-b border-border rounded-b-xl overflow-hidden'
                                : 'bg-surface border-x border-b border-border/50 overflow-hidden'
                            }
                          >
                            <TransactionRow
                              transaction={item.tx}
                              category={item.tx.categoryId ? categoryMap.get(item.tx.categoryId) : undefined}
                              account={accountMap.get(item.tx.accountId)}
                              toAccount={item.tx.toAccountId ? accountMap.get(item.tx.toAccountId) : undefined}
                              isSelectMode={isSelectMode}
                              selected={selectedIds.has(item.tx.id)}
                              onSelect={toggleSelect}
                              onDelete={handleRowDelete}
                              onDuplicate={handleRowDuplicate}
                            />
                          </div>
                        )}
                      </div>
                    )
                  })}
                </div>
              </div>
            )}
          </div>

          {/* Desktop Summary & Quick Filter Rail */}
          <aside className="hidden xl:block xl:col-span-3 space-y-4 sticky top-[9.25rem]">
            <Card className="p-4 space-y-3">
              <div className="flex items-center justify-between pb-2 border-b border-border/60">
                <span className="text-xs font-semibold uppercase tracking-wider text-text-muted truncate">
                  {headerSummary.label}
                </span>
                <span className="text-[11px] font-mono text-text-muted shrink-0">
                  {headerSummary.count} tx
                </span>
              </div>

              <div className="space-y-2 text-xs">
                <div className="flex items-center justify-between">
                  <span className="text-text-muted">{t('reports.income', 'Inflow')}</span>
                  <Amount
                    minor={headerSummary.incomeMinor}
                    currency={baseCurrency}
                    tone="income"
                    showSign={true}
                    className="font-bold"
                  />
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-text-muted">{t('reports.expenses', 'Outflow')}</span>
                  <Amount
                    minor={headerSummary.expenseMinor}
                    currency={baseCurrency}
                    tone="expense"
                    showSign={headerSummary.expenseMinor > 0}
                    className="font-bold"
                  />
                </div>
                <div className="pt-2 border-t border-border/60 flex items-center justify-between">
                  <span className="font-semibold text-text">{t('reports.net', 'Net')}</span>
                  <Amount
                    minor={headerSummary.netMinor}
                    currency={baseCurrency}
                    tone={headerSummary.netMinor >= 0 ? 'income' : 'danger'}
                    showSign={true}
                    className="font-bold text-sm"
                  />
                </div>
              </div>
            </Card>

            {railChartData.length > 1 && (
              <Card className="p-4 space-y-2.5">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold uppercase tracking-wider text-text-muted">
                    {t('transactions.dailyPulse', 'Daily Cashflow Pulse')}
                  </span>
                  <span className="text-[10px] text-text-muted font-mono">
                    {railChartData.length}d
                  </span>
                </div>
                <div className="h-32 w-full">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={railChartData} margin={{ top: 4, right: 2, left: 2, bottom: 0 }}>
                      <XAxis
                        dataKey="label"
                        tick={{ fontSize: 9, fill: CHART_COLORS.textMuted }}
                        tickLine={false}
                        axisLine={false}
                        stroke={CHART_COLORS.textMuted}
                      />
                      <Tooltip
                        formatter={(val: number) => formatMoney(val, baseCurrency, locale)}
                        cursor={CHART_BAR_CURSOR}
                        contentStyle={{ ...CHART_TOOLTIP_STYLE, borderRadius: '0.5rem', fontSize: '11px' }}
                        itemStyle={CHART_TOOLTIP_ITEM_STYLE}
                        labelStyle={CHART_TOOLTIP_LABEL_STYLE}
                      />
                      <Bar dataKey="income" name="Income" fill="#10B981" radius={[3, 3, 0, 0]} />
                      <Bar dataKey="expense" name="Expense" fill="#EF4444" radius={[3, 3, 0, 0]} />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              </Card>
            )}

            <Card className="p-4 space-y-3">
              <span className="text-xs font-semibold uppercase tracking-wider text-text-muted block">
                {t('transactions.quickType', 'Quick Filter')}
              </span>
              <div className="grid grid-cols-2 gap-1.5">
                {[
                  { id: 'all', label: t('common.all', 'All') },
                  { id: 'expense', label: t('transaction.expense', 'Expense') },
                  { id: 'income', label: t('transaction.income', 'Income') },
                  { id: 'transfer', label: t('transaction.transfer', 'Transfer') },
                ].map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => setTypeFilter(opt.id)}
                    className={`px-2.5 py-1.5 rounded-lg text-xs font-medium border text-left transition-colors ${
                      typeFilter === opt.id
                        ? 'border-primary bg-primary/10 text-primary font-semibold'
                        : 'border-border bg-surface text-text-muted hover:text-text hover:bg-surface-overlay'
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            </Card>
          </aside>
        </div>

        {/* Filter Bottom-Sheet / Modal */}
        <Modal
          isOpen={isFilterModalOpen}
          onClose={() => setIsFilterModalOpen(false)}
          title={t('transactions.filter', 'Filter Transactions')}
        >
          <div className="space-y-4 py-2">
            <Select
              label={t('transaction.type', 'Type')}
              value={typeFilter}
              onChange={(e) => setTypeFilter(e.target.value)}
              options={[
                { value: 'all', label: t('transactions.allTypes', 'All Types') },
                { value: 'expense', label: t('transaction.expense', 'Expense') },
                { value: 'income', label: t('transaction.income', 'Income') },
                { value: 'transfer', label: t('transaction.transfer', 'Transfer') },
                { value: 'adjustment', label: t('transaction.adjustment', 'Adjustment') },
              ]}
            />

            <Select
              label={t('transaction.account', 'Account')}
              value={accountFilter}
              onChange={(e) => setAccountFilter(e.target.value)}
              options={[
                { value: 'all', label: t('transactions.allAccounts', 'All Accounts') },
                ...(accounts?.map((a) => ({ value: a.id, label: a.name })) ?? []),
              ]}
            />

            <Select
              label={t('transaction.category', 'Category')}
              value={categoryFilter}
              onChange={(e) => setCategoryFilter(e.target.value)}
              options={[
                { value: 'all', label: t('transactions.allCategories', 'All Categories') },
                ...uniqueCategories.map((c) => ({ value: c.id, label: c.name })),
              ]}
            />

            <div className="grid grid-cols-2 gap-3">
              <Input
                type="date"
                label={t('transactions.fromDate', 'From Date')}
                value={dateFrom}
                onChange={(e) => setDateFrom(e.target.value)}
              />
              <Input
                type="date"
                label={t('transactions.toDate', 'To Date')}
                value={dateTo}
                onChange={(e) => setDateTo(e.target.value)}
              />
            </div>

            <div className="flex items-center gap-3 pt-4 border-t border-border">
              <Button
                variant="outline"
                className="flex-1"
                onClick={() => {
                  clearAllFilters()
                  setIsFilterModalOpen(false)
                }}
              >
                {t('transactions.clearAll', 'Clear All')}
              </Button>
              <Button
                variant="primary"
                className="flex-1"
                onClick={() => setIsFilterModalOpen(false)}
              >
                {t('common.done', 'Done')}
              </Button>
            </div>
          </div>
        </Modal>
      </Page>
    </PullToRefresh>
  )
}
