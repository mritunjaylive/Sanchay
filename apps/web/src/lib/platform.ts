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
export async function saveExportedFile(
  bytes: Uint8Array | string,
  filename: string,
  mimeType: string,
): Promise<void> {
  if (typeof document === 'undefined' || typeof window === 'undefined') return

  const nativeSaver = (
    window as Window & {
      __sanchayNativeSaveFile?: (
        bytes: Uint8Array | string,
        filename: string,
        mimeType: string,
      ) => Promise<void> | void
    }
  ).__sanchayNativeSaveFile

  if (isNativePlatform() && typeof nativeSaver === 'function') {
    await nativeSaver(bytes, filename, mimeType)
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

/**
 * Registers the native file-save handler on `window.__sanchayNativeSaveFile`.
 * Uses dynamic imports for `@capacitor/filesystem` and `@capacitor/share` so
 * those modules are tree-shaken out of web bundles entirely.
 * Call once during app bootstrap (e.g. in App.tsx useEffect).
 */
export function registerNativeSaveFile(): void {
  if (!isNativePlatform()) return
  ;(window as Window & { __sanchayNativeSaveFile?: typeof saveExportedFileNative })
    .__sanchayNativeSaveFile = saveExportedFileNative
}

function uint8ToBase64(bytes: Uint8Array): string {
  const CHUNK_SIZE = 0x8000
  let binary = ''
  for (let i = 0; i < bytes.length; i += CHUNK_SIZE) {
    binary += String.fromCharCode(...bytes.subarray(i, i + CHUNK_SIZE))
  }
  return btoa(binary)
}

async function saveExportedFileNative(
  bytes: Uint8Array | string,
  filename: string,
  _mimeType: string,
): Promise<void> {
  const { Filesystem, Directory } = await import('@capacitor/filesystem')
  const { Share } = await import('@capacitor/share')
  const safeName = filename.replace(/[/\\]+/g, '_').replace(/^\.+/, '') || 'sanchay-export'
  const rawBytes = typeof bytes === 'string' ? new TextEncoder().encode(bytes) : bytes
  const base64 = uint8ToBase64(rawBytes)
  const writeResult = await Filesystem.writeFile({
    path: `exports/${safeName}`,
    data: base64,
    directory: Directory.Cache,
    recursive: true,
  })
  await Share.share({ title: safeName, url: writeResult.uri })
}

interface ScreenPrivacyPluginBridge {
  setEnabled: (options: { enabled: boolean }) => Promise<void>
}

/**
 * Toggles Android recent-apps snapshot privacy natively via `ScreenPrivacyPlugin`.
 * Always keeps `FLAG_SECURE` cleared so user screenshots remain allowed, while
 * hiding the recents switcher thumbnail on Android 13+ (API 33+) when a PIN is set.
 */
export async function setNativeScreenPrivacy(enabled: boolean): Promise<void> {
  if (!isNativeAndroid()) return
  try {
    const { registerPlugin } = await import('@capacitor/core')
    const ScreenPrivacy = registerPlugin<ScreenPrivacyPluginBridge>('ScreenPrivacy')
    await ScreenPrivacy.setEnabled({ enabled })
  } catch {
    // Plugin unavailable in non-native or older shell builds
  }
}

/**
 * Returns the reason Glass / heavy animations default OFF on this device, or null
 * when running on capable hardware / standard web browsers.
 */
export function getLowEndAndroidReason(): string | null {
  if (!isNativePlatform() || typeof navigator === 'undefined') return null
  const nav = navigator as Navigator & { deviceMemory?: number }
  if (typeof nav.deviceMemory === 'number' && nav.deviceMemory <= 3) {
    return `low_ram_deviceMemory_${nav.deviceMemory}GB`
  }
  if (typeof nav.hardwareConcurrency === 'number' && nav.hardwareConcurrency <= 4) {
    return `low_cpu_cores_${nav.hardwareConcurrency}`
  }
  return null
}

/**
 * Simple device capability heuristic: defaults UI animations & Glass OFF on constrained
 * Android WebView hardware (<= 3 GB RAM or <= 4 CPU cores) and ON elsewhere.
 */
export function isLowEndAndroidDevice(): boolean {
  return getLowEndAndroidReason() !== null
}
