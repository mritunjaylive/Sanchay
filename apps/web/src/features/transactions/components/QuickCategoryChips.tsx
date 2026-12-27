import React from 'react'
import { useTranslation } from 'react-i18next'
import { Grid2x2 } from 'lucide-react'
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

  // Show the 7 most-used categories + "All" as the 8th tile (4-column x 2-row grid).
  // If the selected category is outside the top 7, it replaces the 7th tile.
  const displayChips = React.useMemo(() => {
    if (type === 'adjustment') return []
    const top7 = rankedCategories.slice(0, 7)
    if (selectedCategoryId && !top7.some((c) => c.id === selectedCategoryId)) {
      const selectedCat = allCategories.find((c) => c.id === selectedCategoryId)
      if (selectedCat) {
        return top7.length >= 7 ? [...top7.slice(0, 6), selectedCat] : [...top7, selectedCat]
      }
    }
    return top7
  }, [type, rankedCategories, allCategories, selectedCategoryId])

  if (type === 'adjustment') return null

  return (
    <div className="space-y-1.5">
      <div className="flex items-center justify-between gap-2">
        <span className="text-xs font-semibold text-text-muted">
          {t('transactions.category', 'Category')}
        </span>
      </div>
      <div
        role="group"
        aria-label={t('transactions.category', 'Category')}
        className="grid grid-cols-4 gap-0.5 sm:gap-2 py-0.5"
      >
        {displayChips.map((cat) => {
          const isSelected = selectedCategoryId === cat.id
          return (
            <button
              key={cat.id}
              type="button"
              data-testid={`${testIdPrefix}-chip-${cat.id}`}
              aria-pressed={isSelected}
              aria-label={cat.name}
              title={cat.name}
              onClick={() => {
                lightTap()
                onSelectCategory(cat.id)
              }}
              className={cn(
                'flex flex-col items-center justify-center gap-0.5 sm:gap-1 min-h-[44px] h-full w-full min-w-0 py-1.5 sm:py-2 px-0 sm:px-1 rounded-xl border text-center transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary',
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
                size="sm"
              />
              <span className="text-xs font-medium tracking-tight leading-tight line-clamp-2 overflow-hidden text-ellipsis w-full">
                {cat.name}
              </span>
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
            'flex flex-col items-center justify-center gap-0.5 sm:gap-1 min-h-[44px] h-full w-full min-w-0 py-1.5 sm:py-2 px-0 sm:px-1 rounded-xl border text-center transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary',
            isAllOpen
              ? 'border-primary bg-primary/10 text-primary font-semibold'
              : 'border-dashed border-border bg-surface-overlay/50 text-text-muted hover:text-text hover:border-primary/40',
          )}
        >
          <span className="w-7 h-7 rounded-lg flex items-center justify-center shrink-0">
            <Grid2x2 size={18} aria-hidden="true" />
          </span>
          <span className="text-xs font-semibold leading-tight line-clamp-2 break-words w-full">
            {t('transactions.all', 'All')}
          </span>
        </button>
      </div>
    </div>
  )
}
