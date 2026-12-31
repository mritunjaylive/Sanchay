import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { render, screen, fireEvent, act } from '@testing-library/react'

vi.mock('../../../pwa/register', () => ({
  registerSW: () => {},
  applyUpdate: async () => {},
  registerPeriodicSync: async () => {},
  initPWA: () => {},
  applyServiceWorkerUpdate: async () => {},
}))

import '../../../i18n/i18n'
import { useSettingsStore } from '../stores/settingsStore'
import { ThemeProvider, FONT_SCALE_PERCENT } from '../../../app/ThemeProvider'
import { PreferencesSection } from '../sections/PreferencesSection'

describe('Global fontScale setting & ThemeProvider root scaling', () => {
  beforeEach(() => {
    localStorage.clear()
    useSettingsStore.setState({ fontScale: 'normal' })
    document.documentElement.style.fontSize = ''

    Object.defineProperty(window, 'matchMedia', {
      writable: true,
      configurable: true,
      value: vi.fn().mockImplementation((query: string) => ({
        matches: false,
        media: query,
        onchange: null,
        addListener: vi.fn(),
        removeListener: vi.fn(),
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
        dispatchEvent: vi.fn(),
      })),
    })
  })

  afterEach(() => {
    document.documentElement.style.fontSize = ''
  })

  it('defaults to normal and persists fontScale changes to localStorage', () => {
    expect(useSettingsStore.getState().fontScale).toBe('normal')

    useSettingsStore.getState().setFontScale('large')
    expect(useSettingsStore.getState().fontScale).toBe('large')

    const stored = JSON.parse(localStorage.getItem('sanchay-settings') || '{}') as {
      state?: { fontScale?: string }
    }
    expect(stored.state?.fontScale).toBe('large')

    useSettingsStore.getState().setFontScale('xlarge')
    const storedAfter = JSON.parse(localStorage.getItem('sanchay-settings') || '{}') as {
      state?: { fontScale?: string }
    }
    expect(storedAfter.state?.fontScale).toBe('xlarge')
  })

  it('applies 100%, 106.25%, and 112.5% root fontSize on documentElement via ThemeProvider', () => {
    const { rerender } = render(
      <ThemeProvider>
        <div>content</div>
      </ThemeProvider>,
    )

    expect(document.documentElement.style.fontSize).toBe(FONT_SCALE_PERCENT.normal)
    expect(document.documentElement.style.fontSize).toBe('100%')

    act(() => {
      useSettingsStore.getState().setFontScale('large')
    })
    rerender(
      <ThemeProvider>
        <div>content</div>
      </ThemeProvider>,
    )
    expect(document.documentElement.style.fontSize).toBe('106.25%')

    act(() => {
      useSettingsStore.getState().setFontScale('xlarge')
    })
    rerender(
      <ThemeProvider>
        <div>content</div>
      </ThemeProvider>,
    )
    expect(document.documentElement.style.fontSize).toBe('112.5%')
  })

  it('renders Text Size selector with live preview in PreferencesSection and filters by search query', () => {
    const setFontScale = vi.fn()
    const s = useSettingsStore.getState()
    render(
      <PreferencesSection
        visibleRowIds={new Set(['pref-text-size'])}
        activeSub="text-size"
        onBackSub={vi.fn()}
        theme="system"
        setTheme={vi.fn()}
        accent="teal"
        setAccent={vi.fn()}
        customAccentColor="#0F766E"
        setCustomAccentColor={vi.fn()}
        fontScale="normal"
        setFontScale={setFontScale}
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
        glassEnabled={s.glassEnabled}
        setGlassEnabled={s.setGlassEnabled}
        glassTransparency={s.glassTransparency}
        setGlassTransparency={s.setGlassTransparency}
        glassBlur={s.glassBlur}
        setGlassBlur={s.setGlassBlur}
        glassBackdrop={s.glassBackdrop}
        setGlassBackdrop={s.setGlassBackdrop}
        resetGlass={s.resetGlass}
      />,
    )

    expect(screen.getByTestId('font-scale-preview')).toBeInTheDocument()
    const xlargeTab = screen.getByRole('tab', { name: 'Extra Large' })
    fireEvent.click(xlargeTab)
    expect(setFontScale).toHaveBeenCalledWith('xlarge')
  })
})
