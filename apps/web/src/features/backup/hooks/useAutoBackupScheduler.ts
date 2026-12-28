import { useEffect, useRef } from 'react'
import { isNativePlatform } from '../../../lib/platform'
import { useAuthStore } from '../../auth/stores/authStore'
import { useAppLockStore } from '../../auth/stores/appLockStore'
import { useAutoBackupStore } from '../stores/autoBackupStore'

/**
 * Runs due automatic encrypted backups:
 * - On app start (once app lock is ready and unlocked)
 * - Immediately after a successful unlock (cold start locked or resume with auto-lock)
 * - On resume (`visibilitychange` -> visible, and Capacitor `appStateChange`)
 *
 * Strictly skips when locked, when lock state is not ready, when disabled,
 * when not due, or when another run is already in flight.
 * Dynamically imports `autoBackupService` to keep the startup bundle lean.
 */
export function useAutoBackupScheduler() {
  const userId = useAuthStore((s) => s.session?.user?.id ?? null)
  const isAppLockReady = useAppLockStore((s) => s.isReady)
  const isLocked = useAppLockStore((s) => s.isLocked)
  const enabled = useAutoBackupStore((s) => s.enabled)
  const wasLockedRef = useRef(false)

  useEffect(() => {
    if (!isAppLockReady) return
    if (isLocked) {
      wasLockedRef.current = true
      return
    }
    if (!enabled) {
      wasLockedRef.current = false
      return
    }

    const justUnlocked = wasLockedRef.current
    wasLockedRef.current = false

    let cancelled = false
    let removeNativeListener: (() => void) | undefined

    const trigger = (kind: 'start' | 'resume') => {
      if (cancelled) return
      void import('../services/autoBackupService')
        .then(({ runAutoBackupOnce }) => {
          if (cancelled) return
          return runAutoBackupOnce({
            trigger: kind,
            userId,
            isLocked: false,
            isAppLockReady: true,
          })
        })
        .catch(() => {})
    }

    // After a successful unlock, check immediately; on cold unlocked start, defer slightly past first paint.
    const delayMs = justUnlocked ? 0 : 1200
    const startTimer = setTimeout(() => trigger(justUnlocked ? 'resume' : 'start'), delayMs)

    const onVisibility = () => {
      if (document.visibilityState === 'visible') {
        trigger('resume')
      }
    }
    document.addEventListener('visibilitychange', onVisibility)

    if (isNativePlatform()) {
      void import('@capacitor/app')
        .then(({ App }) =>
          App.addListener('appStateChange', (state) => {
            if (state.isActive) trigger('resume')
          }),
        )
        .then((handle) => {
          if (cancelled) {
            void handle.remove()
          } else {
            removeNativeListener = () => {
              void handle.remove()
            }
          }
        })
        .catch(() => {})
    }

    return () => {
      cancelled = true
      clearTimeout(startTimer)
      document.removeEventListener('visibilitychange', onVisibility)
      removeNativeListener?.()
    }
  }, [enabled, isAppLockReady, isLocked, userId])
}
