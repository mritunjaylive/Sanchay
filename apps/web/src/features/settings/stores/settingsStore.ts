import { create } from 'zustand'
import { persist } from 'zustand/middleware'
import type { Theme } from '@sanchay/shared'

export type Accent = 'teal' | 'blue' | 'violet' | 'rose' | 'amber' | 'emerald' | 'custom'

export const DEFAULT_CUSTOM_ACCENT = '#0F766E'

interface SettingsState {
  theme: Theme
  accent: Accent
  customAccentColor: string
  locale: string
  baseCurrency: string
  hideBalances: boolean
  sidebarCollapsed: boolean

  setTheme: (theme: Theme) => void
  setAccent: (accent: Accent) => void
  setCustomAccentColor: (hex: string) => void
  setHideBalances: (hide: boolean) => void
  setLocale: (locale: string) => void
  setBaseCurrency: (currency: string) => void
  setSidebarCollapsed: (collapsed: boolean) => void
}

function normalizeHex(hex: string): string {
  const cleaned = hex.trim()
  if (/^#[0-9a-fA-F]{6}$/.test(cleaned)) {
    return cleaned.toUpperCase()
  }
  return DEFAULT_CUSTOM_ACCENT
}

export const useSettingsStore = create<SettingsState>()(
  persist(
    (set) => ({
      theme: 'system',
      accent: 'teal',
      customAccentColor: DEFAULT_CUSTOM_ACCENT,
      locale: 'en-IN',
      baseCurrency: 'INR',
      hideBalances: false,
      sidebarCollapsed: false,

      setTheme: (theme) => set({ theme }),
      setAccent: (accent) => set({ accent }),
      setCustomAccentColor: (hex) =>
        set({
          accent: 'custom',
          customAccentColor: normalizeHex(hex),
        }),
      setHideBalances: (hideBalances) => set({ hideBalances }),
      setLocale: (locale) => set({ locale }),
      setBaseCurrency: (baseCurrency) => set({ baseCurrency }),
      setSidebarCollapsed: (sidebarCollapsed) => set({ sidebarCollapsed }),
    }),
    {
      name: 'sanchay-settings',
      // Exclude sensitive fields from persistence
      partialize: (state) => ({
        theme: state.theme,
        accent: state.accent,
        customAccentColor: state.customAccentColor,
        locale: state.locale,
        baseCurrency: state.baseCurrency,
        hideBalances: state.hideBalances,
        sidebarCollapsed: state.sidebarCollapsed,
      }),
    },
  ),
)
