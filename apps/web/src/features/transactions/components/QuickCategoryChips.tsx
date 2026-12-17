import React, { useCallback, useEffect, useRef, useState } from 'react'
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
  const scrollRef = useRef<HTMLDivElement>(null)
  const [canScrollLeft, setCanScrollLeft] = useState(false)
  const [canScrollRight, setCanScrollRight] = useState(false)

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

  const updateScrollFades = useCallback(() => {
    const el = scrollRef.current
    if (!el) return
    setCanScrollLeft(el.scrollLeft > 4)
    setCanScrollRight(el.scrollLeft + el.clientWidth < el.scrollWidth - 4)
  }, [])

  useEffect(() => {
    updateScrollFades()
    const el = scrollRef.current
    if (!el || typeof ResizeObserver === 'undefined') return
    const ro = new ResizeObserver(updateScrollFades)
    ro.observe(el)
    return () => ro.disconnect()
  }, [updateScrollFades, displayChips.length, type])

  useEffect(() => {
    if (!selectedCategoryId) return
    const container = scrollRef.current
    if (!container) return
    const activeChip = container.querySelector<HTMLElement>(
      `[data-testid="${testIdPrefix}-chip-${selectedCategoryId}"]`,
    )
    if (activeChip && typeof activeChip.scrollIntoView === 'function') {
      activeChip.scrollIntoView({ behavior: 'auto', block: 'nearest', inline: 'center' })
      updateScrollFades()
    }
  }, [selectedCategoryId, testIdPrefix, updateScrollFades])

  if (type === 'adjustment') return null

  const maskGradient =
    canScrollLeft && canScrollRight
      ? 'linear-gradient(to right, transparent 0px, black 18px, black calc(100% - 20px), transparent 100%)'
      : canScrollLeft
        ? 'linear-gradient(to right, transparent 0px, black 18px, black 100%)'
        : canScrollRight
          ? 'linear-gradient(to right, black 0px, black calc(100% - 20px), transparent 100%)'
          : undefined

  return (
    <div className="space-y-1.5">
      <div className="flex items-center justify-between gap-2">
        <span className="text-xs font-semibold text-text-muted">
          {t('transactions.category', 'Category')}
        </span>
      </div>
      <div
        ref={scrollRef}
        onScroll={updateScrollFades}
        role="group"
        aria-label={t('transactions.category', 'Category')}
        style={
          maskGradient
            ? {
                maskImage: maskGradient,
                WebkitMaskImage: maskGradient,
              }
            : undefined
        }
        className="flex flex-nowrap items-center gap-1.5 overflow-x-auto no-scrollbar py-0.5"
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
                'inline-flex items-center gap-1.5 h-11 sm:h-9 px-2.5 sm:px-3 rounded-xl border text-xs font-medium whitespace-nowrap shrink-0 transition-colors',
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
              <span className="truncate max-w-[7.5rem]">{cat.name}</span>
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
            'inline-flex items-center gap-1 h-11 sm:h-9 px-2.5 sm:px-3 rounded-xl border text-xs font-semibold whitespace-nowrap shrink-0 transition-colors',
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
