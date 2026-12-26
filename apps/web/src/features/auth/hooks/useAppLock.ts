/**
 * features/auth/hooks/useAppLock.ts — Local PIN application lock hook.
 * Bridges to centralized useAppLockStore (P1-F) with granular selectors.
 *
 * @see Sanchay_spec.md section 12.10, F-073
 */

import { useEffect } from 'react'
import { useAppLockStore } from '../stores/appLockStore'

export function useAppLock() {
  const isReady = useAppLockStore((s) => s.isReady)
  const loadError = useAppLockStore((s) => s.loadError)
  const hasPin = useAppLockStore((s) => s.hasPin)
  const pinLength = useAppLockStore((s) => s.pinLength)
  const hasBiometric = useAppLockStore((s) => s.hasBiometric)
  const biometricEnabled = useAppLockStore((s) => s.biometricEnabled)
  const isLocked = useAppLockStore((s) => s.isLocked)
  const isAppHidden = useAppLockStore((s) => s.isAppHidden)
  const autoLockMinutes = useAppLockStore((s) => s.autoLockMinutes)
  const failedAttempts = useAppLockStore((s) => s.failedAttempts)
  const lockoutUntil = useAppLockStore((s) => s.lockoutUntil)

  const init = useAppLockStore((s) => s.init)
  const setPin = useAppLockStore((s) => s.setPin)
  const enableBiometric = useAppLockStore((s) => s.enableBiometric)
  const disableBiometric = useAppLockStore((s) => s.disableBiometric)
  const verifyBiometricAndUnlock = useAppLockStore((s) => s.verifyBiometricAndUnlock)
  const updateAutoLockMinutes = useAppLockStore((s) => s.updateAutoLockMinutes)
  const removePin = useAppLockStore((s) => s.removePin)
  const verifyAndUnlock = useAppLockStore((s) => s.verifyAndUnlock)
  const lock = useAppLockStore((s) => s.lock)

  useEffect(() => {
    if (!isReady) {
      void init()
    }
  }, [isReady, init])

  return {
    isReady,
    loadError,
    init,
    hasPin,
    pinLength,
    hasBiometric,
    biometricEnabled,
    isLocked,
    isAppHidden,
    autoLockMinutes,
    failedAttempts,
    lockoutUntil,
    setPin,
    enableBiometric,
    disableBiometric,
    verifyBiometricAndUnlock,
    updateAutoLockMinutes,
    removePin,
    verifyAndUnlock,
    lock,
  }
}
