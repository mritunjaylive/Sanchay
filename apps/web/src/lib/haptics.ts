/**
 * lib/haptics.ts — Safe wrapper around the Web Vibration API (`navigator.vibrate`).
 *
 * No-ops gracefully on unsupported platforms (desktop, iOS Safari) and when
 * the user prefers reduced motion.
 */

function canVibrate(): boolean {
  if (typeof navigator === 'undefined' || typeof navigator.vibrate !== 'function') {
    return false
  }
  if (
    typeof window !== 'undefined' &&
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(prefers-reduced-motion: reduce)').matches
  ) {
    return false
  }
  return true
}

function trigger(pattern: number | number[]): void {
  if (!canVibrate()) return
  try {
    navigator.vibrate(pattern)
  } catch {
    // Ignore security/gesture errors when browser blocks vibration
  }
}

export function lightTap(): void {
  trigger(10)
}

export function mediumTap(): void {
  trigger(20)
}

export function errorVibrate(): void {
  trigger([30, 50, 30])
}
