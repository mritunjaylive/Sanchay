import { afterEach, describe, expect, it } from 'vitest'
import {
  getRuntimePlatform,
  isNativeAndroid,
  isNativePlatform,
  supportsServiceWorker,
} from '../platform'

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
