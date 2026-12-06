import React, { useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { ChevronDown, ChevronUp, Pencil, Plus, Search } from 'lucide-react'
import type { Category, TransactionType } from '@sanchay/shared'
import { Card, CategoryIcon } from '../../../ui'
import { lightTap } from '../../../lib/haptics'
import { cn } from '../../../lib/cn'

export interface CategoryGridPickerProps {
  type: TransactionType
  categories: Category[]
  selectedCategoryId: string
  isOpen: boolean
  onToggleOpen: () => void
  onSelectCategory: (catId: string) => void
  onOpenNewCategory: () => void
}

export function CategoryGridPicker({
  type,
  categories,
  selectedCategoryId,
  isOpen,
  onToggleOpen,
  onSelectCategory,
  onOpenNewCategory,
}: CategoryGridPickerProps) {
  const { t } = useTranslation()
  const [filterQuery, setFilterQuery] = useState('')

  const visibleCategories = useMemo(() => {
    const q = filterQuery.trim().toLowerCase()
    if (!q) return categories
    return categories.filter((c) => c.name.toLowerCase().includes(q))
  }, [categories, filterQuery])

  if (type !== 'expense' && type !== 'income' && type !== 'transfer') return null

  return (
    <Card className="overflow-hidden p-0">
      <div className="flex items-center justify-between bg-surface-elevated px-3.5 py-2.5 border-b border-border/60 gap-2">
        <span className="text-xs font-semibold uppercase tracking-wider text-text shrink-0">
          {t('transaction.category', 'Category')}
        </span>
        <div className="flex items-center gap-2">
          <Link
            to={`/categories?kind=${type}`}
            className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[11px] text-text-secondary hover:text-primary"
            title={t('categories.manageCategories', 'Manage categories')}
          >
            <Pencil size={12} />
            <span>{t('common.edit', 'Edit')}</span>
          </Link>
          <button
            type="button"
            onClick={() => {
              lightTap()
              onOpenNewCategory()
            }}
            className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[11px] font-medium text-primary hover:bg-primary/10"
          >
            <Plus size={12} />
            <span>{t('categories.quickNew', 'New')}</span>
          </button>
          <button
            type="button"
            onClick={onToggleOpen}
            className="p-0.5 text-text-muted hover:text-text"
            aria-label={t('common.toggle', 'Toggle')}
          >
            {isOpen ? <ChevronUp size={15} /> : <ChevronDown size={15} />}
          </button>
        </div>
      </div>

      {isOpen && (
        <div>
          {categories.length > 6 && (
            <div className="hidden md:flex items-center gap-2 px-3 py-1.5 border-b border-border/40 bg-surface">
              <Search size={13} className="text-text-muted shrink-0" />
              <input
                type="text"
                value={filterQuery}
                onChange={(e) => setFilterQuery(e.target.value)}
                placeholder={t('transactions.searchCategory', 'Filter categories…')}
                aria-label={t('transactions.searchCategory', 'Filter categories')}
                className="w-full bg-transparent text-xs text-text placeholder:text-text-muted focus:outline-none"
              />
            </div>
          )}

          <div className="grid grid-cols-3 max-h-64 overflow-y-auto divide-x divide-y divide-border/40">
            {visibleCategories.map((cat) => {
              const isSelected = selectedCategoryId === cat.id
              return (
                <button
                  key={cat.id}
                  type="button"
                  onClick={() => {
                    lightTap()
                    onSelectCategory(cat.id)
                  }}
                  className={cn(
                    'flex flex-col items-center justify-center gap-1 px-2 py-2.5 text-center transition-colors focus:outline-none',
                    isSelected
                      ? 'bg-primary/12 text-primary font-semibold'
                      : 'bg-surface hover:bg-surface-overlay text-text',
                  )}
                >
                  <CategoryIcon
                    icon={cat.icon}
                    name={cat.name}
                    color={cat.color}
                    kind={cat.kind}
                    size="sm"
                  />
                  <span className="text-[11px] font-medium truncate max-w-full leading-tight">
                    {cat.name}
                  </span>
                </button>
              )
            })}
          </div>
        </div>
      )}
    </Card>
  )
}
