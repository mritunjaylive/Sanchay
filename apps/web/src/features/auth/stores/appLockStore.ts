/**
 * features/auth/stores/appLockStore.ts — Centralized App Lock Store (P1-F).
 *
 * Implements:
 * - Shared Zustand store for app lock across App.tsx, LockModal, and Settings
 * - Configurable autoLockMinutes: 0 (Immediately), 0.5 (30s), 1, 2, 5, 10, 15, 30, 60, 120, -1 (Restart only)
 * - Persisted in db.kv ('app_lock_pin_config')
 * - Escalating lockout protection
 * - Safe duration changes: requires current PIN when increasing duration (less secure)
 * - Timing logic on visibilitychange / pagehide / resume with injectable clock
 */

import { create } from 'zustand'
import { db } from '../../../db/db'
import {
  hashPin,
  generateSalt,
  verifyPinWithConfig,
  getLockoutDurationSeconds,
  PBKDF2_ITERATIONS,
  type StoredPinConfig,
  type StoredPinV2,
  type LockoutState,
} from '../../../lib/crypto'
import {
  enrollBiometricLock,
  verifyBiometricUnlock,
} from '../../../lib/webauthn'
import { isNativeAndroid, setNativeScreenPrivacy } from '../../../lib/platform'
import {
  isNativeBiometricAvailable,
  verifyNativeBiometric,
} from '../../../lib/nativeBiometric'

export const PIN_CONFIG_KEY = 'app_lock_pin_config'
export const LOCKOUT_STATE_KEY = 'app_lock_attempt_state'
export const LAST_HIDDEN_KEY = 'app_lock_last_hidden_at'
export const BIOMETRIC_CREDENTIAL_KEY = 'app_lock_biometric_cred_id'
const NATIVE_BIOMETRIC_SENTINEL = 'native-android-biometric'

let _pinMutex: Promise<void> = Promise.resolve()

/** Serializes PIN verification attempts so concurrent calls cannot race past the lockout gate. */
function withPinMutex<T>(fn: () => Promise<T>): Promise<T> {
  const prev = _pinMutex
  let release!: () => void
  _pinMutex = new Promise<void>((resolve) => {
    release = resolve
  })
  return prev.then(fn).finally(() => release())
}

function getMonotonicMs(): number | null {
  return typeof performance !== 'undefined' && typeof performance.now === 'function'
    ? performance.now()
    : null
}

export const AUTO_LOCK_OPTIONS: Array<{ value: number; labelKey: string; defaultLabel: string; isHighRisk?: boolean }> = [
  { value: 0, labelKey: 'settings.lockImmediately', defaultLabel: 'Immediately' },
  { value: 0.5, labelKey: 'settings.lock30Seconds', defaultLabel: '30 seconds' },
  { value: 1, labelKey: 'settings.lock1Minute', defaultLabel: '1 minute' },
  { value: 2, labelKey: 'settings.lock2Minutes', defaultLabel: '2 minutes' },
  { value: 5, labelKey: 'settings.lock5Minutes', defaultLabel: '5 minutes (default)' },
  { value: 10, labelKey: 'settings.lock10Minutes', defaultLabel: '10 minutes' },
  { value: 15, labelKey: 'settings.lock15Minutes', defaultLabel: '15 minutes' },
  { value: 30, labelKey: 'settings.lock30Minutes', defaultLabel: '30 minutes', isHighRisk: true },
  { value: 60, labelKey: 'settings.lock1Hour', defaultLabel: '1 hour', isHighRisk: true },
  { value: 120, labelKey: 'settings.lock2Hours', defaultLabel: '2 hours', isHighRisk: true },
  { value: -1, labelKey: 'settings.lockOnRestart', defaultLabel: 'Only when app restarts', isHighRisk: true },
]

