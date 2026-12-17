import { describe, expect, it, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import { Amount } from '../Amount'

vi.mock('../../features/settings/stores/settingsStore', () => ({
  useSettingsStore: () => ({
    hideBalances: false,
    baseCurrency: 'INR',
    locale: 'en-IN',
  }),
}))

describe('Amount semantic tones', () => {
  it('maps income to text-income, expense to text-expense, and danger to text-danger', () => {
    const { container } = render(
      <div>
        <Amount minor={12500} tone="income" showSign />
        <Amount minor={4500} tone="expense" showSign />
        <Amount minor={9900} tone="danger" />
        <Amount minor={1000} tone="neutral" />
      </div>,
    )

    const spans = Array.from(container.querySelectorAll('span'))
    expect(spans[0]?.className).toContain('text-income')
    expect(spans[0]?.textContent).toBe('+₹125.00')
    expect(spans[1]?.className).toContain('text-expense')
    expect(spans[1]?.className).not.toContain('text-danger')
    expect(spans[1]?.textContent).toBe('-₹45.00')
    expect(spans[2]?.className).toContain('text-danger')
    expect(spans[3]?.className).toContain('text-text')
  })

  it('keeps accessible balance text intact with showSign on positive/negative minors', () => {
    render(
      <div>
        <Amount minor={25400} tone="income" showSign />
        <Amount minor={45100} tone="expense" showSign />
      </div>,
    )

    expect(screen.getByText('+₹254.00')).toBeInTheDocument()
    expect(screen.getByText('-₹451.00')).toBeInTheDocument()
  })
})
