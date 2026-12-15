import React, { useState, useEffect } from 'react'
import { useTranslation } from 'react-i18next'
import { Check, Palette, Pencil, User } from 'lucide-react'
import type { Theme } from '@sanchay/shared'
import { Avatar, Badge, Button, Card, Input, SegmentedControl, Select } from '../../../ui'
import {
  DEFAULT_CUSTOM_ACCENT,
  type Accent,
  type FontScale,
  type StartScreen,
} from '../stores/settingsStore'

const ACCENTS: Array<{ id: Exclude<Accent, 'custom'>; label: string; color: string }> = [
  { id: 'teal', label: 'Teal', color: '#0F766E' },
  { id: 'blue', label: 'Blue', color: '#2563EB' },
  { id: 'violet', label: 'Violet', color: '#7C3AED' },
  { id: 'rose', label: 'Rose', color: '#E11D48' },
  { id: 'amber', label: 'Amber', color: '#D97706' },
  { id: 'emerald', label: 'Emerald', color: '#059669' },
]

export interface BasicSettingsProps {
  displayName: string
  email?: string | undefined
  avatarUrl: string | null
  profileCurrency?: string | undefined
  onOpenEditProfile: () => void
  theme: Theme
  setTheme: (theme: Theme) => void
  accent: Accent
  setAccent: (accent: Accent) => void
  customAccentColor: string
  setCustomAccentColor: (hex: string) => void
  fontScale: FontScale
  setFontScale: (scale: FontScale) => void
  currentLang: 'en' | 'hi'
  onLanguageChange: (lang: string) => void
  baseCurrency: string
  onRequestCurrencyChange: (nextCurrency: string) => void
  startScreen: StartScreen
  setStartScreen: (screen: StartScreen) => void
  query?: string
}

function matchesQuery(q: string, keywords: string): boolean {
  if (!q) return true
  return keywords.toLowerCase().includes(q)
}

