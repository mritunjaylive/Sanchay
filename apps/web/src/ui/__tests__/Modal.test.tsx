import { useState } from 'react'
import { describe, it, expect, vi, afterEach } from 'vitest'
import { render, screen, fireEvent } from '@testing-library/react'
import { Modal } from '../Modal'
import { Input } from '../Input'

describe('Modal focus stability', () => {
  afterEach(() => {
    vi.useRealTimers()
  })

  it('keeps input focus when parent re-renders with inline onClose while typing', () => {
    vi.useFakeTimers()

    function TestModalHost() {
      const [isOpen, setIsOpen] = useState(true)
      const [name, setName] = useState('')
      return (
        <Modal isOpen={isOpen} onClose={() => setIsOpen(false)} title="New Account">
          <Input
            label="Account Name"
            value={name}
            onChange={(e) => setName(e.target.value)}
          />
        </Modal>
      )
    }

    render(<TestModalHost />)
    vi.advanceTimersByTime(60)

    const input = screen.getByLabelText('Account Name') as HTMLInputElement
    input.focus()
    expect(document.activeElement).toBe(input)

    fireEvent.change(input, { target: { value: 'H' } })
    vi.advanceTimersByTime(60)
    expect(document.activeElement).toBe(input)

    fireEvent.change(input, { target: { value: 'HDFC' } })
    vi.advanceTimersByTime(60)
    expect(document.activeElement).toBe(input)
    expect(input.value).toBe('HDFC')
  })
})
