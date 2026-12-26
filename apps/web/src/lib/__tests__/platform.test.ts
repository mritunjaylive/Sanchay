import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  getRuntimePlatform,
  isNativeAndroid,
  isNativePlatform,
  registerNativeSaveFile,
  saveExportedFile,
  supportsServiceWorker,
} from '../platform'

const mockWriteFile = vi.fn()
const mockShare = vi.fn()

vi.mock('@capacitor/filesystem', () => ({
  Filesystem: {
    writeFile: (...args: unknown[]) => mockWriteFile(...args),
  },
  Directory: {
    Cache: 'CACHE',
  },
}))

vi.mock('@capacitor/share', () => ({
  Share: {
    share: (...args: unknown[]) => mockShare(...args),
  },
}))

describe('Phase 4 — platform runtime guards', () => {
  const originalCapacitor = (window as Window & { Capacitor?: unknown }).Capacitor

  afterEach(() => {
    if (originalCapacitor === undefined) {
      delete (window as Window & { Capacitor?: unknown }).Capacitor
    } else {
      ;(window as Window & { Capacitor?: unknown }).Capacitor = originalCapacitor
    }
  })

  it('defaults to web runtime when Capacitor bridge is absent', () => {
    delete (window as Window & { Capacitor?: unknown }).Capacitor
    expect(getRuntimePlatform()).toBe('web')
    expect(isNativePlatform()).toBe(false)
    expect(isNativeAndroid()).toBe(false)
  })

  it('detects Capacitor Android and disables serviceWorker registration inside native WebView', () => {
    ;(window as Window & { Capacitor?: unknown }).Capacitor = {
      getPlatform: () => 'android',
      isNativePlatform: () => true,
    }
    expect(getRuntimePlatform()).toBe('android')
    expect(isNativePlatform()).toBe(true)
    expect(isNativeAndroid()).toBe(true)
    expect(supportsServiceWorker()).toBe(false)
  })
})

describe('platform.ts — native platform detection', () => {
  let savedCapacitor: unknown

  beforeEach(() => {
    savedCapacitor = (window as Window & { Capacitor?: unknown }).Capacitor
  })

  afterEach(() => {
    if (savedCapacitor === undefined) {
      delete (window as Window & { Capacitor?: unknown }).Capacitor
    } else {
      ;(window as Window & { Capacitor?: unknown }).Capacitor = savedCapacitor
    }
  })

  it('isNativePlatform returns true when window.Capacitor.isNativePlatform() is true', () => {
    ;(window as Window & { Capacitor?: { isNativePlatform: () => boolean } }).Capacitor = {
      isNativePlatform: () => true,
    }
    expect(isNativePlatform()).toBe(true)
  })

  it('supportsServiceWorker returns false when isNativePlatform() is true', () => {
    ;(window as Window & { Capacitor?: { isNativePlatform: () => boolean } }).Capacitor = {
      isNativePlatform: () => true,
    }
    expect(supportsServiceWorker()).toBe(false)
  })

  it('isNativePlatform returns false in browser (no window.Capacitor)', () => {
    delete (window as Window & { Capacitor?: unknown }).Capacitor
    expect(isNativePlatform()).toBe(false)
  })

  it('supportsServiceWorker returns a boolean in browser when serviceWorker is not supported', () => {
    delete (window as Window & { Capacitor?: unknown }).Capacitor
    // jsdom doesn't expose navigator.serviceWorker, so result is false — but it must be a boolean
    const result = supportsServiceWorker()
    expect(typeof result).toBe('boolean')
  })

  it('registerNativeSaveFile sets hook only on native and shares UTF-8/binary exports', async () => {
    const win = window as Window & {
      Capacitor?: unknown
      __sanchayNativeSaveFile?: unknown
    }
    delete win.Capacitor
    delete win.__sanchayNativeSaveFile

    registerNativeSaveFile()
    expect(win.__sanchayNativeSaveFile).toBeUndefined()

    win.Capacitor = {
      getPlatform: () => 'android',
      isNativePlatform: () => true,
    }
    mockWriteFile.mockResolvedValue({ uri: 'file:///cache/sanchay.csv' })
    mockShare.mockResolvedValue({ activityType: 'share' })

    registerNativeSaveFile()
    expect(typeof win.__sanchayNativeSaveFile).toBe('function')

    await saveExportedFile('Amount,₹1200\n', 'sanchay.csv', 'text/csv')
    expect(mockWriteFile).toHaveBeenCalledWith({
      path: 'exports/sanchay.csv',
      data: expect.any(String),
      directory: 'CACHE',
      recursive: true,
    })
    expect(mockShare).toHaveBeenCalledWith({
      title: 'sanchay.csv',
      url: 'file:///cache/sanchay.csv',
    })

    mockShare.mockRejectedValueOnce(new Error('Share cancelled'))
    await expect(saveExportedFile(new Uint8Array([1, 2, 3]), 'sanchay.xlsx', 'application/octet-stream')).rejects.toThrow(
      'Share cancelled',
    )

    delete win.__sanchayNativeSaveFile
  })
})
