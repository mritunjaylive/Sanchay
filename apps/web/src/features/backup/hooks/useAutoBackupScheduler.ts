import { useEffect } from 'react'
import { isNativePlatform } from '../../../lib/platform'
import { useAuthStore } from '../../auth/stores/authStore'
import { useAppLock } from '../../auth/hooks/useAppLock'
import { useAutoBackupStore } from '../stores/autoBackupStore'

/**
 * Runs due automatic encrypted backups:
 * - On app start (once app lock is ready and unlocked)
 * - On resume (`visibilitychange` -> visible, and Capacitor `appStateChange`)
 *
 * Strictly skips when locked, when disabled, when not due, or when already running.
 * Dynamically imports `autoBackupService` to keep the startup bundle lean.
 */
export function useAutoBackupScheduler() {
  const userId = useAuthStore((s) => s.session?.user?.id ?? null)
  const { isReady: isAppLockReady, isLocked } = useAppLock()
  const enabled = useAutoBackupStore((s) => s.enabled)

  useEffect(() => {
    if (!enabled || !isAppLockReady || isLocked) return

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

    // Defer start check slightly past initial paint and hydration
    const startTimer = setTimeout(() => trigger('start'), 1200)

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
