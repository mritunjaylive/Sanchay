import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  isNativeBiometricAvailable,
  verifyNativeBiometric,
} from '../nativeBiometric'

const mockIsAvailable = vi.fn()
const mockVerifyIdentity = vi.fn()

vi.mock('@capgo/capacitor-native-biometric', () => ({
  NativeBiometric: {
    isAvailable: (...args: unknown[]) => mockIsAvailable(...args),
    verifyIdentity: (...args: unknown[]) => mockVerifyIdentity(...args),
  },
}))

describe('nativeBiometric.ts', () => {
  const originalCapacitor = (window as Window & { Capacitor?: unknown }).Capacitor

  beforeEach(() => {
    vi.clearAllMocks()
  })

  afterEach(() => {
    if (originalCapacitor === undefined) {
      delete (window as Window & { Capacitor?: unknown }).Capacitor
    } else {
      ;(window as Window & { Capacitor?: unknown }).Capacitor = originalCapacitor
    }
  })

  it('returns false on web without calling native biometric plugin', async () => {
    delete (window as Window & { Capacitor?: unknown }).Capacitor

    expect(await isNativeBiometricAvailable()).toBe(false)
    expect(await verifyNativeBiometric()).toBe(false)
    expect(mockIsAvailable).not.toHaveBeenCalled()
    expect(mockVerifyIdentity).not.toHaveBeenCalled()
  })

  it('checks availability and unlocks on native Android when verification succeeds', async () => {
    ;(window as Window & { Capacitor?: unknown }).Capacitor = {
      getPlatform: () => 'android',
      isNativePlatform: () => true,
    }
    mockIsAvailable.mockResolvedValue({ isAvailable: true })
    mockVerifyIdentity.mockResolvedValue(undefined)

    expect(await isNativeBiometricAvailable()).toBe(true)
    expect(await verifyNativeBiometric('Confirm identity')).toBe(true)
    expect(mockVerifyIdentity).toHaveBeenCalledWith(
      expect.objectContaining({
        reason: 'Confirm identity',
        title: 'Unlock Sanchay',
        negativeButtonText: 'Use PIN',
      }),
    )
  })

  it('returns false for automatic PIN fallback when user cancels or verification fails', async () => {
    ;(window as Window & { Capacitor?: unknown }).Capacitor = {
      getPlatform: () => 'android',
      isNativePlatform: () => true,
    }
    mockVerifyIdentity.mockRejectedValue(new Error('User canceled'))

    expect(await verifyNativeBiometric()).toBe(false)
  })
})
