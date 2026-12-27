import React from 'react'
import { describe, it, expect, vi } from 'vitest'
import { render, screen, fireEvent } from '@testing-library/react'

vi.mock('../../../pwa/register', () => ({
  registerSW: vi.fn(),
  checkForUpdates: vi.fn(),
  subscribeUpdateStatus: () => () => {},
}))

import { QuickCategoryChips } from '../components/QuickCategoryChips'
import type { Category } from '@sanchay/shared'

function makeCat(i: number): Category {
  const now = '2026-12-27T00:00:00.000Z'
  return {
    id: `cat-${i}`,
    userId: 'u1',
    name: `Category ${i}`,
    kind: 'expense',
    parentId: null,
    icon: 'tag',
    color: '#10b981',
    sortOrder: i,
    archivedAt: null,
    systemKey: null,
    createdAt: now,
    updatedAt: now,
    deletedAt: null,
    serverSeq: 1,
    version: 1,
  }
}

describe('QuickCategoryChips', () => {
  const all = Array.from({ length: 10 }, (_, idx) => makeCat(idx + 1))

  it('renders 7 most-used categories plus All as the 8th tile in a 4-column grid', () => {
    const onToggleAll = vi.fn()
    const onSelect = vi.fn()

    render(
      <QuickCategoryChips
        type="expense"
        rankedCategories={all}
        allCategories={all}
        selectedCategoryId=""
        isAllOpen={false}
        onToggleAll={onToggleAll}
        onSelectCategory={onSelect}
        testIdPrefix="test-cat"
      />,
    )

    const group = screen.getByRole('group', { name: /category/i })
    expect(group.className).toContain('grid-cols-4')
    const buttons = group.querySelectorAll('button')
    expect(buttons).toHaveLength(8)
    expect(buttons[7]?.getAttribute('data-testid')).toBe('test-cat-all-chip')

    fireEvent.click(buttons[7]!)
    expect(onToggleAll).toHaveBeenCalledTimes(1)
  })

  it('replaces the 7th tile when a selected category is outside the top 7', () => {
    render(
      <QuickCategoryChips
        type="expense"
        rankedCategories={all}
        allCategories={all}
        selectedCategoryId="cat-9"
        isAllOpen={false}
        onToggleAll={vi.fn()}
        onSelectCategory={vi.fn()}
        testIdPrefix="test-cat"
      />,
    )

    const group = screen.getByRole('group', { name: /category/i })
    const buttons = group.querySelectorAll('button')
    expect(buttons).toHaveLength(8)
    // First 6 stay top 6
    expect(buttons[5]?.getAttribute('data-testid')).toBe('test-cat-chip-cat-6')
    // 7th is replaced by selected cat-9 (not cat-7)
    expect(buttons[6]?.getAttribute('data-testid')).toBe('test-cat-chip-cat-9')
    expect(buttons[6]?.getAttribute('aria-pressed')).toBe('true')
    // 8th remains All
    expect(buttons[7]?.getAttribute('data-testid')).toBe('test-cat-all-chip')
    expect(screen.queryByTestId('test-cat-chip-cat-7')).not.toBeInTheDocument()
  })

  it('exposes the full category name as aria-label and title for long custom names', () => {
    const longCat = { ...makeCat(99), name: 'Entertainment & Subscriptions' }
    render(
      <QuickCategoryChips
        type="expense"
        rankedCategories={[longCat, ...all]}
        allCategories={[longCat, ...all]}
        selectedCategoryId=""
        isAllOpen={false}
        onToggleAll={vi.fn()}
        onSelectCategory={vi.fn()}
        testIdPrefix="test-cat"
      />,
    )

    const tile = screen.getByTestId('test-cat-chip-cat-99')
    expect(tile).toHaveAttribute('aria-label', 'Entertainment & Subscriptions')
    expect(tile).toHaveAttribute('title', 'Entertainment & Subscriptions')
  })
})
