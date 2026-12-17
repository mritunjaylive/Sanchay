export const BACK_EXIT_WINDOW_MS = 2000

export interface BackExitArmEvaluation {
  shouldExit: boolean
  nextLastPressAt: number
}

/**
 * Evaluates a two-press "Press back again to exit" confirmation window.
 * Shared by Capacitor Android `useNativeBackButton` and standalone PWA `useBackExitGuard`.
 */
export function evaluateBackExitArm(
  lastPressAt: number,
  now: number,
  windowMs: number = BACK_EXIT_WINDOW_MS,
): BackExitArmEvaluation {
  if (lastPressAt > 0 && now - lastPressAt <= windowMs) {
    return { shouldExit: true, nextLastPressAt: 0 }
  }
  return { shouldExit: false, nextLastPressAt: now }
}
