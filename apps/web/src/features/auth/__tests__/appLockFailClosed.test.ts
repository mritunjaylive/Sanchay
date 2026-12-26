import { afterEach, describe, expect, it, vi } from 'vitest'
import { db } from '../../../db/db'
import { useAppLockStore } from '../stores/appLockStore'

describe('appLockStore fail-closed behavior', () => {
  afterEach(() => {
    vi.restoreAllMocks()
    useAppLockStore.setState({
      hasPin: false,
      pinLength: null,
      isLocked: false,
      isReady: false,
      loadError: false,
      failedAttempts: 0,
      lockoutUntil: null,
      lockoutMonoUntil: null,
    })
  })

  it('fails closed when PIN config cannot be read during init', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    vi.spyOn(db.kv, 'get').mockRejectedValue(new Error('IndexedDB unavailable'))

    await useAppLockStore.getState().init()

    const state = useAppLockStore.getState()
    expect(state.isReady).toBe(true)
    expect(state.hasPin).toBe(true)
    expect(state.isLocked).toBe(true)
    expect(state.loadError).toBe(true)
  })

  it('refuses to unlock while loadError is active and no PIN config is readable', async () => {
    useAppLockStore.setState({
      hasPin: true,
      isLocked: true,
      isReady: true,
      loadError: true,
    })
    vi.spyOn(db.kv, 'get').mockResolvedValue(undefined)

    const result = await useAppLockStore.getState().verifyAndUnlock('1234')

    expect(result.success).toBe(false)
    expect(useAppLockStore.getState().isLocked).toBe(true)
  })
})
