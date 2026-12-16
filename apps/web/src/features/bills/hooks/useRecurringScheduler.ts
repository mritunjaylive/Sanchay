import { useEffect } from 'react'
import { recurringRepo } from '../../../db/repositories/recurringRepo'
import { useAuthStore } from '../../auth/stores/authStore'

/**
 * Automatically triggers recurring transaction materialization:
 * - On initial auth / mount
 * - On visibilitychange -> visible
 * - At local midnight
 * Works completely offline without requiring a network sync.
 */
export function useRecurringScheduler() {
  const userId = useAuthStore((s) => s.session?.user.id)

  useEffect(() => {
    if (!userId) return

    // 1. Defer initial materialization slightly past first paint / store hydration
    const w = window as unknown as {
      requestIdleCallback?: (cb: () => void, opts?: { timeout: number }) => number
      cancelIdleCallback?: (id: number) => void
    }
    let idleId: number | undefined
    let startTimerId: ReturnType<typeof setTimeout> | undefined
    const runInitial = () => {
      void recurringRepo.materializeDueOccurrences(userId)
    }
    if (typeof w.requestIdleCallback === 'function') {
      idleId = w.requestIdleCallback(runInitial, { timeout: 1500 })
    } else {
      startTimerId = setTimeout(runInitial, 300)
    }

    // 2. Window becomes visible
    const handleVisibilityChange = () => {
      if (document.visibilityState === 'visible') {
        void recurringRepo.materializeDueOccurrences(userId)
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
        2
      )
      const msUntilMidnight = tomorrow.getTime() - now.getTime()

      timerId = setTimeout(() => {
        void recurringRepo.materializeDueOccurrences(userId)
        scheduleMidnight()
      }, msUntilMidnight)
    }

    scheduleMidnight()

    return () => {
      if (idleId !== undefined) w.cancelIdleCallback?.(idleId)
      if (startTimerId !== undefined) clearTimeout(startTimerId)
      document.removeEventListener('visibilitychange', handleVisibilityChange)
      if (timerId !== null) {
        clearTimeout(timerId)
      }
    }
  }, [userId])
}
