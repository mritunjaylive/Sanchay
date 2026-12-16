import { useState } from 'react'
import { describe, it, expect, beforeEach, vi } from 'vitest'
import { render, screen, fireEvent } from '@testing-library/react'
import {
  markNavigationOverlayClose,
  resetBackCloseForTests,
  useBackClose,
} from '../useBackClose'

function Harness({ closeWithNavigation = false }: { closeWithNavigation?: boolean }) {
  const [open, setOpen] = useState(false)
  useBackClose(open, () => setOpen(false))

  return (
    <div>
      <button type="button" onClick={() => setOpen(true)}>
        Open
      </button>
      <button
        type="button"
        onClick={() => {
          if (closeWithNavigation) markNavigationOverlayClose()
          setOpen(false)
        }}
      >
        Close
      </button>
      <span data-testid="state">{open ? 'open' : 'closed'}</span>
    </div>
  )
}

describe('useBackClose navigation vs dismissal history safety', () => {
  beforeEach(() => {
    resetBackCloseForTests()
    window.history.replaceState({}, '', '/transactions')
  })

  it('pops the pushed history sentinel when dismissed in-place without navigation', () => {
    const backSpy = vi.spyOn(window.history, 'back').mockImplementation(() => {})
    render(<Harness />)

    fireEvent.click(screen.getByRole('button', { name: 'Open' }))
    expect(window.history.state?.overlayCloseSentinel).toBe(true)

    fireEvent.click(screen.getByRole('button', { name: 'Close' }))
    expect(backSpy).toHaveBeenCalledTimes(1)
    backSpy.mockRestore()
  })

  it('skips window.history.back() when closing an overlay during route navigation', () => {
    const backSpy = vi.spyOn(window.history, 'back').mockImplementation(() => {})
    render(<Harness closeWithNavigation />)

    fireEvent.click(screen.getByRole('button', { name: 'Open' }))
    expect(window.history.state?.overlayCloseSentinel).toBe(true)

    fireEvent.click(screen.getByRole('button', { name: 'Close' }))
    expect(backSpy).not.toHaveBeenCalled()
    backSpy.mockRestore()
  })
})
