import React, { useState, useRef, useEffect } from 'react'
import { useNavigate } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import {
  Bookmark,
  ChevronLeft,
  ChevronRight,
  Download,
  Plus,
  Search,
  SlidersHorizontal,
  Trash2,
} from 'lucide-react'
import { Amount, Button, Card } from '../../../ui'
import { ActivityViewTabs } from './ActivityViewTabs'
import { formatMoney } from '../../../lib/money'
import { type TransactionBookmark } from '../lib/bookmarks'

const MONTHS_SHORT = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']

export interface DailyHeaderProps {
  monthCursor: string
  monthCursorLabel: string
  dateFrom: string
  dateTo: string
  onStepMonth: (dir: -1 | 1) => void
  onSelectMonth: (ym: string) => void
  onClearMonth: () => void
  isSearchVisible: boolean
  searchQuery: string
  onToggleSearch: () => void
  hasActiveFilters: boolean
  onOpenFilterModal: () => void
  bookmarks: TransactionBookmark[]
  onRefreshBookmarks: () => void
  onRemoveBookmark: (id: string) => void
  isSelectMode: boolean
  onToggleSelectMode: () => void
  hasTransactions: boolean
  onExportCSV: () => void
  incomeMinor: number
  expenseMinor: number
  netMinor: number
  summaryLabel?: string | undefined
  summaryScope?: 'month' | 'day' | undefined
  onToggleSummaryScope?: (() => void) | undefined
  isYearlyView?: boolean | undefined
  baseCurrency: string
  locale: string
}

