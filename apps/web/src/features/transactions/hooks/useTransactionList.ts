import { useState, useMemo, useRef, useLayoutEffect, useEffect, useCallback } from 'react'
import { useVirtualizer } from '@tanstack/react-virtual'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { useLiveQuery } from 'dexie-react-hooks'
import { useTranslation } from 'react-i18next'
import { db } from '../../../db/db'
import { filterTransactionsInRange, useAllTransactions } from '../../../db/transactionStore'
import { transactionRepo } from '../../../db/repositories/transactionRepo'
import { useSettingsStore } from '../../settings/stores/settingsStore'
import { useAuthStore } from '../../auth/stores/authStore'
import { useToastStore } from '../../../ui/Toast'
import { todayLocal, addOneMonth, subtractOneMonth } from '../../../domain/dates'
import { minorToDecimalString } from '../../../lib/money'
import { loadBookmarks, removeBookmark, type TransactionBookmark } from '../lib/bookmarks'
import { confirmDialog } from '../../../ui'
import { perfMark, perfMeasure } from '../../../lib/perfMarks'
import { useReceiptTransactionIds } from './useReceiptTransactionIds'
import type { Transaction, Account, Category } from '@sanchay/shared'

export function useTransactionList() {
  const { t } = useTranslation()
  const navigate = useNavigate()
  const [searchParams] = useSearchParams()
  const user = useAuthStore((s) => s.session?.user)
  const { baseCurrency, locale } = useSettingsStore()
  const showToast = useToastStore((s) => s.showToast)

  const [searchQuery, setSearchQuery] = useState(() => searchParams.get('q') ?? '')
  const [debouncedSearchQuery, setDebouncedSearchQuery] = useState(() => searchParams.get('q') ?? '')
  const [extraWindowMonths, setExtraWindowMonths] = useState(0)
  const [typeFilter, setTypeFilter] = useState<string>(() => searchParams.get('type') ?? 'all')
  const [accountFilter, setAccountFilter] = useState<string>(
    () => searchParams.get('accountId') ?? 'all',
  )
  const [categoryFilter, setCategoryFilter] = useState<string>(
    () => searchParams.get('categoryId') ?? 'all',
  )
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
    if (qParam !== null) {
      setSearchQuery(qParam)
      setDebouncedSearchQuery(qParam)
    }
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

  useEffect(() => {
    if (searchQuery === '') {
      setDebouncedSearchQuery('')
      return
    }
    const timer = setTimeout(() => {
      setDebouncedSearchQuery(searchQuery)
    }, 200)
    return () => clearTimeout(timer)
  }, [searchQuery])

  const loadOlderMonth = useCallback(() => {
    setExtraWindowMonths((prev) => prev + 1)
  }, [])

  const dailyWindowFrom = useMemo(() => {
    let ym = todayStr.substring(0, 7)
    const monthsBack = 2 + extraWindowMonths
    for (let i = 0; i < monthsBack; i++) {
      ym = subtractOneMonth(ym)
    }
    return `${ym}-01`
  }, [todayStr, extraWindowMonths])

  const [isSelectMode, setIsSelectMode] = useState(false)
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set())
  const [isBulkEditOpen, setIsBulkEditOpen] = useState(false)
  const [isDuplicateScannerOpen, setIsDuplicateScannerOpen] = useState(false)

  const yearForQuery = (dateFrom || monthCursor).substring(0, 4)

  // Ensure Yearly view reflects the full active year even if a single-month filter was active
  useEffect(() => {
    if (activeView !== 'yearly') return
    const isFullYear =
      /^\d{4}-01-01$/.test(dateFrom) && dateTo === `${dateFrom.slice(0, 4)}-12-31`
    if ((dateFrom || dateTo) && !isFullYear) {
      const targetYear = (dateFrom || dateTo).slice(0, 4) || monthCursor.slice(0, 4)
      if (targetYear && targetYear !== monthCursor.slice(0, 4)) {
        setMonthCursor(`${targetYear}-${monthCursor.slice(5)}`)
      }
      setDateFrom('')
      setDateTo('')
    }
  }, [activeView, dateFrom, dateTo, monthCursor])

  const allTransactions = useAllTransactions()

  const isAnyNonDateFilterActive =
    typeFilter !== 'all' ||
    accountFilter !== 'all' ||
    categoryFilter !== 'all' ||
    debouncedSearchQuery.trim() !== ''

  const transactions = useMemo(() => {
    if (allTransactions === undefined) return undefined
    if (dateFrom || dateTo) {
      return filterTransactionsInRange(allTransactions, dateFrom || undefined, dateTo || undefined)
    }
    if (activeView === 'monthly' || activeView === 'yearly') {
      return filterTransactionsInRange(
        allTransactions,
        `${yearForQuery}-01-01`,
        `${yearForQuery}-12-31`,
      )
    }
    if (isAnyNonDateFilterActive) {
      return allTransactions
    }
    return filterTransactionsInRange(allTransactions, dailyWindowFrom, undefined)
  }, [
    allTransactions,
    dateFrom,
    dateTo,
    activeView,
    yearForQuery,
    isAnyNonDateFilterActive,
    dailyWindowFrom,
  ])

  const hasOlderTransactions = useMemo(() => {
    if (
      !allTransactions ||
      allTransactions.length === 0 ||
      activeView !== 'daily' ||
      dateFrom !== '' ||
      dateTo !== '' ||
      isAnyNonDateFilterActive
    ) {
      return false
    }
    const oldest = allTransactions[allTransactions.length - 1]!
    return oldest.occurredOn < dailyWindowFrom
  }, [allTransactions, activeView, dateFrom, dateTo, isAnyNonDateFilterActive, dailyWindowFrom])

  const txMeta = useLiveQuery(async () => {
    const [accountsList, categoriesList] = await Promise.all([
      db.accounts.filter((a) => !a.deletedAt).toArray(),
      db.categories.filter((c) => !c.deletedAt).toArray(),
    ])
    return { accountsList, categoriesList }
  }, [])
  const accounts = txMeta?.accountsList
  const categories = txMeta?.categoriesList
  const receiptTxIds = useReceiptTransactionIds()

  const isLoading = allTransactions === undefined || transactions === undefined || txMeta === undefined

  const perfMarkedRef = useRef(false)
  useEffect(() => {
    perfMark('sanchay:txlist-mount')
  }, [])
  useEffect(() => {
    if (!isLoading && !perfMarkedRef.current) {
      perfMarkedRef.current = true
      perfMark('sanchay:txlist-data-ready')
      perfMeasure('sanchay:txlist-ready', 'sanchay:txlist-mount', 'sanchay:txlist-data-ready')
    }
  }, [isLoading])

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
    if (!allTransactions || allTransactions.length === 0) return []
    const lastYear = allTransactions[0]!.occurredOn.substring(0, 4)
    const firstYear = allTransactions[allTransactions.length - 1]!.occurredOn.substring(0, 4)
    const startY = parseInt(firstYear, 10)
    const endY = parseInt(lastYear, 10)
    if (!Number.isNaN(startY) && !Number.isNaN(endY) && endY >= startY && endY - startY <= 50) {
      const years: string[] = []
      for (let y = endY; y >= startY; y--) {
        years.push(String(y))
      }
      return years
    }
    const years = new Set<string>()
    for (const tx of allTransactions) {
      if (tx.occurredOn && tx.occurredOn.length >= 4) {
        years.add(tx.occurredOn.substring(0, 4))
      }
    }
    return Array.from(years).sort((a, b) => b.localeCompare(a))
  }, [allTransactions])

  const normalizedSearch = debouncedSearchQuery.trim().toLowerCase()

  const matchesNonDateFilters = useCallback(
    (tx: Transaction) => {
      if (typeFilter !== 'all' && tx.type !== typeFilter) return false
      if (
        accountFilter !== 'all' &&
        tx.accountId !== accountFilter &&
        tx.toAccountId !== accountFilter
      ) {
        return false
      }
      if (categoryFilter !== 'all' && tx.categoryId !== categoryFilter) return false
      if (normalizedSearch) {
        const payeeMatch = tx.payee?.toLowerCase().includes(normalizedSearch) ?? false
        const noteMatch = tx.note?.toLowerCase().includes(normalizedSearch) ?? false
        const catName = categoryMap.get(tx.categoryId ?? '')?.name.toLowerCase() ?? ''
        if (!payeeMatch && !noteMatch && !catName.includes(normalizedSearch)) return false
      }
      return true
    },
    [typeFilter, accountFilter, categoryFilter, normalizedSearch, categoryMap],
  )

  const filteredNonDate = useMemo(() => {
    if (!transactions) return []
    if (!isAnyNonDateFilterActive) return transactions
    return transactions.filter(matchesNonDateFilters)
  }, [transactions, isAnyNonDateFilterActive, matchesNonDateFilters])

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
    const baseSource = allTransactions ?? []

    if (isYearlyView) {
      const yearSlice = filterTransactionsInRange(
        baseSource,
        `${activeYear}-01-01`,
        `${activeYear}-12-31`,
      )
      scoped = isAnyNonDateFilterActive ? yearSlice.filter(matchesNonDateFilters) : yearSlice
      label = `${activeYear} (${t('transactions.viewYearly', 'Yearly')})`
    } else if (activeView === 'daily' && summaryScope === 'day') {
      const daySlice = filterTransactionsInRange(baseSource, todayStr, todayStr)
      scoped = isAnyNonDateFilterActive ? daySlice.filter(matchesNonDateFilters) : daySlice
      label = `${t('common.today', 'Today')} (${todayStr})`
    } else if (dateFrom || dateTo) {
      scoped = filtered
      label = dateFrom === dateTo && dateFrom ? dateFrom : `${dateFrom || '…'} – ${dateTo || '…'}`
    } else {
      const monthSlice = filterTransactionsInRange(
        baseSource,
        `${monthCursor}-01`,
        `${monthCursor}-31`,
      )
      scoped = isAnyNonDateFilterActive ? monthSlice.filter(matchesNonDateFilters) : monthSlice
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
    allTransactions,
    isYearlyView,
    activeView,
    summaryScope,
    isAnyNonDateFilterActive,
    matchesNonDateFilters,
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

  const applyMonthFilter = useCallback((ym: string) => {
    const [y, m] = ym.split('-').map(Number)
    if (!y || !m) return
    const lastDay = new Date(y, m, 0).getDate()
    setMonthCursor(ym)
    setDateFrom(`${ym}-01`)
    setDateTo(`${ym}-${String(lastDay).padStart(2, '0')}`)
  }, [])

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
    const sourceList =
      dateFrom || dateTo
        ? filtered
        : filteredNonDate.filter((tx) => tx.occurredOn.startsWith(activeYear))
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

  const activeFilterCount =
    (typeFilter !== 'all' ? 1 : 0) +
    (accountFilter !== 'all' ? 1 : 0) +
    (categoryFilter !== 'all' ? 1 : 0) +
    (dateFrom || dateTo ? 1 : 0)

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
  }, [activeView, isSelectMode, hasActiveFilters, groupedByDay.length])

  const fontScale = useSettingsStore((s) => s.fontScale)

  const groupVirtualizer = useVirtualizer({
    count: groupedByDay.length,
    getScrollElement: () =>
      typeof document !== 'undefined' ? document.getElementById('main-content') : null,
    estimateSize: (index) => {
      const group = groupedByDay[index]
      if (!group) return 120
      return 48 + group.items.length * 76 + 12
    },
    overscan: 4,
    scrollMargin,
    initialRect: { width: 390, height: 800 },
  })

  useLayoutEffect(() => {
    groupVirtualizer.measure()
  }, [fontScale, groupedByDay.length, groupVirtualizer])

  const monthJumpTargets = useMemo(() => {
    const seen = new Map<string, { ym: string; firstGroupIndex: number; dayCount: number }>()
    groupedByDay.forEach((group, idx) => {
      const ym = group.date.substring(0, 7)
      const existing = seen.get(ym)
      if (!existing) {
        seen.set(ym, { ym, firstGroupIndex: idx, dayCount: 1 })
      } else {
        existing.dayCount += 1
      }
    })
    return Array.from(seen.values())
  }, [groupedByDay])

  const jumpToMonthGroup = useCallback(
    (ym: string) => {
      const target = monthJumpTargets.find((entry) => entry.ym === ym)
      if (target) {
        groupVirtualizer.scrollToIndex(target.firstGroupIndex, { align: 'start' })
        return
      }
      applyMonthFilter(ym)
    },
    [monthJumpTargets, groupVirtualizer, applyMonthFilter],
  )

  const virtualGroups = groupVirtualizer.getVirtualItems()
  const paddingTop =
    virtualGroups.length > 0 ? Math.max(0, virtualGroups[0]!.start - scrollMargin) : 0
  const paddingBottom =
    virtualGroups.length > 0
      ? Math.max(
          0,
          groupVirtualizer.getTotalSize() -
            (virtualGroups[virtualGroups.length - 1]!.end - scrollMargin),
        )
      : 0

  const clearAllFilters = () => {
    setTypeFilter('all')
    setAccountFilter('all')
    setCategoryFilter('all')
    setSearchQuery('')
    setDebouncedSearchQuery('')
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

  const toggleSelect = useCallback((id: string, isSelected: boolean) => {
    setSelectedIds((prev) => {
      const next = new Set(prev)
      if (isSelected) next.add(id)
      else next.delete(id)
      return next
    })
  }, [])

  const selectAll = useCallback(() => {
    setSelectedIds((prev) => {
      if (prev.size === filtered.length) return new Set()
      return new Set(filtered.map((tx) => tx.id))
    })
  }, [filtered])

  const handleRowDelete = useCallback(
    async (tx: Transaction): Promise<boolean> => {
      const label =
        tx.payee?.trim() ||
        (tx.categoryId ? categoryMap.get(tx.categoryId)?.name : undefined) ||
        t(`transaction.${tx.type}`, tx.type)
      const txCurr = accountMap.get(tx.accountId)?.currency ?? baseCurrency
      const amountStr = minorToDecimalString(tx.amountMinor, txCurr)

      const confirmed = await confirmDialog({
        title: t('transactions.delete', 'Delete transaction'),
        message: t('transactions.deleteConfirmItem', {
          title: label,
          currency: txCurr,
          amount: amountStr,
          date: tx.occurredOn,
          defaultValue: `Delete "${label}" (${txCurr} ${amountStr}) on ${tx.occurredOn}?`,
        }),
        confirmLabel: t('common.delete', 'Delete'),
        variant: 'danger',
      })
      if (!confirmed) return false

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
      return true
    },
    [accountMap, categoryMap, baseCurrency, showToast, t],
  )

  const handleRowDuplicate = useCallback(
    async (tx: Transaction) => {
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
    },
    [navigate, showToast, t],
  )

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

  const handleRefresh = async () => {
    const { syncEngine } = await import('../../sync/services/syncEngine')
    await syncEngine.triggerSync(true)
  }

  const refreshBookmarks = () => setBookmarks(loadBookmarks(user?.id))
  const handleRemoveBookmark = async (id: string) => {
    const target = bookmarks.find((b) => b.id === id)
    const confirmed = await confirmDialog({
      title: t('transactions.deleteBookmarkTitle', 'Delete Saved Template'),
      message: t('transactions.deleteBookmarkConfirm', {
        label: target?.label ?? t('transactions.bookmark', 'template'),
        defaultValue: `Delete saved template "${target?.label ?? 'template'}"?`,
      }),
      confirmLabel: t('common.delete', 'Delete'),
      variant: 'danger',
    })
    if (!confirmed) return
    setBookmarks(removeBookmark(id, user?.id))
  }

  return {
    navigate,
    baseCurrency,
    locale,
    searchQuery,
    setSearchQuery,
    typeFilter,
    setTypeFilter,
    accountFilter,
    setAccountFilter,
    categoryFilter,
    setCategoryFilter,
    dateFrom,
    setDateFrom,
    dateTo,
    setDateTo,
    isFilterModalOpen,
    setIsFilterModalOpen,
    listContainerRef,
    todayStr,
    activeView,
    isYearlyView,
    monthCursor,
    summaryScope,
    setSummaryScope,
    bookmarks,
    refreshBookmarks,
    handleRemoveBookmark,
    isSearchVisible,
    setIsSearchVisible,
    isSelectMode,
    setIsSelectMode,
    selectedIds,
    setSelectedIds,
    isBulkEditOpen,
    setIsBulkEditOpen,
    isDuplicateScannerOpen,
    setIsDuplicateScannerOpen,
    accounts,
    allTransactions,
    isLoading,
    uniqueCategories,
    accountMap,
    categoryMap,
    receiptTxIds,
    availableYears,
    filtered,
    groupedByDay,
    activeYear,
    headerSummary,
    railChartData,
    formatDayParts,
    monthCursorLabel,
    applyMonthFilter,
    stepMonthFilter,
    monthlyRollups,
    hasActiveFilters,
    activeFilterCount,
    hasOlderTransactions,
    dailyWindowFrom,
    loadOlderMonth,
    monthJumpTargets,
    jumpToMonthGroup,
    groupVirtualizer,
    virtualGroups,
    paddingTop,
    paddingBottom,
    clearAllFilters,
    applyDatePreset,
    toggleSelect,
    selectAll,
    handleRowDelete,
    handleRowDuplicate,
    handleBulkDelete,
    handleExportCSV,
    handleRefresh,
  }
}
