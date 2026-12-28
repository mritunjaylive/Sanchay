import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { render, act, waitFor } from '@testing-library/react'
import React from 'react'

const mockRunAutoBackupOnce = vi.fn(async () => ({
  status: 'skipped' as const,
  reason: 'not_due' as const,
}))

vi.mock('../services/autoBackupService', () => ({
  runAutoBackupOnce: (...args: unknown[]) => mockRunAutoBackupOnce(...(args as [])),
}))

import { useAuthStore } from '../../auth/stores/authStore'
import { useAppLockStore } from '../../auth/stores/appLockStore'
import { useAutoBackupStore } from '../stores/autoBackupStore'
import { useAutoBackupScheduler } from '../hooks/useAutoBackupScheduler'

function SchedulerHost() {
  useAutoBackupScheduler()
  return null
}

describe('useAutoBackupScheduler (unlock + auto-lock resume)', () => {
  beforeEach(() => {
    vi.useFakeTimers({ shouldAdvanceTime: true })
    mockRunAutoBackupOnce.mockClear()
    useAuthStore.setState({
      session: { user: { id: 'user-1' } } as never,
    })
    useAutoBackupStore.setState({
      enabled: true,
      schedule: 'daily',
      keyConfigured: true,
    })
    useAppLockStore.setState({
      isReady: false,
      isLocked: true,
      hasPin: true,
    })
  })

  afterEach(() => {
    vi.useRealTimers()
    vi.restoreAllMocks()
  })

  it('does NOT run while cold-started locked, then runs due backup immediately after unlock', async () => {
    const { unmount } = render(<SchedulerHost />)

    // Lock store finishes loading while app is locked
    await act(async () => {
      useAppLockStore.setState({ isReady: true, isLocked: true })
      await vi.advanceTimersByTimeAsync(2000)
    })
    expect(mockRunAutoBackupOnce).not.toHaveBeenCalled()

    // User enters PIN and unlocks
    await act(async () => {
      useAppLockStore.setState({ isLocked: false })
      await vi.advanceTimersByTimeAsync(50)
    })

    await waitFor(() => {
      expect(mockRunAutoBackupOnce).toHaveBeenCalledTimes(1)
    })
    expect(mockRunAutoBackupOnce).toHaveBeenCalledWith(
      expect.objectContaining({
        trigger: 'resume',
        userId: 'user-1',
        isLocked: false,
        isAppLockReady: true,
      }),
    )

    unmount()
  })

  it('skips resume while auto-locked, then runs due backup after unlocking on resume', async () => {
    // App begins ready and unlocked
    useAppLockStore.setState({ isReady: true, isLocked: false })
    const { unmount } = render(<SchedulerHost />)

    // Consume initial start run
    await act(async () => {
      await vi.advanceTimersByTimeAsync(1300)
    })
    await waitFor(() => {
      expect(mockRunAutoBackupOnce).toHaveBeenCalledTimes(1)
    })
    mockRunAutoBackupOnce.mockClear()

    // Background -> auto-lock engages
    await act(async () => {
      Object.defineProperty(document, 'visibilityState', { value: 'hidden', configurable: true })
      document.dispatchEvent(new Event('visibilitychange'))
      useAppLockStore.setState({ isLocked: true })
    })

    // User resumes app while still locked -> MUST NOT run
    await act(async () => {
      Object.defineProperty(document, 'visibilityState', { value: 'visible', configurable: true })
      document.dispatchEvent(new Event('visibilitychange'))
      await vi.advanceTimersByTimeAsync(2000)
    })
    expect(mockRunAutoBackupOnce).not.toHaveBeenCalled()

    // User unlocks -> runs due backup immediately
    await act(async () => {
      useAppLockStore.setState({ isLocked: false })
      await vi.advanceTimersByTimeAsync(50)
    })
    await waitFor(() => {
      expect(mockRunAutoBackupOnce).toHaveBeenCalledTimes(1)
    })
    expect(mockRunAutoBackupOnce).toHaveBeenCalledWith(
      expect.objectContaining({
        trigger: 'resume',
        userId: 'user-1',
        isLocked: false,
        isAppLockReady: true,
      }),
    )

    unmount()
  })
})