export function BasicSettings({
  displayName,
  email,
  avatarUrl,
  profileCurrency,
  onOpenEditProfile,
  theme,
  setTheme,
  accent,
  setAccent,
  customAccentColor,
  setCustomAccentColor,
  fontScale,
  setFontScale,
  currentLang,
  onLanguageChange,
  baseCurrency,
  onRequestCurrencyChange,
  startScreen,
  setStartScreen,
  query = '',
}: BasicSettingsProps) {
  const { t } = useTranslation()
  const q = query.trim().toLowerCase()
  const [customHexInput, setCustomHexInput] = useState(customAccentColor || DEFAULT_CUSTOM_ACCENT)

  useEffect(() => {
    setCustomHexInput(customAccentColor || DEFAULT_CUSTOM_ACCENT)
  }, [customAccentColor])

  const handleCustomHexChange = (raw: string) => {
    setCustomHexInput(raw)
    if (/^#[0-9a-fA-F]{6}$/.test(raw.trim())) {
      setCustomAccentColor(raw.trim())
    }
  }

  const showProfile = matchesQuery(q, 'profile name avatar account email edit')
  const showTheme = matchesQuery(q, 'theme appearance dark light system mode color accent brand')
  const showTextSize = matchesQuery(q, 'text size font scale readability zoom')
  const showLocale = matchesQuery(q, 'language hindi english currency inr usd eur gbp start screen daily home calendar')

  if (!showProfile && !showTheme && !showTextSize && !showLocale) {
    return null
  }

  return (
    <div className="space-y-4">
      {showProfile && (
        <Card className="p-4 sm:p-5 space-y-4 rounded-2xl">
          <div className="flex items-center justify-between pb-3 border-b border-border/60">
            <div className="flex items-center gap-2">
              <User size={17} className="text-primary" />
              <h2 className="text-sm sm:text-base font-bold text-text">
                {t('settings.profile', 'Profile')}
              </h2>
            </div>
            <Button
              variant="outline"
              size="sm"
              leftIcon={<Pencil size={13} />}
              onClick={onOpenEditProfile}
              className="h-8 text-xs"
            >
              {t('settings.editProfile', 'Edit Profile')}
            </Button>
          </div>

          <div className="flex items-center gap-4 p-3.5 bg-surface rounded-xl border border-border">
            <Avatar
              src={avatarUrl}
              name={displayName}
              size="lg"
              className="ring-1 ring-border shrink-0"
            />
            <div className="min-w-0 flex-1">
              <h3 className="text-base font-bold text-text truncate">{displayName}</h3>
              <p className="text-xs text-text-muted truncate mt-0.5">
                {email || t('auth.offlineMode', 'Offline Account')}
              </p>
              <div className="mt-2 flex items-center gap-1.5 flex-wrap">
                <Badge variant="neutral" size="sm" className="font-mono text-xs">
                  {profileCurrency || baseCurrency}
                </Badge>
                <Badge variant="neutral" size="sm" className="text-xs">
                  {currentLang === 'hi' ? 'हिन्दी (Hindi)' : 'English'}
                </Badge>
              </div>
            </div>
          </div>
        </Card>
      )}

      {(showTheme || showTextSize || showLocale) && (
        <Card className="p-5 sm:p-6 space-y-5 rounded-2xl">
          <div className="flex items-center gap-2 pb-3 border-b border-border/60">
            <Palette size={17} className="text-primary" />
            <div>
              <h2 className="text-sm sm:text-base font-bold text-text">
                {t('settings.basicSection', 'Basic Preferences')}
              </h2>
              <p className="text-xs text-text-muted">
                {t('settings.basicDesc', 'Everyday appearance, currency, launch screen, and quick lock controls')}
              </p>
            </div>
          </div>

          {showTheme && (
            <>
              <div className="space-y-2.5">
                <label className="text-xs font-semibold text-text uppercase tracking-wider block">
                  {t('settings.appearance', 'Appearance Mode')}
                </label>
                <SegmentedControl
                  value={theme}
                  onChange={(v) => setTheme(v as Theme)}
                  options={[
                    { value: 'system', label: 'System' },
                    { value: 'light', label: 'Light' },
                    { value: 'dark', label: 'Dark' },
                  ]}
                  size="md"
                  className="w-full max-w-md"
                />
              </div>

              <div className="space-y-3 pt-4 border-t border-border/60">
                <div className="flex items-center justify-between">
                  <div>
                    <span className="text-xs font-semibold text-text uppercase tracking-wider block">
                      {t('settings.brandAccent', 'Brand Accent Color')}
                    </span>
                    <span className="text-xs text-text-muted">
                      {t('settings.brandAccentHint', 'Used as the single active highlight across light & dark surfaces.')}
                    </span>
                  </div>
                  <span className="text-xs font-mono text-text-muted uppercase">
                    {accent === 'custom' ? customAccentColor : accent || 'teal'}
                  </span>
                </div>

                <div className="grid grid-cols-3 sm:grid-cols-6 gap-2">
                  {ACCENTS.map((item) => {
                    const isSelected = (accent || 'teal') === item.id
                    return (
                      <button
                        key={item.id}
                        type="button"
                        onClick={() => setAccent(item.id)}
                        className={`p-2 rounded-lg border flex items-center gap-2 text-xs font-medium transition-colors ${
                          isSelected
                            ? 'border-primary bg-primary/10 text-text font-semibold'
                            : 'border-border bg-surface text-text-muted hover:text-text hover:bg-surface-overlay'
                        }`}
                        aria-label={`Select ${item.label} accent`}
                        aria-pressed={isSelected}
                      >
                        <span
                          className="w-4 h-4 rounded-full shrink-0 border border-black/15 dark:border-white/20 flex items-center justify-center"
                          style={{ backgroundColor: item.color }}
                        >
                          {isSelected && <Check size={10} className="text-white stroke-[3]" />}
                        </span>
                        <span className="truncate">{item.label}</span>
                      </button>
                    )
                  })}
                </div>

                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 p-3 rounded-lg border border-border bg-surface">
                  <div className="flex items-center gap-3">
                    <label
                      htmlFor="custom-accent-picker"
                      className="relative w-9 h-9 rounded-lg border border-border overflow-hidden cursor-pointer shrink-0"
                      style={{ backgroundColor: customAccentColor }}
                      title={t('settings.pickCustomAccent', 'Pick custom accent color')}
                    >
                      <input
                        id="custom-accent-picker"
                        type="color"
                        aria-label={t('settings.customAccentColorPicker', 'Custom accent color picker')}
                        value={customAccentColor}
                        onChange={(e) => setCustomAccentColor(e.target.value)}
                        className="absolute inset-0 w-full h-full opacity-0 cursor-pointer"
                      />
                    </label>
                    <div>
                      <span className="text-xs font-semibold text-text block">
                        {t('settings.customAccentColor', 'Manual Custom Color')}
                      </span>
                      <span className="text-xs text-text-muted">
                        {t('settings.customAccentDesc', 'Choose any hex color for your personal accent')}
                      </span>
                    </div>
                  </div>

                  <div className="flex items-center gap-2">
                    <Input
                      aria-label={t('settings.customAccentHex', 'Custom accent hex')}
                      value={customHexInput}
                      onChange={(e) => handleCustomHexChange(e.target.value)}
                      placeholder="#0F766E"
                      maxLength={7}
                      className="w-28 h-9 font-mono text-xs uppercase"
                    />
                    <Button
                      type="button"
                      variant={accent === 'custom' ? 'primary' : 'outline'}
                      size="sm"
                      onClick={() => handleCustomHexChange(customHexInput)}
                      className="h-9 text-xs"
                    >
                      {accent === 'custom' ? t('common.active', 'Active') : t('common.apply', 'Apply')}
                    </Button>
                  </div>
                </div>
              </div>
            </>
          )}

          {showTextSize && (
            <div className="space-y-2.5 pt-4 border-t border-border/60">
              <div>
                <label className="text-xs font-semibold text-text uppercase tracking-wider block">
                  {t('settings.textSize', 'Text Size')}
                </label>
                <p className="text-xs text-text-muted mt-0.5">
                  {t('settings.textSizeHint', 'Scales typography, buttons, and spacing across all screens')}
                </p>
              </div>
              <SegmentedControl
                value={fontScale}
                onChange={(v) => setFontScale(v as FontScale)}
                options={[
                  { value: 'normal', label: t('settings.textSizeNormal', 'Normal') },
                  { value: 'large', label: t('settings.textSizeLarge', 'Large') },
                  { value: 'xlarge', label: t('settings.textSizeXlarge', 'Extra Large') },
                ]}
                size="md"
                className="w-full max-w-md"
              />
              <div
                data-testid="font-scale-preview"
                className="rounded-xl border border-border bg-surface px-3.5 py-2.5 flex items-center justify-between gap-3"
              >
                <span className="text-sm font-medium text-text truncate">
                  {t('settings.textSizePreview', 'Sample grocery expense')}
                </span>
                <span className="text-sm font-bold text-text tabular-nums shrink-0">
                  {t('settings.textSizePreviewAmount', '−₹240.00')}
                </span>
              </div>
            </div>
          )}

          {showLocale && (
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 pt-4 border-t border-border/60">
              <Select
                data-testid="lang-select"
                label={t('settings.language', 'Language')}
                value={currentLang}
                onChange={(e) => onLanguageChange(e.target.value as 'en' | 'hi')}
                options={[
                  { value: 'en', label: 'English' },
                  { value: 'hi', label: 'हिन्दी' },
                ]}
              />

              <Select
                label={t('settings.baseCurrency', 'Base Currency')}
                value={baseCurrency}
                onChange={(e) => {
                  if (e.target.value !== baseCurrency) {
                    onRequestCurrencyChange(e.target.value)
                  }
                }}
                options={[
                  { value: 'INR', label: 'INR (₹) - Indian Rupee' },
                  { value: 'USD', label: 'USD ($) - US Dollar' },
                  { value: 'EUR', label: 'EUR (€) - Euro' },
                  { value: 'GBP', label: 'GBP (£) - British Pound' },
                  { value: 'AED', label: 'AED (د.إ) - UAE Dirham' },
                ]}
              />

              <div>
                <Select
                  label={t('settings.startScreen', 'Start Screen')}
                  value={startScreen}
                  onChange={(e) => setStartScreen(e.target.value as StartScreen)}
                  options={[
                    { value: 'daily', label: t('settings.startDaily', 'Daily Transactions') },
                    { value: 'home', label: t('settings.startHome', 'Home Dashboard') },
                    { value: 'calendar', label: t('settings.startCalendar', 'Calendar') },
                  ]}
                />
                <p className="text-xs text-text-muted mt-1">
                  {t('settings.startScreenHelper', 'Screen shown first when you open Sanchay')}
                </p>
              </div>
            </div>
          )}
        </Card>
      )}
    </div>
  )
}
