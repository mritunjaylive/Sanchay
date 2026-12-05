import React, { useState } from 'react'
import { describe, it, expect, vi } from 'vitest'
import { render, screen, fireEvent } from '@testing-library/react'
import { Keypad } from '../Keypad'

function Harness({
  initial = '0',
  onConfirm,
}: {
  initial?: string
  onConfirm?: (evaluated?: string) => void
}) {
  const [val, setVal] = useState(initial)
  return (
    <div>
      <span data-testid="val">{val}</span>
      <Keypad value={val} onChange={setVal} onConfirm={onConfirm} currency="INR" />
    </div>
  )
}

describe('Keypad inbuilt calculator', () => {
  it('shows live preview and evaluates expressions when tapping =', () => {
    render(<Harness />)

    fireEvent.click(screen.getByRole('button', { name: '1' }))
    fireEvent.click(screen.getByRole('button', { name: '2' }))
    fireEvent.click(screen.getByRole('button', { name: '0' }))
    fireEvent.click(screen.getByRole('button', { name: 'Add' }))
    fireEvent.click(screen.getByRole('button', { name: '8' }))
    fireEvent.click(screen.getByRole('button', { name: '0' }))

    expect(screen.getByTestId('val').textContent).toBe('120+80')
    expect(screen.getByText(/=.*200/)).toBeTruthy()

    fireEvent.click(screen.getByRole('button', { name: 'Calculate' }))
    expect(screen.getByTestId('val').textContent).toBe('200')
  })

  it('evaluates pending math and passes resolved value on Confirm', () => {
    const onConfirm = vi.fn()
    render(<Harness initial="50*3" onConfirm={onConfirm} />)

    fireEvent.click(screen.getByRole('button', { name: 'Confirm' }))
    expect(screen.getByTestId('val').textContent).toBe('150')
    expect(onConfirm).toHaveBeenCalledWith('150')
  })

  it('handles leading decimal on zero and prevents duplicate decimal points', () => {
    render(<Harness />)

    fireEvent.click(screen.getByRole('button', { name: '.' }))
    fireEvent.click(screen.getByRole('button', { name: '5' }))
    fireEvent.click(screen.getByRole('button', { name: '.' }))

    expect(screen.getByTestId('val').textContent).toBe('0.5')
  })
})
