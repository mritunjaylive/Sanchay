/**
 * ui/useNativeBackButton.ts — Hardware / gesture back-button handler for native Capacitor platforms.
 *
 * Handles `@capacitor/app` `backButton` presses in priority order:
 * 1. Close the top-most open modal, drawer, or bottom sheet via `useBackClose`.
 * 2. On detail/secondary routes with SPA history (`history.state.idx > 0`), call `navigate(-1)`.
 * 3. On detail/secondary routes without history (e.g. cold-opened widget deep link) or any root tab
 *    other than the configured start screen, navigate to `/` (`replace: true`) so Back consistently
 *    returns to the user's start tab before offering app exit.
 * 4. On the start screen with no overlays open, require a double-press within 2 seconds:
 *    first press arms the exit window + shows "Press back again to exit"; second press calls `App.exitApp()`.
 *
 * Also handles Android 13+/16+ predictive back cleanly because `@capacitor/app` registers an enabled
 * AndroidX `OnBackPressedCallback` on `MainActivity` that forwards presses to this listener rather
 * than letting `OnBackInvokedDispatcher` finish the activity immediately on non-root routes.
 *
 * Safe to mount unconditionally inside `AppShell` — no-ops when `isNativePlatform()` is false.
 */

import { useEffect, useRef } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { isNativePlatform } from '../lib/platform'
import { hasOpenOverlays } from './useBackClose'
import { toast } from './Toast'
import { BACK_EXIT_WINDOW_MS, evaluateBackExitArm } from './backExitArm'
import { useSettingsStore, type StartScreen } from '../features/settings/stores/settingsStore'

const ROOT_TABS = new Set([
  '/',
  '/daily',
  '/transactions',
  '/home',
  '/calendar',
  '/stats',
  '/reports/summary',
  '/budget',
  '/budgets',
  '/accounts',
])

export function isRootTabPath(pathname: string): boolean {
  return ROOT_TABS.has(pathname)
}

export function isStartScreenPath(
  pathname: string,
  startScreen: StartScreen = 'daily',
): boolean {
  if (pathname === '/') return true
  if (startScreen === 'daily') {
    return pathname === '/transactions' || pathname === '/daily'
  }
  if (startScreen === 'home') {
    return pathname === '/home'
  }
  if (startScreen === 'calendar') {
    return pathname === '/calendar'
  }
  return false
}

export interface NativeBackActionDeps {
  pathname: string
  startScreen?: StartScreen
  canGoBack: boolean
  lastExitPressAt: number
  now: number
  hasOverlays: () => boolean
  closeTopOverlayViaHistory: () => void
  navigateBack: () => void
  navigateToStart: () => void
  showExitToast: () => void
  exitApp: () => void | Promise<void>
}

export function handleNativeBackPress({
  pathname,
  startScreen = 'daily',
  canGoBack,
  lastExitPressAt,
  now,
  hasOverlays,
  closeTopOverlayViaHistory,
  navigateBack,
  navigateToStart,
  showExitToast,
  exitApp,
}: NativeBackActionDeps): number {
  if (hasOverlays()) {
    closeTopOverlayViaHistory()
    return lastExitPressAt
  }

  if (!isRootTabPath(pathname)) {
    if (canGoBack) {
      navigateBack()
    } else {
      navigateToStart()
    }
    return 0
  }

  if (!isStartScreenPath(pathname, startScreen)) {
    navigateToStart()
    return 0
  }

  const evaluation = evaluateBackExitArm(lastExitPressAt, now, BACK_EXIT_WINDOW_MS)
  if (evaluation.shouldExit) {
    void exitApp()
    return 0
  }

  showExitToast()
  return evaluation.nextLastPressAt
}

export function useNativeBackButton(): void {
  const { t } = useTranslation()
  const { pathname } = useLocation()
  const navigate = useNavigate()
  const startScreen = useSettingsStore((s) => s.startScreen)

  const pathnameRef = useRef(pathname)
  pathnameRef.current = pathname
  const navigateRef = useRef(navigate)
  navigateRef.current = navigate
  const startScreenRef = useRef(startScreen)
  startScreenRef.current = startScreen
  const exitMessageRef = useRef(t('common.pressBackAgainToExit', 'Press back again to exit'))
  exitMessageRef.current = t('common.pressBackAgainToExit', 'Press back again to exit')
  const lastExitPressAtRef = useRef(0)

  useEffect(() => {
    if (!isNativePlatform()) return

    let disposed = false
    let cleanup: (() => void) | undefined

    void (async () => {
      const { App } = await import('@capacitor/app')

      const handle = await App.addListener('backButton', ({ canGoBack }) => {
        const routerIdx = (window.history.state as { idx?: number } | null)?.idx
        const canGoBackInApp = typeof routerIdx === 'number' ? routerIdx > 0 : canGoBack

        lastExitPressAtRef.current = handleNativeBackPress({
          pathname: pathnameRef.current,
          startScreen: startScreenRef.current,
          canGoBack: canGoBackInApp,
          lastExitPressAt: lastExitPressAtRef.current,
          now: Date.now(),
          hasOverlays: hasOpenOverlays,
          closeTopOverlayViaHistory: () => window.history.back(),
          navigateBack: () => navigateRef.current(-1),
          navigateToStart: () => navigateRef.current('/', { replace: true }),
          showExitToast: () =>
            toast.info(exitMessageRef.current, { duration: BACK_EXIT_WINDOW_MS }),
          exitApp: () => App.exitApp(),
        })
      })

      if (disposed) {
        void handle.remove()
      } else {
        cleanup = () => void handle.remove()
      }
    })()

    return () => {
      disposed = true
      cleanup?.()
    }
  }, [])
}
