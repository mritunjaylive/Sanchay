import React, { useState, useMemo, useRef, useLayoutEffect } from 'react'
import { useVirtualizer } from '@tanstack/react-virtual'
import { useNavigate } from 'react-router-dom'
import { useLiveQuery } from 'dexie-react-hooks'
import { useTranslation } from 'react-i18next'
import { db } from '../../../db/db'
import { transactionRepo } from '../../../db/repositories/transactionRepo'
import { useSettingsStore } from '../../settings/stores/settingsStore'
import { useAuthStore } from '../../auth/stores/authStore'
import { useToastStore } from '../../../ui/Toast'
import { todayLocal } from '../../../domain/dates'
import { minorToDecimalString } from '../../../lib/money'
import { formatDayLabel } from '../../../lib/formatDayLabel'
import {
  Page,
  PageHeader,
  Card,
  Button,
  Input,
  Chip,
  Amount,
  EmptyState,
  Modal,
  Select,
  SkeletonCard,
  SkeletonRow,
  PullToRefresh,
} from '../../../ui'
import { TransactionRow } from '../components/TransactionRow'
import { ActivityViewTabs } from '../components/ActivityViewTabs'
import {
  Plus,
  Search,
  SlidersHorizontal,
  Trash2,
  Download,
  CheckSquare,
  Square,
  Receipt,
  X,
} from 'lucide-react'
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
  const user = useAuthStore((s) => s.session?.user)
  const { baseCurrency, locale } = useSettingsStore()
  const showToast = useToastStore((s) => s.showToast)

  // Search & Filter state
  const [searchQuery, setSearchQuery] = useState('')
  const [typeFilter, setTypeFilter] = useState<string>('all')
  const [accountFilter, setAccountFilter] = useState<string>('all')
  const [categoryFilter, setCategoryFilter] = useState<string>('all')
  const [isFilterModalOpen, setIsFilterModalOpen] = useState(false)
  const listContainerRef = useRef<HTMLDivElement>(null)
  const [scrollMargin, setScrollMargin] = useState(0)

  // Multi-select bulk state
  const [isSelectMode, setIsSelectMode] = useState(false)
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set())

  const todayStr = useMemo(() => todayLocal(), [])

  // Reactive DB queries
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

  // Deduplicated categories for filter dropdown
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

  // Lookup maps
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

  // Filtered transactions
  const filtered = useMemo(() => {
    if (!transactions) return []

    return transactions.filter((tx) => {
      // Type filter
      if (typeFilter !== 'all' && tx.type !== typeFilter) return false

      // Account filter
      if (
        accountFilter !== 'all' &&
        tx.accountId !== accountFilter &&
        tx.toAccountId !== accountFilter
      ) {
        return false
      }

      // Category filter
      if (categoryFilter !== 'all' && tx.categoryId !== categoryFilter) return false

      // Text search
      if (searchQuery.trim()) {
        const query = searchQuery.trim().toLowerCase()
        const payeeMatch = tx.payee?.toLowerCase().includes(query) ?? false
        const noteMatch = tx.note?.toLowerCase().includes(query) ?? false
        const catName = categoryMap.get(tx.categoryId ?? '')?.name.toLowerCase() ?? ''
        const catMatch = catName.includes(query)
        if (!payeeMatch && !noteMatch && !catMatch) return false
      }

      return true
    })
  }, [transactions, typeFilter, accountFilter, categoryFilter, searchQuery, categoryMap])

  // Group by day with daily totals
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

  // Filtered totals for desktop summary panel
  const filteredSummary = useMemo(() => {
    let incomeMinor = 0
    let expenseMinor = 0
    for (const group of groupedByDay) {
      incomeMinor += group.dayIncomeMinor
      expenseMinor += group.dayExpenseMinor
    }
    return {
      incomeMinor,
      expenseMinor,
      netMinor: incomeMinor - expenseMinor,
    }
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

  // Active filters check
  const hasActiveFilters =
    typeFilter !== 'all' || accountFilter !== 'all' || categoryFilter !== 'all' || searchQuery !== ''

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
  }

  // Multi-select handlers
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

    if (
      window.confirm(
        t('transactions.bulkDeleteConfirm', {
          count: idsToDelete.length,
          defaultValue: `Delete ${idsToDelete.length} transactions?`,
        }),
      )
    ) {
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

  // Export filtered list to CSV (spec F-058)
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
      <Page width="wide" className="space-y-4">
      {/* Header */}
      <PageHeader
        title={t('transactions.title', 'Transactions')}
        subtitle={`${filtered.length} ${t('transactions.records', 'records')}`}
        actions={
          <div className="flex items-center gap-2 flex-wrap">
            <ActivityViewTabs />
            {filtered.length > 0 && (
              <>
                <Button
                  variant={isSelectMode ? 'secondary' : 'outline'}
                  size="sm"
                  onClick={() => {
                    setIsSelectMode(!isSelectMode)
                    setSelectedIds(new Set())
                  }}
                >
                  {isSelectMode ? t('common.done', 'Done') : t('common.select', 'Select')}
                </Button>
                <Button
                  variant="outline"
                  size="sm"
                  onClick={handleExportCSV}
                  title={t('transactions.exportCSV', 'Export CSV')}
                >
                  <Download size={15} />
                </Button>
              </>
            )}
            <Button
              variant="primary"
              size="sm"
              leftIcon={<Plus size={15} />}
              onClick={() => navigate('/transactions/new')}
            >
              {t('transactions.addTransaction', 'Add')}
            </Button>
          </div>
        }
      />

      <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-start">
        <div className="xl:col-span-9 space-y-4">
          {/* Sticky Search & Filter Bar */}
          <div className="sticky top-0 z-10 bg-surface/95 backdrop-blur-md pt-1 pb-2 space-y-2">
            <div className="flex items-center gap-2">
              <Input
                placeholder={t('transactions.searchPlaceholder', 'Search payee, note, category…')}
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                leftIcon={<Search size={15} />}
                className="h-9 text-sm"
              />
              <Button
                variant={hasActiveFilters ? 'primary' : 'outline'}
                size="sm"
                onClick={() => setIsFilterModalOpen(true)}
                leftIcon={<SlidersHorizontal size={14} />}
                className="shrink-0 h-9 px-3"
              >
                <span className="hidden sm:inline">{t('transactions.filter', 'Filters')}</span>
              </Button>
            </div>

            {/* Filter Chips Pill Row */}
            {hasActiveFilters && (
              <div className="flex items-center gap-2 overflow-x-auto no-scrollbar py-0.5">
                {typeFilter !== 'all' && (
                  <Chip
                    label={`Type: ${typeFilter}`}
                    selected={true}
                    onRemove={() => setTypeFilter('all')}
                  />
                )}

                {accountFilter !== 'all' && (
                  <Chip
                    label={`Account: ${accountMap.get(accountFilter)?.name || accountFilter}`}
                    selected={true}
                    onRemove={() => setAccountFilter('all')}
                  />
                )}

                {categoryFilter !== 'all' && (
                  <Chip
                    label={`Category: ${categoryMap.get(categoryFilter)?.name || categoryFilter}`}
                    selected={true}
                    onRemove={() => setCategoryFilter('all')}
                  />
                )}

                {searchQuery.trim() !== '' && (
                  <Chip
                    label={`Search: "${searchQuery}"`}
                    selected={true}
                    onRemove={() => setSearchQuery('')}
                  />
                )}

                <button
                  type="button"
                  onClick={clearAllFilters}
                  className="text-xs text-text-muted hover:text-danger font-medium px-2 py-1 rounded-lg transition-colors shrink-0"
                >
                  {t('transactions.clearAll', 'Clear all')}
                </button>
              </div>
            )}
          </div>

          {/* Bulk actions banner */}
          {isSelectMode && (
            <div className="sticky top-[4rem] z-20 p-3 bg-primary/10 border border-primary/25 backdrop-blur-md rounded-xl flex items-center justify-between text-sm animate-in fade-in duration-150">
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={selectAll}
                  className="text-text font-medium flex items-center gap-1.5 hover:underline focus:outline-none"
                >
                  {selectedIds.size === filtered.length ? (
                    <CheckSquare size={17} className="text-primary" />
                  ) : (
                    <Square size={17} className="text-text-muted" />
                  )}
                  <span>
                    {t('transactions.selectedCount', {
                      count: selectedIds.size,
                      defaultValue: `${selectedIds.size} selected`,
                    })}
                  </span>
                </button>
              </div>
              <div className="flex items-center gap-2">
                <Button
                  variant="danger"
                  size="sm"
                  leftIcon={<Trash2 size={14} />}
                  disabled={selectedIds.size === 0}
                  onClick={handleBulkDelete}
                >
                  {t('common.delete', 'Delete')}
                </Button>
              </div>
            </div>
          )}

          {/* Grouped Transaction List */}
          {groupedByDay.length === 0 ? (
            <EmptyState
              icon={<Receipt size={28} />}
              title={
                hasActiveFilters
                  ? t('transactions.noMatches', 'No matching transactions')
                  : t('transactions.noTransactions', 'No transactions yet')
              }
              description={
                hasActiveFilters
                  ? t('transactions.tryAdjustingFilters', 'Try adjusting your search query or active filters.')
                  : t(
                      'transactions.noTransactionsDesc',
                      'Start tracking your spending and income by recording your first transaction.',
                    )
              }
              actionLabel={hasActiveFilters ? t('transactions.clearAll', 'Clear all') : t('transactions.addTransaction', 'Add Transaction')}
              onAction={hasActiveFilters ? clearAllFilters : () => navigate('/transactions/new')}
              className="py-16"
            />
          ) : (
            <div ref={listContainerRef} className="relative">
              {/* Sticky current-day summary header when scrolled inside #main-content */}
              {activeStickyGroup && (
                <div className="sticky top-[3.75rem] z-10 px-4 py-1.5 mb-1 rounded-lg bg-surface-elevated/95 backdrop-blur-md border border-border flex items-center justify-between text-xs pointer-events-none">
                  <span className="font-bold text-text">
                    {formatDayLabel(activeStickyGroup.date, locale)}
                  </span>
                  <div className="flex items-center gap-3 font-semibold">
                    {activeStickyGroup.dayIncomeMinor > 0 && (
                      <Amount
                        minor={activeStickyGroup.dayIncomeMinor}
                        currency={baseCurrency}
                        tone="income"
                        showSign={true}
                        className="text-xs font-bold"
                      />
                    )}
                    {activeStickyGroup.dayExpenseMinor > 0 && (
                      <Amount
                        minor={activeStickyGroup.dayExpenseMinor}
                        currency={baseCurrency}
                        tone="expense"
                        showSign={true}
                        className="text-xs font-bold text-text"
                      />
                    )}
                  </div>
                </div>
              )}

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
                      {item.kind === 'header' ? (
                        <div
                          className={
                            item.isFirstGroup
                              ? 'flex items-center justify-between px-4 py-2 bg-surface-elevated border border-border rounded-t-xl text-xs'
                              : 'mt-3 flex items-center justify-between px-4 py-2 bg-surface-elevated border border-border rounded-t-xl text-xs'
                          }
                        >
                          <span className="font-semibold text-text">
                            {formatDayLabel(item.date, locale)}
                          </span>
                          <div className="flex items-center gap-3 font-semibold">
                            {item.dayIncomeMinor > 0 && (
                              <Amount
                                minor={item.dayIncomeMinor}
                                currency={baseCurrency}
                                tone="income"
                                showSign={true}
                                className="text-xs font-bold"
                              />
                            )}
                            {item.dayExpenseMinor > 0 && (
                              <Amount
                                minor={item.dayExpenseMinor}
                                currency={baseCurrency}
                                tone="expense"
                                showSign={true}
                                className="text-xs font-bold text-text"
                              />
                            )}
                          </div>
                        </div>
                      ) : (
                        <div
                          className={
                            item.isLastInGroup
                              ? 'bg-surface-elevated border-x border-b border-border rounded-b-xl px-1 pb-1'
                              : 'bg-surface-elevated border-x border-b border-border/50 px-1'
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
        <aside className="hidden xl:block xl:col-span-3 space-y-4 sticky top-4">
          <Card className="p-4 space-y-3">
            <div className="flex items-center justify-between pb-2 border-b border-border/60">
              <span className="text-xs font-semibold uppercase tracking-wider text-text-muted">
                {t('transactions.summary', 'Filtered Summary')}
              </span>
              <span className="text-[11px] font-mono text-text-muted">
                {filtered.length} tx
              </span>
            </div>

            <div className="space-y-2 text-xs">
              <div className="flex items-center justify-between">
                <span className="text-text-muted">{t('reports.income', 'Inflow')}</span>
                <Amount
                  minor={filteredSummary.incomeMinor}
                  currency={baseCurrency}
                  tone="income"
                  showSign={true}
                  className="font-bold"
                />
              </div>
              <div className="flex items-center justify-between">
                <span className="text-text-muted">{t('reports.expenses', 'Outflow')}</span>
                <Amount
                  minor={filteredSummary.expenseMinor}
                  currency={baseCurrency}
                  tone="neutral"
                  showSign={false}
                  className="font-bold"
                />
              </div>
              <div className="pt-2 border-t border-border/60 flex items-center justify-between">
                <span className="font-semibold text-text">{t('reports.net', 'Net')}</span>
                <Amount
                  minor={filteredSummary.netMinor}
                  currency={baseCurrency}
                  tone={filteredSummary.netMinor >= 0 ? 'income' : 'danger'}
                  showSign={true}
                  className="font-bold text-sm"
                />
              </div>
            </div>
          </Card>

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
