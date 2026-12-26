import React, { useRef } from 'react'
import { useTranslation } from 'react-i18next'
import { Search } from 'lucide-react'
import type { Account, Category } from '@sanchay/shared'
import { Chip, Input, useHorizontalScroll } from '../../../ui'

export interface FilterBarProps {
  isSearchVisible: boolean
  searchQuery: string
  onSearchChange: (q: string) => void
  dateFrom: string
  dateTo: string
  todayStr: string
  availableYears: string[]
  onApplyPreset: (preset: 'all' | 'thisMonth' | 'last30' | string) => void
  typeFilter: string
  onClearType: () => void
  accountFilter: string
  onClearAccount: () => void
  categoryFilter: string
  onClearCategory: () => void
  onClearDates: () => void
  onClearAll: () => void
  accountMap: Map<string, Account>
  categoryMap: Map<string, Category>
  hasActiveFilters: boolean
}

export function FilterBar({
  isSearchVisible,
  searchQuery,
  onSearchChange,
  dateFrom,
  dateTo,
  todayStr,
  availableYears,
  onApplyPreset,
  typeFilter,
  onClearType,
  accountFilter,
  onClearAccount,
  categoryFilter,
  onClearCategory,
  onClearDates,
  onClearAll,
  accountMap,
  categoryMap,
  hasActiveFilters,
}: FilterBarProps) {
  const { t } = useTranslation()
  const presetBarRef = useRef<HTMLDivElement>(null)
  useHorizontalScroll(presetBarRef, [availableYears.length])

  const thisMonthPrefix = todayStr.substring(0, 7)
  const isThisMonth = dateFrom === `${thisMonthPrefix}-01` && dateTo.startsWith(thisMonthPrefix)
  const isLast30 = dateFrom !== '' && dateTo === todayStr && !dateFrom.endsWith('-01-01')
  const isYearPreset = availableYears.some(
    (yr) => dateFrom === `${yr}-01-01` && dateTo === `${yr}-12-31`,
  )
  const isCustomDateRange = Boolean(dateFrom || dateTo) && !isThisMonth && !isLast30 && !isYearPreset

  const dateChipLabel = `${dateFrom || '…'} → ${dateTo || '…'}`
  const showRemovableRow =
    categoryFilter !== 'all' ||
    accountFilter !== 'all' ||
    typeFilter !== 'all' ||
    isCustomDateRange ||
    searchQuery.trim() !== ''

  const showAnyRow = isSearchVisible || searchQuery || (hasActiveFilters && showRemovableRow)

  return (
    <div
      className={`space-y-2 ${
        showAnyRow ? 'pt-0.5 pb-1' : 'hidden md:block pt-0.5 pb-1'
      }`}
    >
      {(isSearchVisible || searchQuery) && (
        <div className="flex items-center gap-2">
          <Input
            placeholder={t('transactions.searchPlaceholder', 'Search payee, note, category…')}
            value={searchQuery}
            onChange={(e) => onSearchChange(e.target.value)}
            leftIcon={<Search size={15} />}
            className="h-9 text-sm"
          />
        </div>
      )}

      {/* Quick Date Preset Bar (desktop inline; moved to Filter modal on phones) */}
      <div
        ref={presetBarRef}
        className="hidden md:flex items-center gap-1.5 overflow-x-auto no-scrollbar py-0.5"
      >
        <button
          type="button"
          onClick={() => onApplyPreset('all')}
          className={`px-2.5 py-1.5 rounded-lg text-xs font-semibold border whitespace-nowrap transition-colors ${
            !dateFrom && !dateTo
              ? 'bg-primary text-primary-foreground border-primary'
              : 'bg-surface border-border text-text-muted hover:text-text'
          }`}
        >
          {t('transactions.allDates', 'All Dates')}
        </button>
        <button
          type="button"
          onClick={() => onApplyPreset('thisMonth')}
          className={`px-2.5 py-1.5 rounded-lg text-xs font-semibold border whitespace-nowrap transition-colors ${
            isThisMonth
              ? 'bg-primary text-primary-foreground border-primary'
              : 'bg-surface border-border text-text-muted hover:text-text'
          }`}
        >
          {t('reports.thisMonth', 'This Month')}
        </button>
        <button
          type="button"
          onClick={() => onApplyPreset('last30')}
          className={`px-2.5 py-1.5 rounded-lg text-xs font-semibold border whitespace-nowrap transition-colors ${
            isLast30
              ? 'bg-primary text-primary-foreground border-primary'
              : 'bg-surface border-border text-text-muted hover:text-text'
          }`}
        >
          {t('reports.last30Days', 'Last 30d')}
        </button>
        {availableYears.map((yr) => (
          <button
            key={yr}
            type="button"
            onClick={() => onApplyPreset(yr)}
            className={`px-2.5 py-1.5 rounded-lg text-xs font-semibold border whitespace-nowrap transition-colors ${
              dateFrom === `${yr}-01-01` && dateTo === `${yr}-12-31`
                ? 'bg-primary text-primary-foreground border-primary'
                : 'bg-surface border-border text-text-muted hover:text-text'
            }`}
          >
            {yr}
          </button>
        ))}
      </div>

      {/* Removable Active Filter Chips (only show date chip for custom ranges) */}
      {hasActiveFilters && showRemovableRow && (
        <div className="flex items-center gap-2 overflow-x-auto no-scrollbar py-0.5">
          {categoryFilter !== 'all' && (
            <Chip
              label={categoryMap.get(categoryFilter)?.name || categoryFilter}
              selected={true}
              onRemove={onClearCategory}
            />
          )}

          {accountFilter !== 'all' && (
            <Chip
              label={accountMap.get(accountFilter)?.name || accountFilter}
              selected={true}
              onRemove={onClearAccount}
            />
          )}

          {typeFilter !== 'all' && (
            <Chip label={typeFilter} selected={true} onRemove={onClearType} />
          )}

          {isCustomDateRange && (
            <Chip label={dateChipLabel} selected={true} onRemove={onClearDates} />
          )}

          {searchQuery.trim() !== '' && (
            <Chip label={`"${searchQuery}"`} selected={true} onRemove={() => onSearchChange('')} />
          )}

          <button
            type="button"
            onClick={onClearAll}
            className="text-xs text-text-muted hover:text-danger font-medium px-2 py-1 rounded-lg transition-colors shrink-0"
          >
            {t('transactions.clearAll', 'Clear all')}
          </button>
        </div>
      )}
    </div>
  )
}
