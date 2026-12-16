import { create } from 'zustand'
import { persist } from 'zustand/middleware'
import type { Theme } from '@sanchay/shared'
import type { AccountGroupKey } from '../../accounts/lib/accountGroups'
import { isLowEndAndroidDevice } from '../../../lib/platform'

const DEFAULT_GROUP_ORDER: AccountGroupKey[] = [
  'cash',
  'bank',
  'credit_card',
  'pay_later',
  'wallet',
  'investment',
  'loan',
]

export type Accent = 'teal' | 'blue' | 'violet' | 'rose' | 'amber' | 'emerald' | 'custom'
export type FontScale = 'normal' | 'large' | 'xlarge'
export type StartScreen = 'home' | 'daily' | 'calendar'
export type InputOrder = 'amount_first' | 'category_first'
export type TimeInputMode = 'input_only_desc' | 'always_show' | 'off'
export type BackupReminderDays = 0 | 7 | 30

export const DEFAULT_CUSTOM_ACCENT = '#0F766E'

interface SettingsState {
  theme: Theme
  accent: Accent
  customAccentColor: string
  fontScale: FontScale
  locale: string
  baseCurrency: string
  hideBalances: boolean
  sidebarCollapsed: boolean

  // Entry & display preferences
  startScreen: StartScreen
  inputOrder: InputOrder
  showDescriptionInList: boolean
  autocompleteEnabled: boolean
  swipeActionsEnabled: boolean
  timeInputMode: TimeInputMode
  subcategoriesEnabled: boolean
  useMarketValueInNetWorth: boolean
  syncReceiptPhotos: boolean
  animationsEnabled: boolean
  glassEnabled: boolean
  glassOpacity: number
  glassBlur: number
  accountGroupOrder: AccountGroupKey[]

  // Reminders
  backupReminderDays: BackupReminderDays
  dailyReminderEnabled: boolean
  dailyReminderTime: string
  billAlertsEnabled: boolean

  setTheme: (theme: Theme) => void
  setAccent: (accent: Accent) => void
  setCustomAccentColor: (hex: string) => void
  setFontScale: (fontScale: FontScale) => void
  setHideBalances: (hide: boolean) => void
  setLocale: (locale: string) => void
  setBaseCurrency: (currency: string) => void
  setSidebarCollapsed: (collapsed: boolean) => void
  setStartScreen: (screen: StartScreen) => void
  setInputOrder: (order: InputOrder) => void
  setShowDescriptionInList: (show: boolean) => void
  setAutocompleteEnabled: (enabled: boolean) => void
  setSwipeActionsEnabled: (enabled: boolean) => void
  setTimeInputMode: (mode: TimeInputMode) => void
  setSubcategoriesEnabled: (enabled: boolean) => void
  setUseMarketValueInNetWorth: (enabled: boolean) => void
  setSyncReceiptPhotos: (enabled: boolean) => void
  setAnimationsEnabled: (enabled: boolean) => void
  setGlassEnabled: (enabled: boolean) => void
  setGlassOpacity: (opacity: number) => void
  setGlassBlur: (blur: number) => void
  resetGlass: () => void
  setAccountGroupOrder: (order: AccountGroupKey[]) => void
  setBackupReminderDays: (days: BackupReminderDays) => void
  setDailyReminderEnabled: (enabled: boolean) => void
  setDailyReminderTime: (time: string) => void
  setBillAlertsEnabled: (enabled: boolean) => void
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
      fontScale: 'normal',
      locale: 'en-IN',
      baseCurrency: 'INR',
      hideBalances: false,
      sidebarCollapsed: false,
      startScreen: 'daily',
      inputOrder: 'amount_first',
      showDescriptionInList: true,
      autocompleteEnabled: true,
      swipeActionsEnabled: true,
      timeInputMode: 'input_only_desc',
      subcategoriesEnabled: true,
      useMarketValueInNetWorth: true,
      syncReceiptPhotos: false,
      animationsEnabled: !isLowEndAndroidDevice(),
      glassEnabled: !isLowEndAndroidDevice(),
      glassOpacity: 70,
      glassBlur: 20,
      accountGroupOrder: DEFAULT_GROUP_ORDER,
      backupReminderDays: 7,
      dailyReminderEnabled: false,
      dailyReminderTime: '21:00',
      billAlertsEnabled: false,