export function DailyHeader({
  monthCursor,
  monthCursorLabel,
  dateFrom,
  dateTo,
  onStepMonth,
  onSelectMonth,
  onClearMonth,
  isSearchVisible,
  searchQuery,
  onToggleSearch,
  hasActiveFilters,
  onOpenFilterModal,
  bookmarks,
  onRefreshBookmarks,
  onRemoveBookmark,
  isSelectMode,
  onToggleSelectMode,
  hasTransactions,
  onExportCSV,
  incomeMinor,
  expenseMinor,
  netMinor,
  summaryLabel,
  summaryScope,
  onToggleSummaryScope,
  isYearlyView = false,
  baseCurrency,
  locale,
}: DailyHeaderProps) {
  const { t } = useTranslation()
  const navigate = useNavigate()
  const [isMonthPickerOpen, setIsMonthPickerOpen] = useState(false)
  const [isBookmarksOpen, setIsBookmarksOpen] = useState(false)
  const [pickerYear, setPickerYear] = useState(() => Number(monthCursor.split('-')[0]) || 2026)
  const pickerRef = useRef<HTMLDivElement>(null)
  const bookmarksRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    const y = Number(monthCursor.split('-')[0])
    if (y) setPickerYear(y)
  }, [monthCursor])

  useEffect(() => {
    function handleOutside(e: MouseEvent) {
      if (pickerRef.current && !pickerRef.current.contains(e.target as Node)) {
        setIsMonthPickerOpen(false)
      }
      if (bookmarksRef.current && !bookmarksRef.current.contains(e.target as Node)) {
        setIsBookmarksOpen(false)
      }
    }
    document.addEventListener('mousedown', handleOutside)
    return () => document.removeEventListener('mousedown', handleOutside)
  }, [])

  const isMonthFiltered = Boolean(dateFrom && dateTo && dateFrom.startsWith(monthCursor))

  return (
    <div
      data-testid="daily-sticky-header"
      className="sticky top-0 z-20 -mx-3 sm:-mx-5 lg:-mx-7 px-3 sm:px-5 lg:px-7 pt-2 pb-2.5 bg-surface/95 backdrop-blur-md border-b border-border/70 space-y-2"
    >
      <h1 className="sr-only">{t('transactions.title', 'Transactions')}</h1>
      {/* Row 1: Month/Year Jump Switcher + Search, Filter, Bookmarks, Actions */}
      <div className="flex items-center justify-between gap-2 flex-wrap">
        <div className="relative" ref={pickerRef}>
          <div className="flex items-center gap-0.5 bg-surface-elevated border border-border rounded-lg p-0.5">
            <button
              type="button"
              onClick={() => onStepMonth(-1)}
              className="p-1.5 rounded text-text-muted hover:text-text hover:bg-surface-overlay"
              aria-label={t('common.previousMonth', 'Previous month')}
            >
              <ChevronLeft size={15} />
            </button>
            <button
              type="button"
              onClick={() => setIsMonthPickerOpen((v) => !v)}
              aria-expanded={isMonthPickerOpen}
              className="px-2.5 py-1 text-xs sm:text-sm font-bold text-text hover:text-primary flex items-center gap-1 whitespace-nowrap"
              title={
                isYearlyView
                  ? t('transactions.jumpYear', 'Select year')
                  : t('transactions.jumpMonthYear', 'Jump to month / year')
              }
            >
              <span>{isYearlyView ? monthCursor.slice(0, 4) : monthCursorLabel}</span>
              {isMonthFiltered && (
                <span className="w-1.5 h-1.5 rounded-full bg-primary inline-block" />
              )}
            </button>
            <button
              type="button"
              onClick={() => onStepMonth(1)}
              className="p-1.5 rounded text-text-muted hover:text-text hover:bg-surface-overlay"
              aria-label={t('common.nextMonth', 'Next month')}
            >
              <ChevronRight size={15} />
            </button>
          </div>

          {isMonthPickerOpen && (
            <div className="absolute left-0 top-10 z-50 w-64 rounded-xl border border-border bg-surface-elevated p-3 shadow-xl space-y-2.5">
              <div className="flex items-center justify-between">
                <button
                  type="button"
                  onClick={() => setPickerYear((y) => y - 1)}
                  className="p-1 rounded-md text-text-muted hover:text-text hover:bg-surface-overlay"
                  aria-label="Previous year"
                >
                  <ChevronLeft size={14} />
                </button>
                <span className="text-xs font-extrabold text-text tabular-nums">{pickerYear}</span>
                <button
                  type="button"
                  onClick={() => setPickerYear((y) => y + 1)}
                  className="p-1 rounded-md text-text-muted hover:text-text hover:bg-surface-overlay"
                  aria-label="Next year"
                >
                  <ChevronRight size={14} />
                </button>
              </div>
              <div className="grid grid-cols-4 gap-1">
                {MONTHS_SHORT.map((mLabel, idx) => {
                  const ym = `${pickerYear}-${String(idx + 1).padStart(2, '0')}`
                  const isCurrent = ym === monthCursor && isMonthFiltered
                  return (
                    <button
                      key={ym}
                      type="button"
                      onClick={() => {
                        onSelectMonth(ym)
                        setIsMonthPickerOpen(false)
                      }}
                      className={`py-1.5 rounded-lg text-[11px] font-semibold transition-colors ${
                        isCurrent
                          ? 'bg-primary text-primary-foreground'
                          : 'text-text hover:bg-surface-overlay'
                      }`}
                    >
                      {mLabel}
                    </button>
                  )
                })}
              </div>
              <div className="pt-1.5 border-t border-border/60 flex items-center justify-between gap-2">
                <button
                  type="button"
                  onClick={() => {
                    onClearMonth()
                    setIsMonthPickerOpen(false)
                  }}
                  className="text-[11px] font-semibold text-text-muted hover:text-text"
                >
                  {t('transactions.allDates', 'All Dates')}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    const now = new Date()
                    const ym = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`
                    onSelectMonth(ym)
                    setIsMonthPickerOpen(false)
                  }}
                  className="text-[11px] font-semibold text-primary hover:underline"
                >
                  {t('reports.thisMonth', 'This Month')}
                </button>
              </div>
            </div>
          )}
        </div>

        <div className="flex items-center gap-1.5">
          <Button
            variant={isSearchVisible || searchQuery ? 'secondary' : 'outline'}
            size="sm"
            onClick={onToggleSearch}
            aria-label={t('common.search', 'Search')}
            className="h-8 px-2.5"
          >
            <Search size={14} />
          </Button>
          <Button
            variant={hasActiveFilters ? 'primary' : 'outline'}
            size="sm"
            onClick={onOpenFilterModal}
            aria-label={t('transactions.filter', 'Filters')}
            className="h-8 px-2.5"
          >
            <SlidersHorizontal size={14} />
          </Button>

          <div className="relative" ref={bookmarksRef}>
            <Button
              variant={isBookmarksOpen ? 'secondary' : 'outline'}
              size="sm"
              onClick={() => {
                onRefreshBookmarks()
                setIsBookmarksOpen((v) => !v)
              }}
              title={t('transactions.bookmarks', 'Bookmarks')}
              aria-label={t('transactions.bookmarks', 'Bookmarks')}
              className="h-8 px-2.5"
            >
              <Bookmark
                size={14}
                className={bookmarks.length > 0 ? 'text-amber-500 fill-amber-500/20' : ''}
              />
            </Button>
            {isBookmarksOpen && (
              <div className="absolute right-0 top-10 z-50 w-64 rounded-xl border border-border bg-surface-elevated p-2 shadow-xl">
                <div className="px-2 py-1 text-[11px] font-semibold uppercase tracking-wider text-text-muted">
                  {t('transactions.bookmarks', 'Bookmarks')}
                </div>
                {bookmarks.length === 0 ? (
                  <p className="px-2 py-3 text-center text-xs text-text-muted">
                    {t('transactions.noBookmarks', 'No saved templates yet')}
                  </p>
                ) : (
                  <div className="mt-1 max-h-52 space-y-1 overflow-y-auto">
                    {bookmarks.map((bm) => (
                      <div
                        key={bm.id}
                        className="flex items-center justify-between gap-1 rounded-lg px-2 py-1.5 hover:bg-surface-overlay"
                      >
                        <button
                          type="button"
                          onClick={() => {
                            setIsBookmarksOpen(false)
                            navigate(`/transactions/new?type=${bm.type}`)
                          }}
                          className="min-w-0 flex-1 text-left"
                        >
                          <div className="truncate text-xs font-semibold text-text">{bm.label}</div>
                          <div className="text-[10px] capitalize text-text-muted">
                            {bm.type} ·{' '}
                            {bm.amountMinor > 0
                              ? formatMoney(bm.amountMinor, baseCurrency, locale)
                              : '--'}
                          </div>
                        </button>
                        <button
                          type="button"
                          onClick={() => onRemoveBookmark(bm.id)}
                          className="p-1 text-text-muted hover:text-danger"
                          aria-label={t('common.delete', 'Delete')}
                        >
                          <Trash2 size={12} />
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}
          </div>

          {hasTransactions && (
            <>
              <Button
                variant={isSelectMode ? 'secondary' : 'outline'}
                size="sm"
                onClick={onToggleSelectMode}
                className="h-8 text-xs px-2.5 hidden sm:inline-flex"
              >
                {isSelectMode ? t('common.done', 'Done') : t('common.select', 'Select')}
              </Button>
              <Button
                variant="outline"
                size="sm"
                onClick={onExportCSV}
                title={t('transactions.exportCSV', 'Export CSV')}
                aria-label={t('transactions.exportCSV', 'Export CSV')}
                className="h-8 px-2.5 hidden sm:inline-flex"
              >
                <Download size={14} />
              </Button>
            </>
          )}

          <Button
            variant="primary"
            size="sm"
            leftIcon={<Plus size={15} />}
            onClick={() => navigate('/transactions/new')}
            className="h-8 px-2.5 text-xs"
          >
            <span className="hidden sm:inline">{t('transactions.addTransaction', 'Add')}</span>
          </Button>
        </div>
      </div>

      {/* Row 2: Daily | Calendar | Monthly | Total Sub-View Tabs */}
      <div className="flex items-center justify-between gap-2 overflow-x-auto no-scrollbar">
        <ActivityViewTabs />
        {hasTransactions && (
          <button
            type="button"
            onClick={onToggleSelectMode}
            className="sm:hidden text-[11px] font-semibold text-text-muted hover:text-text px-2 py-1 rounded-md border border-border bg-surface-elevated shrink-0"
          >
            {isSelectMode ? t('common.done', 'Done') : t('common.select', 'Select')}
          </button>
        )}
      </div>

      {/* Row 3: Context-Scoped 3-Column Summary Strip (Income | Expenses | Total) */}
      <Card className="p-0 overflow-hidden">
        {summaryLabel && (
          <div className="flex items-center justify-between px-3 py-1 bg-surface-elevated/60 border-b border-border/50 text-[10px]">
            <span className="font-semibold uppercase tracking-wider text-text-muted">
              {summaryLabel}
            </span>
            {onToggleSummaryScope && (
              <button
                type="button"
                onClick={onToggleSummaryScope}
                className="font-semibold text-primary hover:underline"
              >
                {summaryScope === 'day'
                  ? t('transactions.showMonthTotals', 'Switch to Month')
                  : t('transactions.showTodayTotals', 'Switch to Today')}
              </button>
            )}
          </div>
        )}
        <div className="grid grid-cols-3 divide-x divide-border/60 text-center">
          <div className="px-2 py-1.5 sm:px-4">
            <span className="text-[10px] font-medium text-text-muted block">
              {t('reports.income', 'Income')}
            </span>
            <Amount
              minor={incomeMinor}
              currency={baseCurrency}
              tone="neutral"
              showSign={false}
              className="text-xs sm:text-sm font-bold text-blue-500 block mt-0.5 tabular-nums"
            />
          </div>
          <div className="px-2 py-1.5 sm:px-4">
            <span className="text-[10px] font-medium text-text-muted block">
              {t('reports.expenses', 'Expenses')}
            </span>
            <Amount
              minor={expenseMinor}
              currency={baseCurrency}
              tone="neutral"
              showSign={false}
              className="text-xs sm:text-sm font-bold text-rose-500 block mt-0.5 tabular-nums"
            />
          </div>
          <div className="px-2 py-1.5 sm:px-4">
            <span className="text-[10px] font-medium text-text-muted block">
              {t('accounts.totalShort', 'Total')}
            </span>
            <Amount
              minor={netMinor}
              currency={baseCurrency}
              tone={netMinor < 0 ? 'expense' : 'neutral'}
              showSign={true}
              className="text-xs sm:text-sm font-extrabold text-text block mt-0.5 tabular-nums"
            />
          </div>
        </div>
      </Card>
    </div>
  )
}
