import { describe, it, expect, beforeEach, vi } from 'vitest'
import { render, screen, fireEvent } from '@testing-library/react'
import axe from 'axe-core'

vi.mock('../../../pwa/register', () => ({
  registerSW: () => {},
  applyUpdate: async () => {},
  registerPeriodicSync: async () => {},
  initPWA: () => {},
  applyServiceWorkerUpdate: async () => {},
}))

import '../../../i18n/i18n'
import { useSettingsStore } from '../stores/settingsStore'
import { PreferencesSection } from '../sections/PreferencesSection'
import { ThemeProvider, computeGlassTokens } from '../../../app/ThemeProvider'

function srgbChannelLum(c255: number): number {
  const s = c255 / 255
  return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4)
}

function relativeLum(rgb: [number, number, number]): number {
  return 0.2126 * srgbChannelLum(rgb[0]) + 0.7152 * srgbChannelLum(rgb[1]) + 0.0722 * srgbChannelLum(rgb[2])
}

function blendOver(
  fg: [number, number, number],
  alpha: number,
  bg: [number, number, number],
): [number, number, number] {
  return [
    Math.round(fg[0] * alpha + bg[0] * (1 - alpha)),
    Math.round(fg[1] * alpha + bg[1] * (1 - alpha)),
    Math.round(fg[2] * alpha + bg[2] * (1 - alpha)),
  ]
}

function contrastRatio(rgb1: [number, number, number], rgb2: [number, number, number]): number {
  const l1 = relativeLum(rgb1)
  const l2 = relativeLum(rgb2)
  const lighter = Math.max(l1, l2)
  const darker = Math.min(l1, l2)
  return (lighter + 0.05) / (darker + 0.05)
}

