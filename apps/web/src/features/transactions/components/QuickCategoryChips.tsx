import React from 'react'
import { useTranslation } from 'react-i18next'
import { ChevronDown, ChevronUp, Grid2x2 } from 'lucide-react'
import type { Category, TransactionType } from '@sanchay/shared'
import { CategoryIcon } from '../../../ui'
import { cn } from '../../../lib/cn'
import { lightTap } from '../../../lib/haptics'

export interface QuickCategoryChipsProps {
  type: TransactionType
  rankedCategories: Category[]
  allCategories: Category[]
  selectedCategoryId: string
  isAllOpen: boolean
  onToggleAll: () => void
  onSelectCategory: (id: string) => void
  testIdPrefix?: string
}

export function QuickCategoryChips({
  type,
  rankedCategories,
  allCategories,
  selectedCategoryId,
  isAllOpen,
  onToggleAll,
  onSelectCategory,
  testIdPrefix = 'category',
}: QuickCategoryChipsProps) {
  const { t } = useTranslation()

  // If the user selected a category outside the top ranked slice, include it so selection stays visible
  const displayChips = React.useMemo(() => {
    if (type === 'adjustment') return []
    const chips = rankedCategories.slice(0, 8)
    if (selectedCategoryId && !chips.some((c) => c.id === selectedCategoryId)) {
      const selectedCat = allCategories.find((c) => c.id === selectedCategoryId)
      if (selectedCat) {
        return chips.length >= 8 ? [...chips.slice(0, 7), selectedCat] : [...chips, selectedCat]
      }
    }
    return chips
  }, [type, rankedCategories, allCategories, selectedCategoryId])

  if (type === 'adjustment') return null

  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between gap-2">
        <span className="text-xs font-semibold text-text-muted">
          {t('transactions.category', 'Category')}
        </span>
      </div>
      <div
        role="group"
        aria-label={t('transactions.category', 'Category')}
        className="flex flex-wrap items-center gap-1.5"
      >
        {displayChips.map((cat) => {
          const isSelected = selectedCategoryId === cat.id
          return (
            <button
              key={cat.id}
              type="button"
              data-testid={`${testIdPrefix}-chip-${cat.id}`}
              aria-pressed={isSelected}
              onClick={() => {
                lightTap()
                onSelectCategory(cat.id)
              }}
              className={cn(
                'inline-flex items-center gap-1.5 min-h-[44px] sm:min-h-[36px] px-3 py-1.5 rounded-xl border text-xs font-medium transition-colors',
                isSelected
                  ? 'border-primary bg-primary/12 text-primary font-semibold'
                  : 'border-border bg-surface text-text hover:bg-surface-overlay',
              )}
            >
              <CategoryIcon
                icon={cat.icon}
                name={cat.name}
                color={cat.color}
                kind={cat.kind}
                size="xs"
              />
              <span className="truncate max-w-[8.5rem]">{cat.name}</span>
            </button>
          )
        })}

        <button
          type="button"
          data-testid={`${testIdPrefix}-all-chip`}
          aria-expanded={isAllOpen}
          onClick={() => {
            lightTap()
            onToggleAll()
          }}
          className={cn(
            'inline-flex items-center gap-1 min-h-[44px] sm:min-h-[36px] px-3 py-1.5 rounded-xl border text-xs font-semibold transition-colors',
            isAllOpen
              ? 'border-primary bg-primary/10 text-primary'
              : 'border-dashed border-border bg-surface-overlay/50 text-text-muted hover:text-text hover:border-primary/40',
          )}
        >
          <Grid2x2 size={13} />
          <span>{t('transactions.all', 'All')}</span>
          {isAllOpen ? <ChevronUp size={13} /> : <ChevronDown size={13} />}
        </button>
      </div>
    </div>
  )
}
