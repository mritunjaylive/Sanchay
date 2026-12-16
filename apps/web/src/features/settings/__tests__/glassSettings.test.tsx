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
import { BasicSettings } from '../components/BasicSettings'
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

  it('computes solid fallback tokens when disabled and enforces safe WCAG AA contrast floor at 0% opacity', () => {
    const offTokens = computeGlassTokens(false, 70, 20)
    expect(offTokens).toEqual({
      dataGlass: 'off',
      glassAlpha: 1,
      glassCardAlpha: 1,
      glassStrongAlpha: 1,
      glassBlurPx: 0,
    })

    const minOn = computeGlassTokens(true, 0, 20)
    expect(minOn.dataGlass).toBe('on')
    expect(minOn.glassAlpha).toBeGreaterThanOrEqual(0.72)
    expect(minOn.glassStrongAlpha).toBeGreaterThanOrEqual(0.82)

    // Light theme over ambient primary radial glow (#d4e6e4) and blurred scrolled content (#bebec0)
    const lightSurface: [number, number, number] = [255, 255, 255]
    const lightGlowBg: [number, number, number] = [212, 230, 228]
    const lightInkText: [number, number, number] = [9, 9, 11]
    const lightMutedText: [number, number, number] = [100, 100, 108]
    const lightBlurredRowBg = blendOver(lightInkText, 0.25, lightSurface)

    const blendedCardLight = blendOver(lightSurface, minOn.glassCardAlpha, lightGlowBg)
    expect(contrastRatio(blendedCardLight, lightMutedText)).toBeGreaterThanOrEqual(4.5)
    expect(contrastRatio(blendedCardLight, lightInkText)).toBeGreaterThanOrEqual(7)

    const blendedBarOverInk = blendOver(lightSurface, minOn.glassAlpha, lightInkText)
    expect(contrastRatio(blendedBarOverInk, lightInkText)).toBeGreaterThanOrEqual(7)
    const blendedBarOverBlurredRow = blendOver(lightSurface, minOn.glassAlpha, lightBlurredRowBg)
    expect(contrastRatio(blendedBarOverBlurredRow, lightMutedText)).toBeGreaterThanOrEqual(4.5)

    // Dark theme over ambient primary radial glow (#243836) with muted text (#a1a1aa)
    const darkSurface: [number, number, number] = [24, 24, 27]
    const darkGlowBg: [number, number, number] = [36, 56, 54]
    const darkMutedText: [number, number, number] = [161, 161, 170]
    const blendedDark = blendOver(darkSurface, minOn.glassAlpha, darkGlowBg)
    expect(contrastRatio(blendedDark, darkMutedText)).toBeGreaterThanOrEqual(4.5)
  })

  it('clamps opacity and blur values cleanly in settingsStore and supports reset', () => {
    const store = useSettingsStore.getState()
    store.setGlassEnabled(false)
    store.setGlassOpacity(140)
    store.setGlassBlur(-10)

    expect(useSettingsStore.getState().glassEnabled).toBe(false)
    expect(useSettingsStore.getState().glassOpacity).toBe(100)
    expect(useSettingsStore.getState().glassBlur).toBe(0)

    store.resetGlass()
    expect(useSettingsStore.getState().glassOpacity).toBe(70)
    expect(useSettingsStore.getState().glassBlur).toBe(20)
  })

  it('syncs CSS vars via ThemeProvider, renders accessible sliders, and passes axe-core audit', async () => {
    const { container } = render(
      <ThemeProvider>
        <BasicSettings
          displayName="Mritunjay"
          avatarUrl={null}
          onOpenEditProfile={vi.fn()}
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
          query="glass"
        />
      </ThemeProvider>,
    )

    expect(document.documentElement.getAttribute('data-glass')).toBe('on')
    expect(document.documentElement.style.getPropertyValue('--glass-blur')).toBe('20px')

    const opacitySlider = screen.getByTestId('glass-opacity-slider') as HTMLInputElement
    const blurSlider = screen.getByTestId('glass-blur-slider') as HTMLInputElement
    expect(opacitySlider.getAttribute('aria-valuemin')).toBe('0')
    expect(opacitySlider.getAttribute('aria-valuemax')).toBe('100')

    fireEvent.change(opacitySlider, { target: { value: '35' } })
    fireEvent.change(blurSlider, { target: { value: '12' } })
    expect(useSettingsStore.getState().glassOpacity).toBe(35)
    expect(useSettingsStore.getState().glassBlur).toBe(12)
    expect(document.documentElement.style.getPropertyValue('--glass-blur')).toBe('12px')

    fireEvent.click(screen.getByTestId('glass-toggle'))
    expect(useSettingsStore.getState().glassEnabled).toBe(false)
    expect(document.documentElement.getAttribute('data-glass')).toBe('off')
    expect(opacitySlider.disabled).toBe(true)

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