      setTheme: (theme) => set({ theme }),
      setAccent: (accent) => set({ accent }),
      setCustomAccentColor: (hex) =>
        set({
          accent: 'custom',
          customAccentColor: normalizeHex(hex),
        }),
      setFontScale: (fontScale) => set({ fontScale }),
      setHideBalances: (hideBalances) => set({ hideBalances }),
      setLocale: (locale) => set({ locale }),
      setBaseCurrency: (baseCurrency) => set({ baseCurrency }),
      setSidebarCollapsed: (sidebarCollapsed) => set({ sidebarCollapsed }),
      setStartScreen: (startScreen) => set({ startScreen }),
      setInputOrder: (inputOrder) => set({ inputOrder }),
      setShowDescriptionInList: (showDescriptionInList) => set({ showDescriptionInList }),
      setAutocompleteEnabled: (autocompleteEnabled) => set({ autocompleteEnabled }),
      setSwipeActionsEnabled: (swipeActionsEnabled) => set({ swipeActionsEnabled }),
      setTimeInputMode: (timeInputMode) => set({ timeInputMode }),
      setSubcategoriesEnabled: (subcategoriesEnabled) => set({ subcategoriesEnabled }),
      setUseMarketValueInNetWorth: (useMarketValueInNetWorth) => set({ useMarketValueInNetWorth }),
      setSyncReceiptPhotos: (syncReceiptPhotos) => set({ syncReceiptPhotos }),
      setAnimationsEnabled: (animationsEnabled) => set({ animationsEnabled }),
      setGlassEnabled: (glassEnabled) => set({ glassEnabled }),
      setGlassOpacity: (glassOpacity) =>
        set({ glassOpacity: Math.max(0, Math.min(100, Math.round(glassOpacity))) }),
      setGlassBlur: (glassBlur) =>
        set({ glassBlur: Math.max(0, Math.min(40, Math.round(glassBlur))) }),
      resetGlass: () =>
        set({
          glassEnabled: !isLowEndAndroidDevice(),
          glassOpacity: 70,
          glassBlur: 20,
        }),
      setAccountGroupOrder: (accountGroupOrder) => set({ accountGroupOrder }),
      setBackupReminderDays: (backupReminderDays) => set({ backupReminderDays }),
      setDailyReminderEnabled: (dailyReminderEnabled) => set({ dailyReminderEnabled }),
      setDailyReminderTime: (dailyReminderTime) => set({ dailyReminderTime }),
      setBillAlertsEnabled: (billAlertsEnabled) => set({ billAlertsEnabled }),
    }),
    {
      name: 'sanchay-settings',
      // Exclude sensitive fields from persistence
      partialize: (state) => ({
        theme: state.theme,
        accent: state.accent,
        customAccentColor: state.customAccentColor,
        fontScale: state.fontScale,
        locale: state.locale,
        baseCurrency: state.baseCurrency,
        hideBalances: state.hideBalances,
        sidebarCollapsed: state.sidebarCollapsed,
        startScreen: state.startScreen,
        inputOrder: state.inputOrder,
        showDescriptionInList: state.showDescriptionInList,
        autocompleteEnabled: state.autocompleteEnabled,
        swipeActionsEnabled: state.swipeActionsEnabled,
        timeInputMode: state.timeInputMode,
        subcategoriesEnabled: state.subcategoriesEnabled,
        useMarketValueInNetWorth: state.useMarketValueInNetWorth,
        syncReceiptPhotos: state.syncReceiptPhotos,
        animationsEnabled: state.animationsEnabled,
        glassEnabled: state.glassEnabled,
        glassOpacity: state.glassOpacity,
        glassBlur: state.glassBlur,
        accountGroupOrder: state.accountGroupOrder,
        backupReminderDays: state.backupReminderDays,
        dailyReminderEnabled: state.dailyReminderEnabled,
        dailyReminderTime: state.dailyReminderTime,
        billAlertsEnabled: state.billAlertsEnabled,
      }),
    },
  ),
)