/** Records one failed PIN attempt (escalating lockout) in memory and in IndexedDB. */
async function recordFailedAttempt(
  get: () => AppLockState,
  set: (partial: Partial<AppLockState>) => void,
  now = Date.now(),
  monoNow: number | null = getMonotonicMs(),
): Promise<number> {
  const nextAttempts = get().failedAttempts + 1
  const lockoutDuration = getLockoutDurationSeconds(nextAttempts)
  const nextLockoutUntil = lockoutDuration > 0 ? now + lockoutDuration * 1000 : null
  const nextLockoutMonoUntil =
    lockoutDuration > 0 && monoNow !== null ? monoNow + lockoutDuration * 1000 : null

  set({
    failedAttempts: nextAttempts,
    lockoutUntil: nextLockoutUntil,
    lockoutMonoUntil: nextLockoutMonoUntil,
  })
  await db.kv.put({
    key: LOCKOUT_STATE_KEY,
    value: { failedAttempts: nextAttempts, lockoutUntil: nextLockoutUntil },
  })
  return lockoutDuration
}

export interface AppLockState {
  hasPin: boolean
  pinLength: number | null
  hasBiometric: boolean
  biometricEnabled: boolean
  biometricCredentialId: string | null
  isLocked: boolean
  isAppHidden: boolean
  autoLockMinutes: number
  failedAttempts: number
  lockoutUntil: number | null
  lockoutMonoUntil: number | null
  lastHiddenMonoAt: number | null
  isReady: boolean
  loadError: boolean

  // Actions
  init: (clock?: () => number) => Promise<void>
  setPin: (pin: string, autoLockMinutes?: number) => Promise<void>
  enableBiometric: (userLabel?: string) => Promise<{ success: boolean; error?: string }>
  disableBiometric: () => Promise<void>
  verifyBiometricAndUnlock: () => Promise<boolean>
  updateAutoLockMinutes: (
    newMinutes: number,
    currentPinForVerification?: string,
  ) => Promise<{ success: boolean; error?: string }>
  removePin: (currentPinForVerification?: string) => Promise<{ success: boolean; error?: string }>
  verifyAndUnlock: (pin: string) => Promise<{ success: boolean; lockoutSeconds?: number }>
  lock: () => void
  handleVisibilityChange: (hidden: boolean, clock?: () => number) => Promise<void>
}

let _initialized = false

