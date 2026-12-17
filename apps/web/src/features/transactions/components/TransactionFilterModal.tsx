import { useTranslation } from 'react-i18next'
import type { Account, Category } from '@sanchay/shared'
import { BottomSheet, Button, Input, Select, SheetFooterActions } from '../../../ui'

interface TransactionFilterModalProps {
  isOpen: boolean
  onClose: () => void
  typeFilter: string
  onTypeChange: (value: string) => void
  accountFilter: string
  onAccountChange: (value: string) => void
  categoryFilter: string
  onCategoryChange: (value: string) => void
  dateFrom: string
  onDateFromChange: (value: string) => void
  dateTo: string
  onDateToChange: (value: string) => void
  todayStr?: string
  availableYears?: string[]
  onApplyPreset?: (preset: 'all' | 'thisMonth' | 'last30' | string) => void
  accounts: Account[] | undefined
  uniqueCategories: Category[]
  onClearAll: () => void
  onOpenDuplicateScanner?: () => void
}

export function TransactionFilterModal({
  isOpen,
  onClose,
  typeFilter,
  onTypeChange,
  accountFilter,
  onAccountChange,
  categoryFilter,
  onCategoryChange,
  dateFrom,
  onDateFromChange,
  dateTo,
  onDateToChange,
  todayStr = '',
  availableYears = [],
  onApplyPreset,
  accounts,
  uniqueCategories,
  onClearAll,
  onOpenDuplicateScanner,
}: TransactionFilterModalProps) {
  const { t } = useTranslation()
  const thisMonthPrefix = todayStr.substring(0, 7)
  const isThisMonth =
    Boolean(thisMonthPrefix) && dateFrom === `${thisMonthPrefix}-01` && dateTo.startsWith(thisMonthPrefix)
  const isLast30 = Boolean(todayStr) && dateFrom !== '' && dateTo === todayStr && !dateFrom.endsWith('-01-01')

  return (
    <BottomSheet
      isOpen={isOpen}
      onClose={onClose}
      title={t('transactions.filter', 'Filter Transactions')}
      footer={
        <SheetFooterActions>
          <Button
            variant="outline"
            className="flex-1 sm:flex-none h-11 sm:h-10"
            onClick={() => {
              onClearAll()
              onClose()
            }}
          >
            {t('transactions.clearAll', 'Clear All')}
          </Button>
          <Button variant="primary" className="flex-1 sm:flex-none h-11 sm:h-10" onClick={onClose}>
            {t('common.done', 'Done')}
          </Button>
        </SheetFooterActions>
      }
    >
      <div className="space-y-4">
        {onApplyPreset && (
          <div className="space-y-1.5 md:hidden">
            <span className="text-xs font-semibold text-text-muted block">
              {t('transactions.dateRange', 'Date range')}
            </span>
            <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar py-0.5">
              <button
                type="button"
                onClick={() => onApplyPreset('all')}
                className={`px-2.5 min-h-[36px] py-1.5 rounded-lg text-xs font-semibold border whitespace-nowrap transition-colors ${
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
                className={`px-2.5 min-h-[36px] py-1.5 rounded-lg text-xs font-semibold border whitespace-nowrap transition-colors ${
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
                className={`px-2.5 min-h-[36px] py-1.5 rounded-lg text-xs font-semibold border whitespace-nowrap transition-colors ${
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
                  className={`px-2.5 min-h-[36px] py-1.5 rounded-lg text-xs font-semibold border whitespace-nowrap transition-colors ${
                    dateFrom === `${yr}-01-01` && dateTo === `${yr}-12-31`
                      ? 'bg-primary text-primary-foreground border-primary'
                      : 'bg-surface border-border text-text-muted hover:text-text'
                  }`}
                >
                  {yr}
                </button>
              ))}
            </div>
          </div>
        )}
        <Select
          label={t('transaction.type', 'Type')}
          value={typeFilter}
          onChange={(e) => onTypeChange(e.target.value)}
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
          onChange={(e) => onAccountChange(e.target.value)}
          options={[
            { value: 'all', label: t('transactions.allAccounts', 'All Accounts') },
            ...(accounts?.map((a) => ({ value: a.id, label: a.name })) ?? []),
          ]}
        />

        <Select
          label={t('transaction.category', 'Category')}
          value={categoryFilter}
          onChange={(e) => onCategoryChange(e.target.value)}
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
            onChange={(e) => onDateFromChange(e.target.value)}
          />
          <Input
            type="date"
            label={t('transactions.toDate', 'To Date')}
            value={dateTo}
            onChange={(e) => onDateToChange(e.target.value)}
          />
        </div>

        {onOpenDuplicateScanner && (
          <div className="pt-2">
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="w-full"
              onClick={() => {
                onClose()
                onOpenDuplicateScanner()
              }}
            >
              {t('transactions.scanForDuplicates', 'Scan for Duplicates')}
            </Button>
          </div>
        )}
      </div>
    </BottomSheet>
  )
}
