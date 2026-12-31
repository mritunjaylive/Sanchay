import React, { useState, useRef, useEffect, useLayoutEffect } from 'react'
import { useNavigate } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import {
  Bookmark,
  CheckSquare,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Download,
  MoreVertical,
  Search,
  SlidersHorizontal,
  Sparkles,
  Trash2,
} from 'lucide-react'
import { Amount, Button, Card, Modal, useScrollDirection } from '../../../ui'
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
  activeFilterCount?: number | undefined
  onOpenFilterModal: () => void
  onOpenDuplicateScanner?: (() => void) | undefined
  bookmarks: TransactionBookmark[]
  onRefreshBookmarks: () => void
  onRemoveBookmark: (id: string) => void
  isSelectMode: boolean
  onToggleSelectMode: () => void
  hasTransactions: boolean
  onExportCSV: () => void
  recordCount?: number | undefined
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
  activeFilterCount = 0,
  onOpenFilterModal,
  onOpenDuplicateScanner,
  bookmarks,
  onRefreshBookmarks,
  onRemoveBookmark,
  isSelectMode,
  onToggleSelectMode,
  hasTransactions,
  onExportCSV,
  recordCount,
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
  const [isMoreOpen, setIsMoreOpen] = useState(false)
  const [showMobileBookmarks, setShowMobileBookmarks] = useState(false)
  const [pickerYear, setPickerYear] = useState(() => Number(monthCursor.split('-')[0]) || 2026)
  const pickerRef = useRef<HTMLDivElement>(null)
  const bookmarksRef = useRef<HTMLDivElement>(null)
  const summaryRowRef = useRef<HTMLDivElement>(null)
  const lastStackedWidthRef = useRef<number>(0)
  const [isSummaryStacked, setIsSummaryStacked] = useState(false)

  // Reset stacked fallback whenever formatted figures or scope change so single-row fit is re-evaluated cleanly
  useLayoutEffect(() => {
    setIsSummaryStacked(false)
  }, [incomeMinor, expenseMinor, netMinor, baseCurrency, locale, summaryScope])

  // Dynamically measure whether 3 equal columns fit on one row; fall back to stacked only on real overflow
  useLayoutEffect(() => {
    const row = summaryRowRef.current
    if (!row) return

    const measureFit = () => {
      if (row.clientWidth === 0) return
      const hasOverflow = Array.from(row.children).some((child) => {
        const el = child as HTMLElement
        return el.scrollWidth > el.clientWidth + 1
      })
      if (hasOverflow) {
        lastStackedWidthRef.current = row.clientWidth
        setIsSummaryStacked(true)
      }
    }

    if (!isSummaryStacked) {
      measureFit()
    }

    if (typeof ResizeObserver === 'undefined') return
    const ro = new ResizeObserver((entries) => {
      const width = entries[0]?.contentRect.width ?? row.clientWidth
      if (width === 0) return
      if (isSummaryStacked && width > lastStackedWidthRef.current + 4) {
        setIsSummaryStacked(false)
      } else if (!isSummaryStacked) {
        measureFit()
      }
    })
    ro.observe(row)
    return () => ro.disconnect()
  }, [isSummaryStacked, incomeMinor, expenseMinor, netMinor, baseCurrency, locale, summaryScope])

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
        'sticky top-0 z-20 -mx-3 sm:-mx-5 lg:-mx-7 px-3 sm:px-5 lg:px-7 pt-0.5 md:pt-2 pb-1 md:pb-2.5 glass-bar space-y-1 md:space-y-2 transition-transform duration-200 motion-reduce:transition-none will-change-transform',
        isHidden ? '-translate-y-full pointer-events-none' : 'translate-y-0',
      )}
    >
      <h1 className="sr-only">{t('transactions.title', 'Transactions')}</h1>
      {/* Row 1 on Desktop (Switcher | Tabs | Actions); non-wrapping Row 1 + Tabs Row 2 on Mobile */}
      <div className="flex flex-wrap md:flex-nowrap items-center justify-between gap-x-2 gap-y-2 md:gap-3">
        <div
          data-testid="daily-top-row"
          className="flex flex-nowrap items-center justify-between gap-1.5 w-full min-w-0 md:contents"
        >
        <div className="relative min-w-0 shrink order-1 md:shrink-0" ref={pickerRef}>
          <div className="inline-flex max-w-full items-center min-h-[44px] sm:min-h-[38px] bg-surface-elevated border border-border rounded-xl p-0.5">
            <button
              type="button"
              onClick={() => onStepMonth(-1)}
              className="w-11 h-11 sm:w-9 sm:h-9 shrink-0 flex items-center justify-center rounded-lg text-text-muted hover:text-text hover:bg-surface-overlay active:scale-95 transition-transform focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
              aria-label={t('common.previousMonth', 'Previous month')}
            >
              <ChevronLeft size={16} aria-hidden="true" />
            </button>
            <button
              type="button"
              onClick={() => setIsMonthPickerOpen((v) => !v)}
              aria-expanded={isMonthPickerOpen}
              className="min-w-0 px-1 sm:px-2 min-h-[44px] sm:min-h-[36px] text-xs sm:text-sm font-bold text-text hover:text-primary flex items-center gap-1 whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
              title={
                isYearlyView
                  ? t('transactions.jumpYear', 'Select year')
                  : t('transactions.jumpMonthYear', 'Jump to month / year')
              }
            >
              <span className="truncate">{isYearlyView ? monthCursor.slice(0, 4) : monthCursorLabel}</span>
              <ChevronDown size={13} aria-hidden="true" className="shrink-0 text-text-muted" />
              {isMonthFiltered && (
                <span aria-hidden="true" className="w-1.5 h-1.5 rounded-full bg-primary inline-block shrink-0" />
              )}
            </button>
            <button
              type="button"
              onClick={() => onStepMonth(1)}
              className="w-11 h-11 sm:w-9 sm:h-9 shrink-0 flex items-center justify-center rounded-lg text-text-muted hover:text-text hover:bg-surface-overlay active:scale-95 transition-transform focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
              aria-label={t('common.nextMonth', 'Next month')}
            >
              <ChevronRight size={16} aria-hidden="true" />
            </button>
          </div>

          {isMonthPickerOpen && (
            <div className="absolute left-0 top-12 z-50 w-64 rounded-xl border border-border bg-surface-elevated p-3 shadow-xl space-y-2.5">
              <div className="flex items-center justify-between">
                <button
                  type="button"
                  onClick={() => setPickerYear((y) => y - 1)}
                  className="min-w-[44px] min-h-[44px] flex items-center justify-center rounded-md text-text-muted hover:text-text hover:bg-surface-overlay focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
                  aria-label="Previous year"
                >
                  <ChevronLeft size={16} />
                </button>
                <span className="text-sm font-bold text-text tabular-nums">{pickerYear}</span>
                <button
                  type="button"
                  onClick={() => setPickerYear((y) => y + 1)}
                  className="min-w-[44px] min-h-[44px] flex items-center justify-center rounded-md text-text-muted hover:text-text hover:bg-surface-overlay focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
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

        <div className="order-2 md:order-3 flex flex-nowrap items-center gap-0.5 sm:gap-1.5 shrink-0">
          <Button
            variant={isSearchVisible || searchQuery ? 'secondary' : 'outline'}
            size="sm"
            onClick={onToggleSearch}
            aria-label={t('common.search', 'Search')}
            className="w-11 h-11 sm:w-auto sm:h-9 p-0 sm:px-2.5 shrink-0"
          >
            <Search size={15} aria-hidden="true" />
          </Button>
          <Button
            variant={hasActiveFilters ? 'primary' : 'outline'}
            size="sm"
            onClick={onOpenFilterModal}
            aria-label={
              activeFilterCount > 0
                ? t('transactions.filterCountAria', {
                    count: activeFilterCount,
                    defaultValue: 'Filters ({{count}} active)',
                  })
                : t('transactions.filter', 'Filters')
            }
            className="w-11 h-11 sm:w-auto sm:h-9 p-0 sm:px-2.5 shrink-0"
          >
            <SlidersHorizontal size={15} aria-hidden="true" />
            {activeFilterCount > 0 && (
              <span
                aria-hidden="true"
                data-testid="active-filter-badge"
                className="ml-1 inline-flex items-center justify-center min-w-[16px] h-4 px-1 rounded-full bg-primary-foreground/20 text-xs font-bold leading-none"
              >
                {activeFilterCount}
              </span>
            )}
          </Button>

          {/* Phone & Tablet Overflow Menu trigger (< lg) */}
          <Button
            variant="outline"
            size="sm"
            onClick={() => {
              onRefreshBookmarks()
              setShowMobileBookmarks(false)
              setIsMoreOpen(true)
            }}
            aria-label={t('transactions.moreActions', 'More actions')}
            className="w-11 h-11 sm:w-9 sm:h-9 p-0 shrink-0 lg:hidden"
          >
            <MoreVertical size={15} aria-hidden="true" />
          </Button>

          <div className="relative shrink-0 hidden lg:block" ref={bookmarksRef}>
            <Button
              variant={isBookmarksOpen ? 'secondary' : 'outline'}
              size="sm"
              onClick={() => {
                onRefreshBookmarks()
                setIsBookmarksOpen((v) => !v)
              }}
              title={t('transactions.bookmarks', 'Bookmarks')}
              aria-label={t('transactions.bookmarks', 'Bookmarks')}
              className="w-11 h-11 sm:w-auto sm:h-9 p-0 sm:px-2.5 shrink-0"
            >
              <Bookmark
                size={15}
                aria-hidden="true"
                className={bookmarks.length > 0 ? 'text-highlight fill-highlight/20' : ''}
              />
            </Button>
            {isBookmarksOpen && (
              <div className="absolute right-0 top-11 z-50 w-64 rounded-xl border border-border bg-surface-elevated p-2 shadow-xl">
                <div className="px-2 py-1 text-xs font-semibold text-text-muted">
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
                className="h-9 text-xs px-2.5 hidden lg:inline-flex"
              >
                {isSelectMode ? t('common.done', 'Done') : t('common.select', 'Select')}
              </Button>
              <Button
                variant="outline"
                size="sm"
                onClick={onExportCSV}
                title={t('transactions.exportCSV', 'Export CSV')}
                aria-label={t('transactions.exportCSV', 'Export CSV')}
                className="h-9 px-2.5 hidden lg:inline-flex"
              >
                <Download size={15} aria-hidden="true" />
              </Button>
            </>
          )}

          <Button
            variant="outline"
            size="sm"
            onClick={() => navigate('/transactions/trash')}
            title={t('transactions.recentlyDeleted', 'Recently deleted')}
            aria-label={t('transactions.recentlyDeleted', 'Recently deleted')}
            className="h-9 px-2.5 hidden lg:inline-flex"
          >
            <Trash2 size={15} aria-hidden="true" />
          </Button>
        </div>
        </div>

        <div className="order-3 w-full md:order-2 md:w-auto md:flex-1 md:max-w-md md:flex md:justify-center">
          <ActivityViewTabs />
        </div>
      </div>

      {/* Summary Strip: single compact row at 320px+, stacked only when large scale/amounts truly overflow. Hidden on Yearly where the Year Summary card owns totals. */}
      {!isYearlyView && (
      <Card
        variant="default"
        data-testid="daily-summary-strip"
        className="xl:hidden p-0 overflow-hidden bg-surface-elevated border-border rounded-[16px]"
      >
        {(() => {
          const showCaptionLabel = Boolean(
            summaryLabel && summaryLabel !== monthCursorLabel && summaryScope !== 'day',
          )
          if (!showCaptionLabel && !onToggleSummaryScope) return null
          return (
            <div
              className={cn(
                'flex items-center gap-2 px-2.5 sm:px-3.5 py-[2px] bg-surface-elevated/60 border-b border-border/50 text-xs leading-none',
                showCaptionLabel ? 'justify-between' : 'justify-end',
              )}
            >
              {showCaptionLabel && (
                <span className="font-medium text-text-muted truncate">{summaryLabel}</span>
              )}
              {onToggleSummaryScope && (
                <button
                  type="button"
                  onClick={onToggleSummaryScope}
                  data-testid="mobile-summary-scope-toggle"
                  aria-label={
                    summaryScope === 'day'
                      ? t('transactions.showMonthTotals', 'Switch to Month')
                      : t('transactions.showTodayTotals', 'Switch to Today')
                  }
                  className="relative inline-flex items-center gap-1 font-semibold text-primary hover:underline shrink-0 before:content-[''] before:absolute before:-inset-y-2.5 before:-inset-x-2"
                >
                  <span>
                    {summaryScope === 'day'
                      ? t('transactions.scopeToday', 'Today')
                      : t('transactions.scopeMonth', 'Month')}
                  </span>
                  <span aria-hidden="true" className="text-text-muted font-normal">
                    ⇄
                  </span>
                </button>
              )}
            </div>
          )
        })()}
        <div
          ref={summaryRowRef}
          data-testid="daily-summary-values"
          data-stacked={isSummaryStacked ? 'true' : 'false'}
          className={cn(
            'grid text-center items-center',
            isSummaryStacked
              ? 'grid-cols-1 divide-y divide-border/60'
              : 'grid-cols-3 divide-x divide-border/60',
          )}
        >
          <div
            className="px-1.5 py-[3px] md:py-1.5 sm:px-4 min-w-0"
            aria-label={`${t('reports.income', 'Income')}: ${formatMoney(incomeMinor, baseCurrency, locale)}`}
          >
            <span className="text-xs font-medium text-text-muted block truncate leading-[1.15]">
              {t('reports.income', 'Income')}
            </span>
            <Amount
              minor={incomeMinor}
              currency={baseCurrency}
              tone="income"
              showSign={true}
              className="text-[15px] sm:text-base font-bold text-income block tabular-nums whitespace-nowrap leading-[1.2]"
            />
          </div>
          <div
            className="px-1.5 py-[3px] md:py-1.5 sm:px-4 min-w-0"
            aria-label={`${t('reports.expenses', 'Expenses')}: ${formatMoney(expenseMinor, baseCurrency, locale)}`}
          >
            <span className="text-xs font-medium text-text-muted block truncate leading-[1.15]">
              {t('reports.expenses', 'Expenses')}
            </span>
            <Amount
              minor={expenseMinor}
              currency={baseCurrency}
              tone="expense"
              showSign={true}
              className="text-[15px] sm:text-base font-bold text-expense block tabular-nums whitespace-nowrap leading-[1.2]"
            />
          </div>
          <div
            className="px-1.5 py-[3px] md:py-1.5 sm:px-4 min-w-0"
            aria-label={`${t('accounts.totalShort', 'Total')}: ${formatMoney(netMinor, baseCurrency, locale)}`}
          >
            <span className="text-xs font-medium text-text-muted block truncate leading-[1.15]">
              {t('accounts.totalShort', 'Total')}
            </span>
            <Amount
              minor={netMinor}
              currency={baseCurrency}
              tone={netMinor > 0 ? 'income' : netMinor < 0 ? 'expense' : 'neutral'}
              showSign={true}
              className={cn(
                'text-[15px] sm:text-base font-bold block tabular-nums whitespace-nowrap leading-[1.2]',
                netMinor < 0 ? 'text-expense' : 'text-text',
              )}
            />
          </div>
        </div>
      </Card>
      )}

      {/* Mobile Overflow Actions Modal (< md) */}
      <Modal
        isOpen={isMoreOpen}
        onClose={() => setIsMoreOpen(false)}
        title={t('transactions.moreActions', 'More actions')}
        size="sm"
      >
        <div className="space-y-2 py-1">
          {typeof recordCount === 'number' && (
            <p className="text-xs text-text-muted px-1 pb-1 border-b border-border/60">
              {recordCount.toLocaleString()} {t('transactions.records', 'records')}
            </p>
          )}

          <button
            type="button"
            onClick={() => setShowMobileBookmarks((v) => !v)}
            className="w-full min-h-[44px] flex items-center justify-between px-3 py-2 rounded-xl hover:bg-surface-overlay text-sm font-medium text-text transition-colors"
          >
            <span className="flex items-center gap-2.5">
              <Bookmark size={16} aria-hidden="true" className="text-text-muted" />
              <span>{t('transactions.bookmarks', 'Bookmarks')}</span>
            </span>
            <span className="text-xs text-text-muted">{bookmarks.length}</span>
          </button>

          {showMobileBookmarks && (
            <div className="mx-2 p-2 rounded-xl bg-surface-overlay/70 border border-border/60 space-y-1">
              {bookmarks.length === 0 ? (
                <p className="text-xs text-text-muted text-center py-2">
                  {t('transactions.noBookmarks', 'No saved templates yet')}
                </p>
              ) : (
                bookmarks.map((bm) => (
                  <div key={bm.id} className="flex items-center justify-between gap-2 px-2 py-1 rounded-lg">
                    <button
                      type="button"
                      onClick={() => {
                        setIsMoreOpen(false)
                        navigate(`/transactions/new?type=${bm.type}`)
                      }}
                      className="min-w-0 flex-1 text-left"
                    >
                      <div className="truncate text-xs font-semibold text-text">{bm.label}</div>
                    </button>
                    <button
                      type="button"
                      onClick={() => onRemoveBookmark(bm.id)}
                      aria-label={t('common.delete', 'Delete')}
                      className="min-h-[36px] min-w-[36px] flex items-center justify-center text-text-muted hover:text-danger"
                    >
                      <Trash2 size={14} aria-hidden="true" />
                    </button>
                  </div>
                ))
              )}
            </div>
          )}

          {hasTransactions && (
            <>
              <button
                type="button"
                onClick={() => {
                  setIsMoreOpen(false)
                  onToggleSelectMode()
                }}
                className="w-full min-h-[44px] flex items-center gap-2.5 px-3 py-2 rounded-xl hover:bg-surface-overlay text-sm font-medium text-text transition-colors"
              >
                <CheckSquare size={16} aria-hidden="true" className="text-text-muted" />
                <span>
                  {isSelectMode ? t('common.done', 'Done') : t('common.select', 'Select')}
                </span>
              </button>

              <button
                type="button"
                onClick={() => {
                  setIsMoreOpen(false)
                  onExportCSV()
                }}
                className="w-full min-h-[44px] flex items-center gap-2.5 px-3 py-2 rounded-xl hover:bg-surface-overlay text-sm font-medium text-text transition-colors"
              >
                <Download size={16} aria-hidden="true" className="text-text-muted" />
                <span>{t('transactions.exportCSV', 'Export CSV')}</span>
              </button>
            </>
          )}

          {onOpenDuplicateScanner && (
            <button
              type="button"
              onClick={() => {
                setIsMoreOpen(false)
                onOpenDuplicateScanner()
              }}
              className="w-full min-h-[44px] flex items-center gap-2.5 px-3 py-2 rounded-xl hover:bg-surface-overlay text-sm font-medium text-text transition-colors"
            >
              <Sparkles size={16} aria-hidden="true" className="text-text-muted" />
              <span>{t('transactions.scanForDuplicates', 'Scan for Duplicates')}</span>
            </button>
          )}

          <button
            type="button"
            onClick={() => {
              setIsMoreOpen(false)
              navigate('/transactions/trash')
            }}
            className="w-full min-h-[44px] flex items-center gap-2.5 px-3 py-2 rounded-xl hover:bg-surface-overlay text-sm font-medium text-text transition-colors"
          >
            <Trash2 size={16} aria-hidden="true" className="text-text-muted" />
            <span>{t('transactions.recentlyDeleted', 'Recently deleted')}</span>
          </button>
        </div>
      </Modal>
    </div>
  )
}
