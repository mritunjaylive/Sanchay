import { useTranslation } from 'react-i18next'
import type { Account, Category } from '@sanchay/shared'
import { Button, Input, Modal, Select } from '../../../ui'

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
  accounts,
  uniqueCategories,
  onClearAll,
  onOpenDuplicateScanner,
}: TransactionFilterModalProps) {
  const { t } = useTranslation()

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      title={t('transactions.filter', 'Filter Transactions')}
    >
      <div className="space-y-4 py-2">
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

        <div className="flex items-center gap-3 pt-4 border-t border-border">
          <Button
            variant="outline"
            className="flex-1"
            onClick={() => {
              onClearAll()
              onClose()
            }}
          >
            {t('transactions.clearAll', 'Clear All')}
          </Button>
          <Button variant="primary" className="flex-1" onClick={onClose}>
            {t('common.done', 'Done')}
          </Button>
        </div>
      </div>
    </Modal>
  )
}
