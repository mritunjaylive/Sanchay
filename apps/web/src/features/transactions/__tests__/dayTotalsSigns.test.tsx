import { describe, expect, it, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import '../../../i18n/i18n'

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
  })
})
