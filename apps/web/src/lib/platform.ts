/**
 * lib/platform.ts — Runtime platform detection & safe web/native adapter helpers.
 *
 * Isolates browser-only APIs (`navigator.serviceWorker`, `window.open`, anchor
 * downloads) so Sanchay runs identically as an offline-first PWA on browsers
 * and inside a native Android Capacitor WebView shell.
 */

export type RuntimePlatform = 'web' | 'android' | 'ios'

interface CapacitorBridge {
  getPlatform?: () => string
  isNativePlatform?: () => boolean
}

function getCapacitorBridge(): CapacitorBridge | undefined {
  if (typeof window === 'undefined') return undefined
  return (window as Window & { Capacitor?: CapacitorBridge }).Capacitor
}

/** Returns `'android' | 'ios' | 'web'` without requiring `@capacitor/core` at bundle time. */
export function getRuntimePlatform(): RuntimePlatform {
  const cap = getCapacitorBridge()
  const raw = cap?.getPlatform?.()
  if (raw === 'android') return 'android'
  if (raw === 'ios') return 'ios'
  return 'web'
}

export function isNativePlatform(): boolean {
  const cap = getCapacitorBridge()
  if (typeof cap?.isNativePlatform === 'function') {
    return cap.isNativePlatform()
  }
  const p = getRuntimePlatform()
  return p === 'android' || p === 'ios'
}

export function isNativeAndroid(): boolean {
  return getRuntimePlatform() === 'android'
}

/**
 * Service workers should register on standard browsers / PWAs, never inside
 * a native Capacitor WebView shell where local assets are bundled into the APK.
 */
export function supportsServiceWorker(): boolean {
  if (isNativePlatform()) return false
  return typeof navigator !== 'undefined' && 'serviceWorker' in navigator
}

/**
 * Opens an external URL safely across Web and Capacitor WebView runtimes.
 */
export function openExternalUrl(url: string): void {
  if (typeof window === 'undefined') return
  window.open(url, '_blank', 'noopener,noreferrer')
}

/**
 * Saves/downloads an exported file (`bytes` or string). On browsers this triggers
 * an `<a download>` blob click; on Capacitor native shells, Capacitor Filesystem +
 * Share plugins can be hooked via `window.__sanchayNativeSaveFile` without breaking
 * pure-web fallback.
 */
export function saveExportedFile(
  bytes: Uint8Array | string,
  filename: string,
  mimeType: string,
): void {
  if (typeof document === 'undefined' || typeof window === 'undefined') return

  const nativeSaver = (
    window as Window & {
      __sanchayNativeSaveFile?: (
        bytes: Uint8Array | string,
        filename: string,
        mimeType: string,
      ) => void
    }
  ).__sanchayNativeSaveFile

  if (isNativePlatform() && typeof nativeSaver === 'function') {
    nativeSaver(bytes, filename, mimeType)
    return
  }

  const blobPart = typeof bytes === 'string' ? bytes : new Uint8Array(bytes)
  const blob = new Blob([blobPart], { type: mimeType })
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = filename
  document.body.appendChild(link)
  link.click()
  link.remove()
  window.setTimeout(() => URL.revokeObjectURL(url), 1000)
}