export const useAppLockStore = create<AppLockState>((set, get) => ({
  hasPin: false,
  pinLength: null,
  hasBiometric: false,
  biometricEnabled: false,
  biometricCredentialId: null,
  isLocked: false,
  isAppHidden: false,
  autoLockMinutes: 5,
  failedAttempts: 0,
  lockoutUntil: null,
  lockoutMonoUntil: null,
  lastHiddenMonoAt: null,
  isReady: false,
  loadError: false,

  init: async (clock = Date.now) => {
    try {
      const [pinEntry, lockoutEntry, biometricEntry] = await Promise.all([
        db.kv.get(PIN_CONFIG_KEY),
        db.kv.get(LOCKOUT_STATE_KEY),
        db.kv.get(BIOMETRIC_CREDENTIAL_KEY),
      ])

      const now = clock()

      if (pinEntry?.value) {
        const config = pinEntry.value as StoredPinConfig
        const autoLockMinutes = config.autoLockMinutes ?? 5
        const pinLength =
          typeof config.pinLength === 'number' && config.pinLength >= 4 && config.pinLength <= 6
            ? config.pinLength
            : null
        const biometricCredId =
          typeof biometricEntry?.value === 'string' && biometricEntry.value.length > 0
            ? biometricEntry.value
            : null
        set({
          hasPin: true,
          pinLength,
          hasBiometric: Boolean(biometricCredId),
          biometricEnabled: Boolean(biometricCredId),
          biometricCredentialId: biometricCredId,
          isLocked: true, // Always lock on cold start if PIN is configured
          autoLockMinutes,
          loadError: false,
        })
        void setNativeScreenPrivacy(true)
      } else {
        set({
          hasPin: false,
          pinLength: null,
          hasBiometric: false,
          biometricEnabled: false,
          biometricCredentialId: null,
          isLocked: false,
          loadError: false,
        })
        void setNativeScreenPrivacy(false)
      }

      if (lockoutEntry?.value) {
        const state = lockoutEntry.value as LockoutState
        set({ failedAttempts: state.failedAttempts || 0 })
        if (state.lockoutUntil && state.lockoutUntil > now) {
          set({ lockoutUntil: state.lockoutUntil })
        } else {
          set({ lockoutUntil: null })
        }
      }

      // Register global lifecycle listeners once
      if (!_initialized && typeof window !== 'undefined') {
        _initialized = true

        const onHidden = () => {
          void get().handleVisibilityChange(true)
        }
        const onVisible = () => {
          void get().handleVisibilityChange(false)
        }

        document.addEventListener('visibilitychange', () => {
          if (document.visibilityState === 'hidden') {
            onHidden()
          } else if (document.visibilityState === 'visible') {
            onVisible()
          }
        })

        window.addEventListener('pagehide', onHidden)
        // `freeze` is dispatched on the document, not the window
        document.addEventListener('freeze', onHidden)
      }
    } catch (err) {
      console.error('Failed to initialize appLockStore:', err)
      // Fail closed: keep sensitive screens blocked when lock configuration cannot be read.
      set({
        hasPin: true,
        isLocked: true,
        loadError: true,
      })
      void setNativeScreenPrivacy(true)
    } finally {
      set({ isReady: true })
    }
  },

  handleVisibilityChange: async (hidden: boolean, clock = Date.now) => {
    const { hasPin, isLocked, autoLockMinutes, lastHiddenMonoAt } = get()
    if (!hasPin) return

    const now = clock()
    const monoNow = clock === Date.now ? getMonotonicMs() : null

    if (hidden) {
      set({ isAppHidden: true, lastHiddenMonoAt: monoNow })
      await db.kv.put({ key: LAST_HIDDEN_KEY, value: now })
      if (autoLockMinutes === 0) {
        set({ isLocked: true })
      }
    } else {
      set({ isAppHidden: false })
      if (isLocked) return

      if (autoLockMinutes === -1) {
        return
      }

      const lastHiddenEntry = await db.kv.get(LAST_HIDDEN_KEY)
      const lastHiddenAt = (lastHiddenEntry?.value as number | undefined) ?? null

      if (!lastHiddenAt) {
        set({ isLocked: true })
        return
      }

      const wallElapsedMs = now - lastHiddenAt
      const monoElapsedMs =
        monoNow !== null && lastHiddenMonoAt !== null ? monoNow - lastHiddenMonoAt : 0
      // Defeat backward system clock tampering by locking if clock went backward (< 0) or monotonic timer elapsed
      const effectiveElapsedMs =
        wallElapsedMs < 0 ? Number.MAX_SAFE_INTEGER : Math.max(wallElapsedMs, monoElapsedMs)
      const thresholdMs = autoLockMinutes * 60_000

      if (effectiveElapsedMs >= thresholdMs) {
        set({ isLocked: true })
      }
    }
  },

  setPin: async (pin: string, autoLockMinutes = 5) => {
    const salt = generateSalt()
    const hash = await hashPin(pin, salt, PBKDF2_ITERATIONS)
    const config: StoredPinV2 = {
      v: 2,
      iterations: PBKDF2_ITERATIONS,
      salt,
      hash,
      pinLength: pin.length,
      autoLockMinutes,
    }

    await Promise.all([
      db.kv.put({ key: PIN_CONFIG_KEY, value: config }),
      db.kv.delete(LOCKOUT_STATE_KEY),
      db.kv.delete(LAST_HIDDEN_KEY),
    ])

    set({
      hasPin: true,
      pinLength: pin.length,
      isLocked: false,
      autoLockMinutes,
      failedAttempts: 0,
      lockoutUntil: null,
      lockoutMonoUntil: null,
      loadError: false,
    })
    void setNativeScreenPrivacy(true)
  },

  enableBiometric: async (userLabel = 'Sanchay User') => {
    if (!get().hasPin) {
      return { success: false, error: 'pin_required_first' }
    }
    try {
      let credId: string
      if (isNativeAndroid()) {
        const available = await isNativeBiometricAvailable()
        if (!available) {
          return {
            success: false,
            error: 'Biometric authentication is not available on this device',
          }
        }
        const ok = await verifyNativeBiometric('Verify your fingerprint or face to enable biometric unlock')
        if (!ok) {
          return {
            success: false,
            error: 'Biometric verification was cancelled or failed',
          }
        }
        credId = NATIVE_BIOMETRIC_SENTINEL
      } else {
        credId = await enrollBiometricLock(userLabel)
      }
      await db.kv.put({ key: BIOMETRIC_CREDENTIAL_KEY, value: credId })
      set({ hasBiometric: true, biometricEnabled: true, biometricCredentialId: credId })
      return { success: true }
    } catch (err) {
      return {
        success: false,
        error: err instanceof Error ? err.message : 'Biometric enrollment failed',
      }
    }
  },

  disableBiometric: async () => {
    await db.kv.delete(BIOMETRIC_CREDENTIAL_KEY)
    set({ hasBiometric: false, biometricEnabled: false, biometricCredentialId: null })
  },

  verifyBiometricAndUnlock: async () => {
    const { biometricEnabled, biometricCredentialId, lockoutUntil, lockoutMonoUntil } = get()
    const now = Date.now()
    const monoNow = getMonotonicMs()
    if (
      (!biometricEnabled && !biometricCredentialId) ||
      (lockoutUntil && now < lockoutUntil) ||
      (lockoutMonoUntil && monoNow !== null && monoNow < lockoutMonoUntil)
    ) {
      return false
    }
    const verified = isNativeAndroid()
      ? await verifyNativeBiometric()
      : biometricCredentialId
        ? await verifyBiometricUnlock(biometricCredentialId)
        : false
    if (verified) {
      set({
        isLocked: false,
        failedAttempts: 0,
        lockoutUntil: null,
        lockoutMonoUntil: null,
        lastHiddenMonoAt: null,
      })
      await Promise.all([
        db.kv.delete(LOCKOUT_STATE_KEY),
        db.kv.delete(LAST_HIDDEN_KEY),
      ])
    }
    return verified
  },

  updateAutoLockMinutes: (newMinutes: number, currentPinForVerification?: string) =>
    withPinMutex(async () => {
      const { autoLockMinutes } = get()
      const entry = await db.kv.get(PIN_CONFIG_KEY)
      if (!entry?.value) {
        return { success: false, error: 'no_pin_set' }
      }

      const config = entry.value as StoredPinConfig

      // If increasing duration or setting to -1 (less secure), require verification
      const isIncreasing =
        (newMinutes === -1 && autoLockMinutes !== -1) ||
        (newMinutes !== -1 && autoLockMinutes !== -1 && newMinutes > autoLockMinutes)

      if (isIncreasing) {
        if (!currentPinForVerification) {
          return { success: false, error: 'pin_required' }
        }
        const { lockoutUntil, lockoutMonoUntil } = get()
        const monoNow = getMonotonicMs()
        if (
          (lockoutUntil && Date.now() < lockoutUntil) ||
          (lockoutMonoUntil && monoNow !== null && monoNow < lockoutMonoUntil)
        ) {
          return { success: false, error: 'locked_out' }
        }
        const { isValid } = await verifyPinWithConfig(currentPinForVerification, config)
        if (!isValid) {
          await recordFailedAttempt(get, set)
          return { success: false, error: 'invalid_pin' }
        }
      }

      const updatedConfig: StoredPinConfig = {
        ...config,
        autoLockMinutes: newMinutes,
      }

      await db.kv.put({ key: PIN_CONFIG_KEY, value: updatedConfig })
      set({ autoLockMinutes: newMinutes })
      return { success: true }
    }),

  removePin: (currentPinForVerification?: string) =>
    withPinMutex(async () => {
      const entry = await db.kv.get(PIN_CONFIG_KEY)
      if (entry?.value) {
        if (!currentPinForVerification) {
          return { success: false, error: 'pin_required' }
        }
        const { lockoutUntil, lockoutMonoUntil } = get()
        const monoNow = getMonotonicMs()
        if (
          (lockoutUntil && Date.now() < lockoutUntil) ||
          (lockoutMonoUntil && monoNow !== null && monoNow < lockoutMonoUntil)
        ) {
          return { success: false, error: 'locked_out' }
        }
        const config = entry.value as StoredPinConfig
        const { isValid } = await verifyPinWithConfig(currentPinForVerification, config)
        if (!isValid) {
          await recordFailedAttempt(get, set)
          return { success: false, error: 'invalid_pin' }
        }
      }

      await Promise.all([
        db.kv.delete(PIN_CONFIG_KEY),
        db.kv.delete(LOCKOUT_STATE_KEY),
        db.kv.delete(LAST_HIDDEN_KEY),
        db.kv.delete(BIOMETRIC_CREDENTIAL_KEY),
      ])

      set({
        hasPin: false,
        pinLength: null,
        hasBiometric: false,
        biometricEnabled: false,
        biometricCredentialId: null,
        isLocked: false,
        autoLockMinutes: 5,
        failedAttempts: 0,
        lockoutUntil: null,
        lockoutMonoUntil: null,
        loadError: false,
      })
      void setNativeScreenPrivacy(false)

      return { success: true }
    }),

  verifyAndUnlock: (pin: string) =>
    withPinMutex(async () => {
      const { lockoutUntil, lockoutMonoUntil } = get()
      const now = Date.now()
      const monoNow = getMonotonicMs()

      const monoRemaining =
        lockoutMonoUntil && monoNow !== null && monoNow < lockoutMonoUntil
          ? Math.ceil((lockoutMonoUntil - monoNow) / 1000)
          : 0
      const wallRemaining =
        lockoutUntil && now < lockoutUntil ? Math.ceil((lockoutUntil - now) / 1000) : 0
      const activeRemaining = Math.max(wallRemaining, monoRemaining)

      if (activeRemaining > 0) {
        return { success: false, lockoutSeconds: activeRemaining }
      }

      let entry: { key: string; value: unknown } | undefined
      try {
        entry = await db.kv.get(PIN_CONFIG_KEY)
      } catch {
        set({ hasPin: true, isLocked: true, loadError: true })
        return { success: false }
      }
      if (!entry?.value) {
        if (get().loadError) {
          set({ hasPin: true, isLocked: true })
          return { success: false }
        }
        set({ isLocked: false })
        return { success: true }
      }

      const config = entry.value as StoredPinConfig
      const { isValid, needsMigration } = await verifyPinWithConfig(pin, config)

      if (isValid) {
        set({
          isLocked: false,
          pinLength: pin.length,
          failedAttempts: 0,
          lockoutUntil: null,
          lockoutMonoUntil: null,
          lastHiddenMonoAt: null,
        })
        await Promise.all([
          db.kv.delete(LOCKOUT_STATE_KEY),
          db.kv.delete(LAST_HIDDEN_KEY),
        ])

        // Upgrade legacy v1 hash or backfill pinLength metadata seamlessly on successful unlock
        if (needsMigration || config.pinLength !== pin.length) {
          const newSalt = needsMigration ? generateSalt() : config.salt
          const newHash = needsMigration
            ? await hashPin(pin, newSalt, PBKDF2_ITERATIONS)
            : config.hash
          const upgradedConfig: StoredPinV2 = {
            v: 2,
            iterations: needsMigration
              ? PBKDF2_ITERATIONS
              : config.v === 2
                ? config.iterations
                : PBKDF2_ITERATIONS,
            salt: newSalt,
            hash: newHash,
            pinLength: pin.length,
            autoLockMinutes: config.autoLockMinutes ?? 5,
          }
          await db.kv.put({ key: PIN_CONFIG_KEY, value: upgradedConfig })
        }

        return { success: true }
      } else {
        const lockoutDuration = await recordFailedAttempt(get, set, now, monoNow)
        return { success: false, lockoutSeconds: lockoutDuration }
      }
    }),

  lock: () => set({ isLocked: true }),
}))
