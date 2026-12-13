import { useState } from 'react'
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, fireEvent, act, cleanup } from '@testing-library/react'
import { TimeInput, parseTime24, formatTime24, formatTime12Display } from '../TimeInput'
import { Modal } from '../Modal'
import { resetBackCloseForTests } from '../useBackClose'

describe('TimeInput', () => {
  beforeEach(() => {
    resetBackCloseForTests()
  })

  afterEach(() => {
    cleanup()
    resetBackCloseForTests()
  })
  it('converts cleanly between 24-hour storage strings and 12-hour display', () => {
    expect(parseTime24('23:50')).toEqual({ hour12: 11, minute: 50, period: 'PM' })
    expect(parseTime24('00:05')).toEqual({ hour12: 12, minute: 5, period: 'AM' })
    expect(parseTime24('12:30')).toEqual({ hour12: 12, minute: 30, period: 'PM' })

    expect(formatTime24(11, 50, 'PM')).toBe('23:50')
    expect(formatTime24(12, 5, 'AM')).toBe('00:05')
    expect(formatTime24(12, 30, 'PM')).toBe('12:30')

    expect(formatTime12Display('23:50')).toBe('11:50 PM')
    expect(formatTime12Display('')).toBe('')
  })

  it('opens clock dial modal, auto-advances from hour to minute dial, and invokes onChange on Set', () => {
    const onChange = vi.fn()
    render(<TimeInput aria-label="Time" value="09:15" onChange={onChange} />)

    const trigger = screen.getByRole('button', { name: 'Time' })
    expect(trigger).toHaveTextContent('9:15 AM')

    fireEvent.click(trigger)
    expect(screen.getByRole('dialog')).toBeInTheDocument()

    // Starts in hour clock dial (1..12)
    expect(screen.getByRole('button', { name: '11' })).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: '11' }))

    // Auto-advances to minute clock dial (00..55)
    expect(screen.getByRole('button', { name: '50' })).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: '50' }))

    fireEvent.click(screen.getByRole('button', { name: 'PM' }))
    fireEvent.click(screen.getByRole('button', { name: 'Set' }))

    expect(onChange).toHaveBeenCalledWith('23:50')
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  })

  it('supports switching to keyboard mode, Clear action, and allowClear=false', () => {
    const onChange = vi.fn()
    const { rerender } = render(<TimeInput aria-label="Time" value="14:00" onChange={onChange} />)

    fireEvent.click(screen.getByRole('button', { name: 'Time' }))
    fireEvent.click(screen.getByRole('button', { name: /switch to keyboard input/i }))
    fireEvent.change(screen.getByLabelText(/minute input/i), { target: { value: '47' } })
    fireEvent.click(screen.getByRole('button', { name: 'Set' }))
    expect(onChange).toHaveBeenCalledWith('14:47')

    fireEvent.click(screen.getByRole('button', { name: 'Time' }))
    fireEvent.click(screen.getByRole('button', { name: 'Clear' }))
    expect(onChange).toHaveBeenCalledWith('')

    rerender(
      <TimeInput aria-label="Time" value="14:00" allowClear={false} onChange={onChange} />,
    )
    fireEvent.click(screen.getByRole('button', { name: 'Time' }))
    expect(screen.queryByRole('button', { name: 'Clear' })).not.toBeInTheDocument()
  })

  it('keeps parent Modal open when TimeInput Set or Escape closes the nested clock modal', async () => {
    const onParentClose = vi.fn()
    const backSpy = vi.spyOn(window.history, 'back').mockImplementation(() => {
      // Simulate real browser behavior where history.back() asynchronously dispatches popstate
      window.setTimeout(() => {
        window.dispatchEvent(new PopStateEvent('popstate'))
      }, 0)
    })

    function NestedHost() {
      const [time, setTime] = useState('09:15')
      return (
        <Modal isOpen={true} onClose={onParentClose} title="Quick Transaction">
          <TimeInput aria-label="Time" value={time} onChange={setTime} />
        </Modal>
      )
    }

    try {
      render(<NestedHost />)
      expect(screen.getByText('Quick Transaction')).toBeInTheDocument()

      // Open nested TimeInput dialog and pick 11:50 PM -> click Set
      fireEvent.click(screen.getByRole('button', { name: 'Time' }))
      expect(screen.getByText('Select Time')).toBeInTheDocument()
      fireEvent.click(screen.getByRole('button', { name: '11' }))
      fireEvent.click(screen.getByRole('button', { name: '50' }))
      fireEvent.click(screen.getByRole('button', { name: 'PM' }))
      fireEvent.click(screen.getByRole('button', { name: 'Set' }))

      await act(async () => {
        await new Promise((r) => setTimeout(r, 20))
      })

      expect(backSpy).toHaveBeenCalledTimes(1)
      expect(onParentClose).not.toHaveBeenCalled()
      expect(screen.getByText('Quick Transaction')).toBeInTheDocument()
      expect(screen.getByRole('button', { name: 'Time' })).toHaveTextContent('11:50 PM')

      // Opening TimeInput again and pressing Escape only closes TimeInput, not the parent modal
      fireEvent.click(screen.getByRole('button', { name: 'Time' }))
      expect(screen.getByText('Select Time')).toBeInTheDocument()
      fireEvent.keyDown(window, { key: 'Escape' })
      await act(async () => {
        await new Promise((r) => setTimeout(r, 20))
      })

      expect(onParentClose).not.toHaveBeenCalled()
      expect(screen.queryByText('Select Time')).not.toBeInTheDocument()
      expect(screen.getByText('Quick Transaction')).toBeInTheDocument()

      // Opening TimeInput and pressing browser Back closes only TimeInput
      fireEvent.click(screen.getByRole('button', { name: 'Time' }))
      expect(screen.getByText('Select Time')).toBeInTheDocument()
      act(() => {
        window.dispatchEvent(new PopStateEvent('popstate'))
      })
      await act(async () => {
        await new Promise((r) => setTimeout(r, 20))
      })

      expect(onParentClose).not.toHaveBeenCalled()
      expect(screen.queryByText('Select Time')).not.toBeInTheDocument()
      expect(screen.getByText('Quick Transaction')).toBeInTheDocument()
    } finally {
      backSpy.mockRestore()
    }
  })
})
