/**
 * ui/useNativeStatusBar.ts
 *
 * Dynamically imports @capacitor/status-bar and synchronises the status-bar
 * style/colour with the active app theme.  Only runs when the app is executing
 * inside a native Capacitor shell (`isNativePlatform() === true`); on the web
 * the import will fail silently (the plugin is not present in the browser
 * environment).
 */

import { useEffect } from 'react'
import { isNativePlatform } from '../lib/platform'
import { useSettingsStore } from '../features/settings/stores/settingsStore'

async function applyNativeStatusBar(isDark: boolean): Promise<void> {
  try {
    const { StatusBar, Style } = await import('@capacitor/status-bar')
    await StatusBar.setStyle({ style: isDark ? Style.Dark : Style.Light })
    await StatusBar.setBackgroundColor({ color: isDark ? '#030712' : '#FAFAFA' })
  } catch {
    // Plugin unavailable in the browser — ignore gracefully.
  }
}

export function useNativeStatusBar(): void {
  const theme = useSettingsStore((s) => s.theme)

  useEffect(() => {
    if (!isNativePlatform()) return

    const isDark =
      theme === 'dark' ||
      (theme === 'system' && window.matchMedia('(prefers-color-scheme: dark)').matches)

    void applyNativeStatusBar(isDark)
  }, [theme])
}
