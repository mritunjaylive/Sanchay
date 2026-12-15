/**
 * ui/useNativeBackButton.ts — Hardware back-button handler for native (Capacitor) platforms.
 *
 * Listens to the `@capacitor/app` `backButton` event. When overlays are open,
 * fires `window.history.back()` so the existing popstate handler in
 * useBackClose pops the top overlay through its normal LIFO path (preserving
 * sentinel cleanup). When no overlay is open, the same call navigates back
 * through browser/app history.
 *
 * The hook is a no-op on web — `isNativePlatform()` guards internally so it
 * is safe to call unconditionally from AppShell.
 *
 * Validates: Requirement 7.2
 */

import { useEffect } from 'react'
import { isNativePlatform } from '../lib/platform'

export function useNativeBackButton() {
  useEffect(() => {
    if (!isNativePlatform()) return

    let cleanup: (() => void) | undefined

    void (async () => {
      const { App } = await import('@capacitor/app')

      const handle = await App.addListener('backButton', () => {
        // Always delegate to window.history.back():
        //  - If overlays are open, the useBackClose popstate handler closes the top one.
        //  - If no overlay is open, the app/browser navigates back normally.
        window.history.back()
      })

      cleanup = () => void handle.remove()
    })()

    return () => {
      cleanup?.()
    }
  }, [])
}
