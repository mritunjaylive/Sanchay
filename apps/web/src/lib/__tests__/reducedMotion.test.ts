import { afterEach, describe, expect, it, vi } from 'vitest'
import { useSettingsStore } from '../../features/settings/stores/settingsStore'
import * as platform from '../platform'
import { prefersReducedMotionOS, shouldReduceMotion } from '../reducedMotion'

describe('reducedMotion setting & OS preference', () => {
  const originalCapacitor = (window as Window & { Capacitor?: unknown }).Capacitor

  afterEach(() => {
    if (originalCapacitor === undefined) {
      delete (window as Window & { Capacitor?: unknown }).Capacitor
    } else {
      ;(window as Window & { Capacitor?: unknown }).Capacitor = originalCapacitor
    }
    useSettingsStore.setState({ animationsEnabled: true })
    vi.restoreAllMocks()
  })

  it('disables motion when animationsEnabled is false even if OS allows motion', () => {
    vi.spyOn(window, 'matchMedia').mockReturnValue({
      matches: false,
      media: '(prefers-reduced-motion: reduce)',
      onchange: null,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      addListener: vi.fn(),
      removeListener: vi.fn(),
      dispatchEvent: vi.fn(),
    } as unknown as MediaQueryList)

    expect(prefersReducedMotionOS()).toBe(false)
    useSettingsStore.setState({ animationsEnabled: true })
    expect(shouldReduceMotion()).toBe(false)

    useSettingsStore.setState({ animationsEnabled: false })
    expect(shouldReduceMotion()).toBe(true)
  })

  it('honors OS prefers-reduced-motion even when animationsEnabled is true', () => {
    vi.spyOn(window, 'matchMedia').mockReturnValue({
      matches: true,
      media: '(prefers-reduced-motion: reduce)',
      onchange: null,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      addListener: vi.fn(),
      removeListener: vi.fn(),
      dispatchEvent: vi.fn(),
    } as unknown as MediaQueryList)

    useSettingsStore.setState({ animationsEnabled: true })
    expect(shouldReduceMotion()).toBe(true)
  })

  it('detects low-end Android hardware only on native platforms', () => {
    delete (window as Window & { Capacitor?: unknown }).Capacitor
    expect(platform.isLowEndAndroidDevice()).toBe(false)

    ;(window as Window & { Capacitor?: unknown }).Capacitor = {
      getPlatform: () => 'android',
      isNativePlatform: () => true,
    }
    vi.spyOn(navigator, 'hardwareConcurrency', 'get').mockReturnValue(2)
    expect(platform.isLowEndAndroidDevice()).toBe(true)
  })
})
