import React, { useState, useRef, useEffect } from 'react'
import { useNavigate } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import {
  Bookmark,
  CheckSquare,
  ChevronLeft,
  ChevronRight,
  Download,
  Plus,
  Search,
  SlidersHorizontal,
  Trash2,
} from 'lucide-react'
import { Amount, Button, Card, useScrollDirection } from '../../../ui'
import { ActivityViewTabs } from './ActivityViewTabs'
import { cn } from '../../../lib/cn'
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
  const { isHidden } = useScrollDirection('main-content')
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
      className={cn(
        'sticky top-0 z-20 -mx-4 sm:-mx-5 lg:-mx-7 px-4 sm:px-5 lg:px-7 pt-2 pb-2.5 bg-surface/95 backdrop-blur-md border-b border-border/70 space-y-2 transition-transform duration-200 motion-reduce:transition-none will-change-transform',
        isHidden
          ? '-translate-y-full pointer-events-none md:translate-y-0 md:pointer-events-auto'
          : 'translate-y-0',
      )}
    >
      <h1 className="sr-only">{t('transactions.title', 'Transactions')}</h1>
      {/* Row 1: Month/Year Jump Switcher + Search, Filter, Bookmarks, Select */}
      <div className="flex items-center justify-between gap-1.5 sm:gap-2">
        <div className="relative shrink-0" ref={pickerRef}>
          <div className="flex items-center min-h-[40px] bg-surface-elevated border border-border rounded-xl p-0.5">
            <button
              type="button"
              onClick={() => onStepMonth(-1)}
              className="w-8 h-8 sm:w-9 sm:h-9 flex items-center justify-center rounded-lg text-text-muted hover:text-text hover:bg-surface-overlay active:scale-95 transition-transform"
              aria-label={t('common.previousMonth', 'Previous month')}
            >
              <ChevronLeft size={17} />
            </button>
            <button
              type="button"
              onClick={() => setIsMonthPickerOpen((v) => !v)}
              aria-expanded={isMonthPickerOpen}
              className="px-1.5 sm:px-2.5 min-h-[36px] text-sm sm:text-base font-bold text-text hover:text-primary flex items-center gap-1 whitespace-nowrap"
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
              className="w-8 h-8 sm:w-9 sm:h-9 flex items-center justify-center rounded-lg text-text-muted hover:text-text hover:bg-surface-overlay active:scale-95 transition-transform"
              aria-label={t('common.nextMonth', 'Next month')}
            >
              <ChevronRight size={17} />
            </button>
          </div>

          {isMonthPickerOpen && (
            <div className="absolute left-0 top-12 z-50 w-64 rounded-xl border border-border bg-surface-elevated p-3 shadow-xl space-y-2.5">
              <div className="flex items-center justify-between">
                <button
                  type="button"
                  onClick={() => setPickerYear((y) => y - 1)}
                  className="p-1.5 rounded-md text-text-muted hover:text-text hover:bg-surface-overlay"
                  aria-label="Previous year"
                >
                  <ChevronLeft size={16} />
                </button>
                <span className="text-sm font-extrabold text-text tabular-nums">{pickerYear}</span>
                <button
                  type="button"
                  onClick={() => setPickerYear((y) => y + 1)}
                  className="p-1.5 rounded-md text-text-muted hover:text-text hover:bg-surface-overlay"
                  aria-label="Next year"
                >
                  <ChevronRight size={16} />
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
                      className={`py-2 rounded-lg text-xs font-semibold transition-colors ${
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
                  className="text-xs font-semibold text-text-muted hover:text-text py-1"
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
                  className="text-xs font-semibold text-primary hover:underline py-1"
                >
                  {t('reports.thisMonth', 'This Month')}
                </button>
              </div>
            </div>
          )}
        </div>

        <div className="flex items-center gap-1 sm:gap-1.5 shrink-0">
          <Button
            variant={isSearchVisible || searchQuery ? 'secondary' : 'outline'}
            size="sm"
            onClick={onToggleSearch}
            aria-label={t('common.search', 'Search')}
            className="w-8 h-8 sm:w-auto sm:h-9 p-0 sm:px-2.5"
          >
            <Search size={15} />
          </Button>
          <Button
            variant={hasActiveFilters ? 'primary' : 'outline'}
            size="sm"
            onClick={onOpenFilterModal}
            aria-label={t('transactions.filter', 'Filters')}
            className="w-8 h-8 sm:w-auto sm:h-9 p-0 sm:px-2.5"
          >
            <SlidersHorizontal size={15} />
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
              className="w-8 h-8 sm:w-auto sm:h-9 p-0 sm:px-2.5"
            >
              <Bookmark
                size={15}
                className={bookmarks.length > 0 ? 'text-amber-500 fill-amber-500/20' : ''}
              />
            </Button>
            {isBookmarksOpen && (
              <div className="absolute right-0 top-11 z-50 w-64 rounded-xl border border-border bg-surface-elevated p-2 shadow-xl">
                <div className="px-2 py-1 text-xs font-semibold uppercase tracking-wider text-text-muted">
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
                          <div className="truncate text-sm font-semibold text-text">{bm.label}</div>
                          <div className="text-xs capitalize text-text-muted">
                            {bm.type} ·{' '}
                            {bm.amountMinor > 0
                              ? formatMoney(bm.amountMinor, baseCurrency, locale)
                              : '--'}
                          </div>
                        </button>
                        <button
                          type="button"
                          onClick={() => onRemoveBookmark(bm.id)}
                          className="p-1.5 text-text-muted hover:text-danger"
                          aria-label={t('common.delete', 'Delete')}
                        >
                          <Trash2 size={14} />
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
                aria-label={isSelectMode ? t('common.done', 'Done') : t('common.select', 'Select')}
                title={isSelectMode ? t('common.done', 'Done') : t('common.select', 'Select')}
                className="w-8 h-8 p-0 md:hidden"
              >
                <CheckSquare size={15} />
              </Button>
              <Button
                variant={isSelectMode ? 'secondary' : 'outline'}
                size="sm"
                onClick={onToggleSelectMode}
                className="h-9 text-xs px-2.5 hidden md:inline-flex"
              >
                {isSelectMode ? t('common.done', 'Done') : t('common.select', 'Select')}
              </Button>
              <Button
                variant="outline"
                size="sm"
                onClick={onExportCSV}
                title={t('transactions.exportCSV', 'Export CSV')}
                aria-label={t('transactions.exportCSV', 'Export CSV')}
                className="h-9 px-2.5 hidden md:inline-flex"
              >
                <Download size={15} />
              </Button>
            </>
          )}

          <Button
            variant="primary"
            size="sm"
            leftIcon={<Plus size={16} />}
            onClick={() => navigate('/transactions/new')}
            className="h-9 px-2.5 text-xs hidden md:inline-flex"
          >
            <span>{t('transactions.addTransaction', 'Add')}</span>
          </Button>
        </div>
      </div>

      {/* Row 2: Daily | Calendar | Monthly | Yearly Full-Width Sub-View Tabs */}
      <ActivityViewTabs />

      {/* Row 3: Context-Scoped 3-Column Summary Strip (Income | Expenses | Total) */}
      <Card className="p-0 overflow-hidden">
        {summaryLabel && (
          <div className="flex items-center justify-between px-3.5 py-1.5 bg-surface-elevated/60 border-b border-border/50 text-xs">
            <span className="font-semibold uppercase tracking-wider text-text-muted truncate">
              {summaryLabel}
            </span>
            {onToggleSummaryScope && (
              <button
                type="button"
                onClick={onToggleSummaryScope}
                className="font-semibold text-primary hover:underline shrink-0 ml-2"
              >
                {summaryScope === 'day'
                  ? t('transactions.showMonthTotals', 'Switch to Month')
                  : t('transactions.showTodayTotals', 'Switch to Today')}
              </button>
            )}
          </div>
        )}
        <div className="grid grid-cols-3 divide-x divide-border/60 text-center">
          <div className="px-1.5 py-2 sm:px-4 min-w-0">
            <span className="text-xs font-medium text-text-muted block truncate">
              {t('reports.income', 'Income')}
            </span>
            <Amount
              minor={incomeMinor}
              currency={baseCurrency}
              tone="neutral"
              showSign={false}
              className="text-[clamp(11px,3.2vw,15px)] font-extrabold text-blue-500 block mt-0.5 tabular-nums whitespace-nowrap"
            />
          </div>
          <div className="px-1.5 py-2 sm:px-4 min-w-0">
            <span className="text-xs font-medium text-text-muted block truncate">
              {t('reports.expenses', 'Expenses')}
            </span>
            <Amount
              minor={expenseMinor}
              currency={baseCurrency}
              tone="neutral"
              showSign={false}
              className="text-[clamp(11px,3.2vw,15px)] font-extrabold text-rose-500 block mt-0.5 tabular-nums whitespace-nowrap"
            />
          </div>
          <div className="px-1.5 py-2 sm:px-4 min-w-0">
            <span className="text-xs font-medium text-text-muted block truncate">
              {t('accounts.totalShort', 'Total')}
            </span>
            <Amount
              minor={netMinor}
              currency={baseCurrency}
              tone={netMinor < 0 ? 'expense' : 'neutral'}
              showSign={true}
              className="text-[clamp(11px,3.2vw,15px)] font-extrabold text-text block mt-0.5 tabular-nums whitespace-nowrap"
            />
          </div>
        </div>
      </Card>
    </div>
  )
}
