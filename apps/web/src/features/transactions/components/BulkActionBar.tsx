import React from 'react'
import { useTranslation } from 'react-i18next'
import { CheckSquare, Pencil, Square, Trash2 } from 'lucide-react'
import { Button, useScrollDirection } from '../../../ui'

export interface BulkActionBarProps {
  selectedCount: number
  totalCount: number
  onSelectAll: () => void
  onBulkEdit: () => void
  onBulkDelete: () => void
  isHeaderHidden?: boolean | undefined
}

export function BulkActionBar({
  selectedCount,
  totalCount,
  onSelectAll,
  onBulkEdit,
  onBulkDelete,
  isHeaderHidden,
}: BulkActionBarProps) {
  const { t } = useTranslation()
  const { isHidden: scrollHidden } = useScrollDirection('main-content')
  const hidden = isHeaderHidden ?? scrollHidden

  return (
    <div
      className={`sticky z-20 p-3 bg-primary/10 border border-primary/25 backdrop-blur-md rounded-xl flex items-center justify-between text-sm animate-in fade-in duration-150 transition-[top] duration-200 motion-reduce:transition-none ${
        hidden ? 'top-2' : 'top-[10.5rem] md:top-[7.5rem]'
      }`}
    >
      <div className="flex items-center gap-2">
        <button
          type="button"
          onClick={onSelectAll}
          className="text-text font-medium flex items-center gap-1.5 hover:underline focus:outline-none"
        >
          {selectedCount === totalCount && totalCount > 0 ? (
            <CheckSquare size={17} className="text-primary" />
          ) : (
            <Square size={17} className="text-text-muted" />
          )}
          <span>
            {t('transactions.selectedCount', {
              count: selectedCount,
              defaultValue: `${selectedCount} selected`,
            })}
          </span>
        </button>
      </div>
      <div className="flex items-center gap-2">
        <Button
          variant="outline"
          size="sm"
          leftIcon={<Pencil size={14} />}
          disabled={selectedCount === 0}
          onClick={onBulkEdit}
        >
          {t('transactions.bulkEdit', 'Bulk Edit')}
        </Button>
        <Button
          variant="danger"
          size="sm"
          leftIcon={<Trash2 size={14} />}
          disabled={selectedCount === 0}
          onClick={onBulkDelete}
        >
          {t('common.delete', 'Delete')}
        </Button>
      </div>
    </div>
  )
}
