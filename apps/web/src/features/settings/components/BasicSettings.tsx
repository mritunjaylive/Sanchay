import React, { useState, useEffect } from 'react'
import { useTranslation } from 'react-i18next'
import { AlertTriangle, Check, Palette, Pencil, RotateCcw, Sparkles, User } from 'lucide-react'
import type { Theme } from '@sanchay/shared'
import { Avatar, Badge, Button, Card, Input, SegmentedControl, Select } from '../../../ui'
import { isLowEndAndroidDevice } from '../../../lib/platform'
import {
  DEFAULT_CUSTOM_ACCENT,
  useSettingsStore,
  type Accent,
  type FontScale,
  type GlassBackdrop,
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
  glassEnabled?: boolean
  setGlassEnabled?: (enabled: boolean) => void
  glassTransparency?: number
  setGlassTransparency?: (transparency: number) => void
  glassBlur?: number
  setGlassBlur?: (blur: number) => void
  glassBackdrop?: GlassBackdrop
  setGlassBackdrop?: (backdrop: GlassBackdrop) => void
  resetGlass?: () => void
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
  glassEnabled: glassEnabledProp,
  setGlassEnabled: setGlassEnabledProp,
  glassTransparency: glassTransparencyProp,
  setGlassTransparency: setGlassTransparencyProp,
  glassBlur: glassBlurProp,
  setGlassBlur: setGlassBlurProp,
  glassBackdrop: glassBackdropProp,
  setGlassBackdrop: setGlassBackdropProp,
  resetGlass: resetGlassProp,
  query = '',
}: BasicSettingsProps) {
  const { t } = useTranslation()
  const storeGlassEnabled = useSettingsStore((s) => s.glassEnabled)
  const storeSetGlassEnabled = useSettingsStore((s) => s.setGlassEnabled)
  const storeGlassTransparency = useSettingsStore((s) => s.glassTransparency)
  const storeSetGlassTransparency = useSettingsStore((s) => s.setGlassTransparency)
  const storeGlassBlur = useSettingsStore((s) => s.glassBlur)
  const storeSetGlassBlur = useSettingsStore((s) => s.setGlassBlur)
  const storeGlassBackdrop = useSettingsStore((s) => s.glassBackdrop)
  const storeSetGlassBackdrop = useSettingsStore((s) => s.setGlassBackdrop)
  const storeResetGlass = useSettingsStore((s) => s.resetGlass)

  const glassEnabled = glassEnabledProp ?? storeGlassEnabled
  const setGlassEnabled = setGlassEnabledProp ?? storeSetGlassEnabled
  const glassTransparency = glassTransparencyProp ?? storeGlassTransparency
  const setGlassTransparency = setGlassTransparencyProp ?? storeSetGlassTransparency
  const glassBlur = glassBlurProp ?? storeGlassBlur
  const setGlassBlur = setGlassBlurProp ?? storeSetGlassBlur
  const glassBackdrop = glassBackdropProp ?? storeGlassBackdrop
  const setGlassBackdrop = setGlassBackdropProp ?? storeSetGlassBackdrop
  const resetGlass = resetGlassProp ?? storeResetGlass
  const lowEndAndroid = isLowEndAndroidDevice()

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
  const showGlass = matchesQuery(q, 'glass translucency transparency blur opacity frosted background readability')
  const showTextSize = matchesQuery(q, 'text size font scale readability zoom')
  const showLocale = matchesQuery(q, 'language hindi english currency inr usd eur gbp start screen daily home calendar')

  if (!showProfile && !showTheme && !showGlass && !showTextSize && !showLocale) {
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

      {(showTheme || showGlass || showTextSize || showLocale) && (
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

          {showGlass && (
            <div className="space-y-3 pt-4 border-t border-border/60" data-testid="glass-settings-section">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <label className="text-xs font-semibold text-text uppercase tracking-wider flex items-center gap-1.5">
                    <Sparkles size={13} className="text-primary" aria-hidden="true" />
                    {t('settings.glassTitle', 'Glass & Translucency')}
                  </label>
                  <p className="text-xs text-text-muted mt-0.5">
                    {t(
                      'settings.glassDesc',
                      'Frosted translucent surfaces for headers, docks, sheets, and hero cards',
                    )}
                  </p>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    onClick={resetGlass}
                    aria-label={t('settings.glassReset', 'Reset')}
                    className="h-8 px-2 text-xs text-text-muted"
                  >
                    <RotateCcw size={13} aria-hidden="true" />
                    <span>{t('settings.glassReset', 'Reset')}</span>
                  </Button>
                  <Button
                    type="button"
                    variant={glassEnabled ? 'primary' : 'outline'}
                    size="sm"
                    role="switch"
                    aria-checked={glassEnabled}
                    aria-label={t('settings.glassToggleLabel', 'Enable glass surfaces')}
                    data-testid="glass-toggle"
                    onClick={() => setGlassEnabled(!glassEnabled)}
                    className="h-8 px-3 text-xs"
                  >
                    {glassEnabled ? 'ON' : 'OFF'}
                  </Button>
                </div>
              </div>

              {!glassEnabled && (
                <div
                  data-testid="glass-disabled-note"
                  className="rounded-xl border border-border bg-surface-overlay/60 px-3 py-2 text-xs text-text-muted"
                >
                  <p>
                    {t(
                      'settings.glassDisabledNote',
                      'Turn on Glass above to adjust transparency, blur, and ambient background.',
                    )}
                  </p>
                  {lowEndAndroid && (
                    <p className="mt-1 text-text-secondary font-medium">
                      {t(
                        'settings.glassLowEndDefaultNote',
                        'Turned off by default on this device to keep scrolling fast.',
                      )}
                    </p>
                  )}
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between text-xs">
                    <label htmlFor="glass-transparency-slider" className="font-medium text-text">
                      {t('settings.glassTransparency', 'Transparency')}
                    </label>
                    <span className="font-mono tabular-nums text-text-muted">{glassTransparency}%</span>
                  </div>
                  <input
                    id="glass-transparency-slider"
                    data-testid="glass-transparency-slider"
                    type="range"
                    min={0}
                    max={100}
                    step={5}
                    value={glassTransparency}
                    disabled={!glassEnabled}
                    onChange={(e) => setGlassTransparency(Number(e.target.value))}
                    aria-label={t('settings.glassTransparency', 'Transparency')}
                    aria-valuemin={0}
                    aria-valuemax={100}
                    aria-valuenow={glassTransparency}
                    aria-valuetext={`${glassTransparency}%`}
                    className="w-full accent-primary cursor-pointer disabled:opacity-40"
                  />
                </div>

                <div className="space-y-1.5">
                  <div className="flex items-center justify-between text-xs">
                    <label htmlFor="glass-blur-slider" className="font-medium text-text">
                      {t('settings.glassBlur', 'Blur')}
                    </label>
                    <span className="font-mono tabular-nums text-text-muted">{glassBlur}px</span>
                  </div>
                  <input
                    id="glass-blur-slider"
                    data-testid="glass-blur-slider"
                    type="range"
                    min={0}
                    max={40}
                    step={2}
                    value={glassBlur}
                    disabled={!glassEnabled}
                    onChange={(e) => setGlassBlur(Number(e.target.value))}
                    aria-label={t('settings.glassBlur', 'Blur')}
                    aria-valuemin={0}
                    aria-valuemax={40}
                    aria-valuenow={glassBlur}
                    aria-valuetext={`${glassBlur}px`}
                    className="w-full accent-primary cursor-pointer disabled:opacity-40"
                  />
                </div>
              </div>

              <div className="space-y-1.5">
                <label className="text-xs font-medium text-text block">
                  {t('settings.glassBackdropLabel', 'Background')}
                </label>
                <div data-testid="glass-backdrop-selector" className={glassEnabled ? '' : 'opacity-45 pointer-events-none'}>
                  <SegmentedControl
                    value={glassBackdrop}
                    onChange={(v) => setGlassBackdrop(v as GlassBackdrop)}
                    options={[
                      { value: 'none', label: t('settings.glassBackdropNone', 'None') },
                      { value: 'subtle', label: t('settings.glassBackdropSubtle', 'Subtle') },
                      { value: 'vivid', label: t('settings.glassBackdropVivid', 'Vivid') },
                    ]}
                    size="sm"
                    className="w-full max-w-xs"
                  />
                </div>
              </div>

              {glassEnabled && glassTransparency > 80 && (
                <div
                  data-testid="glass-high-transparency-warning"
                  role="note"
                  className="flex items-start gap-2 rounded-xl border border-warning/40 bg-warning/10 px-3 py-2 text-xs text-text"
                >
                  <AlertTriangle size={14} className="text-warning shrink-0 mt-0.5" aria-hidden="true" />
                  <span>
                    {t(
                      'settings.glassHighTransparencyWarning',
                      'High transparency may reduce text readability over bright or busy content.',
                    )}
                  </span>
                </div>
              )}

              <div
                data-testid="glass-preview"
                className="relative overflow-hidden rounded-2xl border border-border p-3 bg-surface space-y-2"
              >
                <div
                  aria-hidden="true"
                  className="pointer-events-none absolute inset-0"
                  style={
                    !glassEnabled || glassBackdrop === 'none'
                      ? undefined
                      : {
                          backgroundImage:
                            glassBackdrop === 'vivid'
                              ? 'radial-gradient(16rem 10rem at 12% 20%, hsl(var(--color-primary) / 0.55), transparent 65%), radial-gradient(14rem 10rem at 88% 75%, hsl(var(--color-primary) / 0.42), transparent 65%), linear-gradient(120deg, hsl(var(--color-primary) / 0.16), transparent 60%)'
                              : 'radial-gradient(15rem 9rem at 15% 20%, hsl(var(--color-primary) / 0.30), transparent 68%), radial-gradient(13rem 9rem at 85% 80%, hsl(var(--color-primary) / 0.22), transparent 68%)',
                        }
                  }
                />
                {/* Background strip visible underneath glass bar */}
                <div
                  aria-hidden="true"
                  className="flex items-center justify-between px-2 text-xs font-semibold text-primary/80 select-none"
                >
                  <span>{t('settings.textSizePreview', 'Sample grocery expense')}</span>
                  <span className="tabular-nums">−₹240.00</span>
                </div>
                <div className="relative glass rounded-xl px-3.5 py-2.5 flex items-center justify-between gap-3">
                  <span className="text-xs font-semibold text-text">
                    {glassEnabled
                      ? t('settings.glassPreviewLabel', 'Frosted surface preview')
                      : t('settings.glassPreviewOff', 'Solid surface (glass off)')}
                  </span>
                  <span className="text-xs font-mono tabular-nums text-text-muted">
                    {glassEnabled ? `${glassTransparency}% · ${glassBlur}px` : 'OFF'}
                  </span>
                </div>
              </div>

              <p className="text-xs text-text-muted">
                {t(
                  'settings.glassContrastNote',
                  'Higher transparency lets more background color and motion show through.',
                )}
              </p>
            </div>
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
