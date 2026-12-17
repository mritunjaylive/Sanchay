import { useState } from 'react'
import { describe, it, expect, vi, afterEach } from 'vitest'
import { render, screen, fireEvent } from '@testing-library/react'
import { Modal } from '../Modal'
import { BottomSheet, SheetFooterActions } from '../BottomSheet'
import { Button } from '../Button'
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

  it('BottomSheet renders uniform close button, pinned footer actions, Escape close, and form submission via footer submit', () => {
    const onClose = vi.fn()
    const onSubmit = vi.fn((e: React.FormEvent) => e.preventDefault())

    render(
      <BottomSheet
        isOpen={true}
        onClose={onClose}
        title="Unified Sheet"
        footer={
          <SheetFooterActions>
            <Button type="button" variant="outline" onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit" form="sheet-test-form" variant="primary">
              Save
            </Button>
          </SheetFooterActions>
        }
      >
        <form id="sheet-test-form" onSubmit={onSubmit}>
          <Input label="Title" defaultValue="Test" />
        </form>
      </BottomSheet>,
    )

    const closeBtn = screen.getByRole('button', { name: 'Close dialog' })
    expect(closeBtn.className).toContain('min-h-[44px]')
    expect(closeBtn.className).toContain('min-w-[44px]')

    fireEvent.click(screen.getByRole('button', { name: 'Save' }))
    expect(onSubmit).toHaveBeenCalledTimes(1)

    fireEvent.keyDown(window, { key: 'Escape' })
    expect(onClose).toHaveBeenCalledTimes(1)
  })
})
