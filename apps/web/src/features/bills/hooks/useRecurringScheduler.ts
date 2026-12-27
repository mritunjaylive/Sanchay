import { useEffect } from 'react'
import { useAuthStore } from '../../auth/stores/authStore'

/**
 * Automatically triggers recurring transaction materialization:
 * - On initial auth / mount
 * - On visibilitychange -> visible
 * - At local midnight
 * Works completely offline without requiring a network sync.
 *
 * `recurringRepo` is imported dynamically so the recurrence engine and
 * transaction repository stay out of the initial startup bundle.
 */
export function useRecurringScheduler() {
  const userId = useAuthStore((s) => s.session?.user.id)

  useEffect(() => {
    if (!userId) return

    let cancelled = false
    let inFlight: Promise<void> | null = null

    const runMaterialize = () => {
      if (cancelled || inFlight) return
      inFlight = import('../../../db/repositories/recurringRepo')
        .then(({ recurringRepo }) => {
          if (cancelled) return
          return recurringRepo.materializeDueOccurrences(userId).then(() => undefined)
        })
        .catch((err) => {
          console.warn('[Recurring] Failed to materialize due occurrences:', err)
        })
        .finally(() => {
          inFlight = null
        })
    }

    // 1. Defer initial materialization slightly past first paint / store hydration
    const w = window as unknown as {
      requestIdleCallback?: (cb: () => void, opts?: { timeout: number }) => number
      cancelIdleCallback?: (id: number) => void
    }
    let idleId: number | undefined
    let startTimerId: ReturnType<typeof setTimeout> | undefined
    if (typeof w.requestIdleCallback === 'function') {
      idleId = w.requestIdleCallback(runMaterialize, { timeout: 1500 })
    } else {
      startTimerId = setTimeout(runMaterialize, 300)
    }

    // 2. Window becomes visible
    const handleVisibilityChange = () => {
      if (document.visibilityState === 'visible') {
        runMaterialize()
      }
    }
    document.addEventListener('visibilitychange', handleVisibilityChange)

    // 3. Timer for local midnight
    let timerId: ReturnType<typeof setTimeout> | null = null

    const scheduleMidnight = () => {
      const now = new Date()
      const tomorrow = new Date(
        now.getFullYear(),
        now.getMonth(),
        now.getDate() + 1,
        0,
        0,
        2,
      )
      const msUntilMidnight = tomorrow.getTime() - now.getTime()

      timerId = setTimeout(() => {
        runMaterialize()
        scheduleMidnight()
      }, msUntilMidnight)
    }

    scheduleMidnight()

    return () => {
      cancelled = true
      if (idleId !== undefined) w.cancelIdleCallback?.(idleId)
      if (startTimerId !== undefined) clearTimeout(startTimerId)
      document.removeEventListener('visibilitychange', handleVisibilityChange)
      if (timerId !== null) {
        clearTimeout(timerId)
      }
    }
  }, [userId])
}
