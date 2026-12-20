import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import '../../../i18n/i18n'

afterEach(() => {
  cleanup()
})

vi.mock('../../../pwa/register', () => ({
  registerSW: vi.fn(),
  checkForUpdate: vi.fn(),
}))

import { DailyHeader } from '../components/DailyHeader'

vi.mock('../../settings/stores/settingsStore', () => ({
  useSettingsStore: () => ({
    hideBalances: false,
    baseCurrency: 'INR',
    locale: 'en-IN',
  }),
}))

describe('DailyHeader signed totals and accessibility labels', () => {
  it('renders + for income, - for expense, + for net surplus, and keeps accessible summary labels', () => {
    render(
      <MemoryRouter>
        <DailyHeader
          monthCursor="2026-12"
          monthCursorLabel="Dec 2026"
          dateFrom="2026-12-01"
          dateTo="2026-12-31"
          onStepMonth={vi.fn()}
          onSelectMonth={vi.fn()}
          onClearMonth={vi.fn()}
          isSearchVisible={false}
          searchQuery=""
          onToggleSearch={vi.fn()}
          hasActiveFilters={false}
          activeFilterCount={0}
          onOpenFilterModal={vi.fn()}
          bookmarks={[]}
          onRefreshBookmarks={vi.fn()}
          onRemoveBookmark={vi.fn()}
          isSelectMode={false}
          onToggleSelectMode={vi.fn()}
          hasTransactions={true}
          onExportCSV={vi.fn()}
          incomeMinor={50000}
          expenseMinor={25400}
          netMinor={24600}
          summaryScope="month"
          baseCurrency="INR"
          locale="en-IN"
        />
      </MemoryRouter>,
    )

    expect(screen.getByText('+₹500.00')).toBeInTheDocument()
    expect(screen.getByText('-₹254.00')).toBeInTheDocument()
    expect(screen.getByText('+₹246.00')).toBeInTheDocument()
    expect(screen.getByLabelText('Income: ₹500.00')).toBeInTheDocument()
    expect(screen.getByLabelText('Expenses: ₹254.00')).toBeInTheDocument()
    expect(screen.getByTestId('daily-summary-values').className).toContain('grid-cols-3')
  })

  it('places the Month/Today scope toggle in the strip caption outside the 3-column grid', () => {
    const onToggle = vi.fn()
    render(
      <MemoryRouter>
        <DailyHeader
          monthCursor="2026-12"
          monthCursorLabel="Dec 2026"
          dateFrom="2026-12-01"
          dateTo="2026-12-31"
          onStepMonth={vi.fn()}
          onSelectMonth={vi.fn()}
          onClearMonth={vi.fn()}
          isSearchVisible={false}
          searchQuery=""
          onToggleSearch={vi.fn()}
          hasActiveFilters={false}
          activeFilterCount={0}
          onOpenFilterModal={vi.fn()}
          bookmarks={[]}
          onRefreshBookmarks={vi.fn()}
          onRemoveBookmark={vi.fn()}
          isSelectMode={false}
          onToggleSelectMode={vi.fn()}
          hasTransactions={true}
          onExportCSV={vi.fn()}
          incomeMinor={100000}
          expenseMinor={40000}
          netMinor={60000}
          summaryLabel="Dec 2026"
          summaryScope="month"
          onToggleSummaryScope={onToggle}
          baseCurrency="INR"
          locale="en-IN"
        />
      </MemoryRouter>,
    )

    const toggle = screen.getByTestId('mobile-summary-scope-toggle')
    const grid = screen.getByTestId('daily-summary-values')
    expect(grid.contains(toggle)).toBe(false)
    expect(grid.children).toHaveLength(3)
    expect(screen.getByTestId('daily-summary-strip')).not.toHaveTextContent('Dec 2026')
    toggle.click()
    expect(onToggle).toHaveBeenCalledTimes(1)
  })

  it('hides the redundant caption on Monthly and hides the duplicate strip on Yearly', () => {
    const baseProps = {
      monthCursor: '2026-12',
      monthCursorLabel: 'Dec 2026',
      dateFrom: '2026-12-01',
      dateTo: '2026-12-31',
      onStepMonth: vi.fn(),
      onSelectMonth: vi.fn(),
      onClearMonth: vi.fn(),
      isSearchVisible: false,
      searchQuery: '',
      onToggleSearch: vi.fn(),
      hasActiveFilters: false,
      activeFilterCount: 0,
      onOpenFilterModal: vi.fn(),
      bookmarks: [],
      onRefreshBookmarks: vi.fn(),
      onRemoveBookmark: vi.fn(),
      isSelectMode: false,
      onToggleSelectMode: vi.fn(),
      hasTransactions: true,
      onExportCSV: vi.fn(),
      incomeMinor: 100000,
      expenseMinor: 40000,
      netMinor: 60000,
      summaryLabel: 'Dec 2026',
      baseCurrency: 'INR',
      locale: 'en-IN',
    }

    const { rerender } = render(
      <MemoryRouter>
        <DailyHeader {...baseProps} />
      </MemoryRouter>,
    )
    expect(screen.getByTestId('daily-summary-strip')).not.toHaveTextContent('Dec 2026')
    expect(screen.queryByTestId('mobile-summary-scope-toggle')).not.toBeInTheDocument()

    rerender(
      <MemoryRouter>
        <DailyHeader {...baseProps} isYearlyView={true} summaryLabel="2026 (Yearly)" />
      </MemoryRouter>,
    )
    expect(screen.queryByTestId('daily-summary-strip')).not.toBeInTheDocument()
  })
})
