/**
 * ui/useNativeBackButton.ts — Hardware / gesture back-button handler for native Capacitor platforms.
 *
 * Handles `@capacitor/app` `backButton` presses in priority order:
 * 1. Close the top-most open modal, drawer, or bottom sheet via `useBackClose`.
 * 2. If not on a root tab and history can go back, call `navigate(-1)`.
 * 3. On a root tab with no modals open, minimize the app (`App.minimizeApp()`).
 *
 * Safe to mount unconditionally inside `AppShell` — no-ops when `isNativePlatform()` is false.
 */

import { useEffect, useRef } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import { isNativePlatform } from '../lib/platform'
import { hasOpenOverlays } from './useBackClose'

const ROOT_TABS = new Set([
  '/',
  '/daily',
  '/transactions',
  '/home',
  '/stats',
  '/reports/summary',
  '/budget',
  '/budgets',
  '/accounts',
])

export function isRootTabPath(pathname: string): boolean {
  return ROOT_TABS.has(pathname)
}

export interface NativeBackActionDeps {
  pathname: string
  canGoBack: boolean
  hasOverlays: () => boolean
  closeTopOverlayViaHistory: () => void
  navigateBack: () => void
  minimizeApp: () => void | Promise<void>
}

export function handleNativeBackPress({
  pathname,
  canGoBack,
  hasOverlays,
  closeTopOverlayViaHistory,
  navigateBack,
  minimizeApp,
}: NativeBackActionDeps): void {
  if (hasOverlays()) {
    closeTopOverlayViaHistory()
    return
  }

  if (!isRootTabPath(pathname) && canGoBack) {
    navigateBack()
    return
  }

  void minimizeApp()
}

export function useNativeBackButton(): void {
  const { pathname } = useLocation()
  const navigate = useNavigate()
  const pathnameRef = useRef(pathname)
  pathnameRef.current = pathname
  const navigateRef = useRef(navigate)
  navigateRef.current = navigate

  useEffect(() => {
    if (!isNativePlatform()) return

    let disposed = false
    let cleanup: (() => void) | undefined

    void (async () => {
      const { App } = await import('@capacitor/app')

      const handle = await App.addListener('backButton', ({ canGoBack }) => {
        handleNativeBackPress({
          pathname: pathnameRef.current,
          canGoBack: canGoBack || window.history.length > 1,
          hasOverlays: hasOpenOverlays,
          closeTopOverlayViaHistory: () => window.history.back(),
          navigateBack: () => navigateRef.current(-1),
          minimizeApp: () => App.minimizeApp(),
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