describe('Configurable glassmorphism tokens, settings, and accessibility', () => {
  beforeEach(() => {
    localStorage.clear()
    useSettingsStore.getState().resetGlass()
  })

  it('computes linear transparency tokens (0% solid -> 100% frosted floor) and solid fallback when disabled', () => {
    const offTokens = computeGlassTokens(false, 45, 20, 'vivid')
    expect(offTokens).toEqual({
      dataGlass: 'off',
      dataGlassBackdrop: 'none',
      glassAlpha: 1,
      glassCardAlpha: 1,
      glassStrongAlpha: 1,
      glassLiteAlpha: 1,
      glassBlurPx: 0,
    })

    const opaqueOn = computeGlassTokens(true, 0, 20, 'subtle')
    expect(opaqueOn.glassAlpha).toBe(1)
    expect(opaqueOn.glassCardAlpha).toBe(1)
    expect(opaqueOn.glassStrongAlpha).toBe(1)

    const maxTransOn = computeGlassTokens(true, 100, 24, 'vivid')
    expect(maxTransOn.dataGlass).toBe('on')
    expect(maxTransOn.dataGlassBackdrop).toBe('vivid')
    expect(maxTransOn.glassAlpha).toBeCloseTo(0.35, 3)
    expect(maxTransOn.glassCardAlpha).toBeCloseTo(0.45, 3)
    expect(maxTransOn.glassStrongAlpha).toBeCloseTo(0.55, 3)
    expect(maxTransOn.glassLiteAlpha).toBeCloseTo(0.75, 3)

    // Light & dark contrast over ambient glow at hero card floor (0.45) and bar default (0.708)
    const defaultTokens = computeGlassTokens(true, 45, 20)
    const lightSurface: [number, number, number] = [255, 255, 255]
    const lightGlowBg: [number, number, number] = [212, 230, 228]
    const lightInkText: [number, number, number] = [9, 9, 11]
    const lightMutedText: [number, number, number] = [100, 100, 108]
    const lightBlurredRowBg = blendOver(lightInkText, 0.25, lightSurface)

    const blendedCardLight = blendOver(lightSurface, maxTransOn.glassCardAlpha, lightGlowBg)
    expect(contrastRatio(blendedCardLight, lightMutedText)).toBeGreaterThanOrEqual(4.5)
    expect(contrastRatio(blendedCardLight, lightInkText)).toBeGreaterThanOrEqual(7)

    const blendedBarOverBlurredRow = blendOver(lightSurface, defaultTokens.glassAlpha, lightBlurredRowBg)
    expect(contrastRatio(blendedBarOverBlurredRow, lightMutedText)).toBeGreaterThanOrEqual(4.5)

    const darkSurface: [number, number, number] = [24, 24, 27]
    const darkGlowBg: [number, number, number] = [36, 56, 54]
    const darkMutedText: [number, number, number] = [161, 161, 170]
    const blendedDark = blendOver(darkSurface, maxTransOn.glassAlpha, darkGlowBg)
    expect(contrastRatio(blendedDark, darkMutedText)).toBeGreaterThanOrEqual(4.5)
  })

  it('clamps transparency, blur, and backdrop cleanly in settingsStore, supports reset, and migrates v1 glassOpacity', async () => {
    const store = useSettingsStore.getState()
    store.setGlassEnabled(false)
    store.setGlassTransparency(140)
    store.setGlassBlur(-10)
    store.setGlassBackdrop('vivid')

    expect(useSettingsStore.getState().glassEnabled).toBe(false)
    expect(useSettingsStore.getState().glassTransparency).toBe(100)
    expect(useSettingsStore.getState().glassBlur).toBe(0)
    expect(useSettingsStore.getState().glassBackdrop).toBe('vivid')

    store.resetGlass()
    expect(useSettingsStore.getState().glassTransparency).toBe(45)
    expect(useSettingsStore.getState().glassBlur).toBe(20)
    expect(useSettingsStore.getState().glassBackdrop).toBe('none')

    // Test Zustand v1 -> v5 and v4 -> v5 migration helpers
    const persistApi = useSettingsStore.persist
    const migrateFn = persistApi.getOptions().migrate
    expect(migrateFn).toBeDefined()
    const migratedDefault = await migrateFn!({ glassOpacity: 70 }, 1) as Record<string, unknown>
    expect(migratedDefault.glassTransparency).toBe(45)
    expect(migratedDefault.glassBackdrop).toBe('none')
    const migratedSubtleV4 = await migrateFn!({ glassBackdrop: 'subtle' }, 4) as Record<string, unknown>
    expect(migratedSubtleV4.glassBackdrop).toBe('none')
    const migratedVividV4 = await migrateFn!({ glassBackdrop: 'vivid' }, 4) as Record<string, unknown>
    expect(migratedVividV4.glassBackdrop).toBe('vivid')
    const migratedCustom = await migrateFn!({ glassOpacity: 20 }, 1) as Record<string, unknown>
    expect(migratedCustom.glassTransparency).toBe(80)
  })

  it('syncs CSS vars via ThemeProvider, shows high-transparency & disabled notes, and passes axe-core audit', async () => {
    const s = useSettingsStore.getState()
    const GlassHarness = () => {
      const store = useSettingsStore()
      return (
        <ThemeProvider>
          <PreferencesSection
            visibleRowIds={new Set(['pref-glass'])}
            activeSub="glass"
            onBackSub={vi.fn()}
            theme="light"
            setTheme={vi.fn()}
            accent="teal"
            setAccent={vi.fn()}
            customAccentColor="#0F766E"
            setCustomAccentColor={vi.fn()}
            fontScale="normal"
            setFontScale={vi.fn()}
            currentLang="en"
            onLanguageChange={vi.fn()}
            baseCurrency="INR"
            onRequestCurrencyChange={vi.fn()}
            startScreen="daily"
            setStartScreen={vi.fn()}
            monthStartDay="1"
            onMonthStartChange={vi.fn()}
            useMarketValueInNetWorth={false}
            setUseMarketValueInNetWorth={vi.fn()}
            animationsEnabled={true}
            setAnimationsEnabled={vi.fn()}
            glassEnabled={store.glassEnabled}
            setGlassEnabled={store.setGlassEnabled}
            glassTransparency={store.glassTransparency}
            setGlassTransparency={store.setGlassTransparency}
            glassBlur={store.glassBlur}
            setGlassBlur={store.setGlassBlur}
            glassBackdrop={store.glassBackdrop}
            setGlassBackdrop={store.setGlassBackdrop}
            resetGlass={store.resetGlass}
          />
        </ThemeProvider>
      )
    }
    void s
    const { container } = render(<GlassHarness />)

    expect(document.documentElement.getAttribute('data-glass')).toBe('on')
    expect(document.documentElement.getAttribute('data-glass-backdrop')).toBe('none')
    expect(document.documentElement.style.getPropertyValue('--glass-blur')).toBe('20px')

    const transparencySlider = screen.getByTestId('glass-transparency-slider') as HTMLInputElement
    const blurSlider = screen.getByTestId('glass-blur-slider') as HTMLInputElement
    expect(transparencySlider.getAttribute('aria-valuemin')).toBe('0')
    expect(transparencySlider.getAttribute('aria-valuemax')).toBe('100')

    fireEvent.change(transparencySlider, { target: { value: '90' } })
    fireEvent.change(blurSlider, { target: { value: '12' } })
    expect(useSettingsStore.getState().glassTransparency).toBe(90)
    expect(useSettingsStore.getState().glassBlur).toBe(12)
    expect(document.documentElement.style.getPropertyValue('--glass-blur')).toBe('12px')
    expect(screen.getByTestId('glass-high-transparency-warning')).toBeInTheDocument()

    fireEvent.click(screen.getByTestId('glass-toggle'))
    expect(useSettingsStore.getState().glassEnabled).toBe(false)
    expect(document.documentElement.getAttribute('data-glass')).toBe('off')
    expect(document.documentElement.getAttribute('data-glass-backdrop')).toBe('none')
    expect(transparencySlider.disabled).toBe(true)
    expect(screen.getByTestId('glass-disabled-note')).toBeInTheDocument()

    fireEvent.click(screen.getByTestId('glass-toggle'))
    expect(useSettingsStore.getState().glassEnabled).toBe(true)

    const axeResults = await axe.run(container, {
      rules: {
        // BasicSettings card does not declare top-level <main> landmarks
        region: { enabled: false },
      },
    })
    expect(axeResults.violations).toEqual([])
  })
})
