import { describe, it, expect, vi } from 'vitest'
import { render, screen, fireEvent } from '@testing-library/react'
import { TimeInput, parseTime24, formatTime24, formatTime12Display } from '../TimeInput'

describe('TimeInput', () => {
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
})
