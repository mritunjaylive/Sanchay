import React, { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import {
  AlertTriangle,
  Calendar,
  Check,
  Coins,
  Globe,
  Home,
  Info,
  Palette,
  RotateCcw,
  Sparkles,
  TrendingUp,
  Type,
  Zap,
} from 'lucide-react'
import type { Theme } from '@sanchay/shared'
import { Button, Card, Input, SegmentedControl, Select } from '../../../ui'
import { isLowEndAndroidDevice } from '../../../lib/platform'
import {
  DEFAULT_CUSTOM_ACCENT,
  type Accent,
  type FontScale,
  type GlassBackdrop,
  type StartScreen,
} from '../stores/settingsStore'
import { SettingsRow } from '../components/SettingsRow'

const ACCENTS: Array<{ id: Exclude<Accent, 'custom'>; label: string; color: string }> = [
  { id: 'teal', label: 'Teal', color: '#0F766E' },
  { id: 'blue', label: 'Blue', color: '#2563EB' },
  { id: 'violet', label: 'Violet', color: '#7C3AED' },
  { id: 'rose', label: 'Rose', color: '#E11D48' },
  { id: 'amber', label: 'Amber', color: '#D97706' },
  { id: 'emerald', label: 'Emerald', color: '#059669' },
]

export interface PreferencesSectionProps {
  visibleRowIds: Set<string>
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
  monthStartDay: string
  onMonthStartChange: (dayStr: string) => void
  useMarketValueInNetWorth: boolean
  setUseMarketValueInNetWorth: (enabled: boolean) => void
  animationsEnabled: boolean
  setAnimationsEnabled: (enabled: boolean) => void
  glassEnabled: boolean
  setGlassEnabled: (enabled: boolean) => void
  glassTransparency: number
  setGlassTransparency: (transparency: number) => void
  glassBlur: number
  setGlassBlur: (blur: number) => void
  glassBackdrop: GlassBackdrop
  setGlassBackdrop: (backdrop: GlassBackdrop) => void
  resetGlass: () => void
}

export function PreferencesSection({
  visibleRowIds,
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
  monthStartDay,
  onMonthStartChange,
  useMarketValueInNetWorth,
  setUseMarketValueInNetWorth,
  animationsEnabled,
  setAnimationsEnabled,
  glassEnabled,
  setGlassEnabled,
  glassTransparency,
  setGlassTransparency,
  glassBlur,
  setGlassBlur,
  glassBackdrop,
  setGlassBackdrop,
  resetGlass,
}: PreferencesSectionProps) {
  const { t } = useTranslation()
  const lowEndAndroid = isLowEndAndroidDevice()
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

  const showTheme = visibleRowIds.has('pref-theme')
  const showAccent = visibleRowIds.has('pref-accent')
  const showGlass = visibleRowIds.has('pref-glass')
  const showTextSize = visibleRowIds.has('pref-text-size')
  const showLang = visibleRowIds.has('pref-language')
  const showCurrency = visibleRowIds.has('pref-currency')
  const showStart = visibleRowIds.has('pref-start-screen')
  const showMonthStart = visibleRowIds.has('pref-month-start')
  const showMarketValue = visibleRowIds.has('pref-market-value')
  const showAnimations = visibleRowIds.has('pref-animations')

  if (
    !showTheme &&
    !showAccent &&
    !showGlass &&
    !showTextSize &&
    !showLang &&
    !showCurrency &&
    !showStart &&
    !showMonthStart &&
    !showMarketValue &&
    !showAnimations
  ) {
    return null
  }

  return (
    <Card className="rounded-2xl divide-y divide-border/60 overflow-hidden">
      <div className="px-4 py-3.5 border-b border-border/60">
        <h2 className="text-sm sm:text-base font-bold text-text">
          {t('settings.sectionPreferences', 'Preferences')}
        </h2>
        <p className="text-xs text-text-muted mt-0.5">
          {t('settings.sectionPreferencesDesc', 'Theme, accent, language, currency, and month start')}
        </p>
      </div>

      {showTheme && (
        <SettingsRow
          icon={<Palette size={16} />}
          label={t('settings.appearance', 'Appearance & Theme')}
          value={t(`settings.theme.${theme}`, theme)}
        >
          <SegmentedControl
            value={theme}
            onChange={(v) => setTheme(v as Theme)}
            options={[
              { value: 'system', label: t('settings.theme.system', 'System') },
              { value: 'light', label: t('settings.theme.light', 'Light') },
              { value: 'dark', label: t('settings.theme.dark', 'Dark') },
            ]}
            size="md"
            className="w-full max-w-md"
          />
        </SettingsRow>
      )}

      {showAccent && (
        <SettingsRow
          icon={<Palette size={16} />}
          label={t('settings.brandAccent', 'Brand Accent')}
          value={accent === 'custom' ? customAccentColor : accent || 'teal'}
          info={t('settings.brandAccentHint', 'Choose your primary accent color.')}
        >
          <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-6 gap-2">
            {ACCENTS.map((item) => {
              const isSelected = (accent || 'teal') === item.id
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setAccent(item.id)}
                  className={`min-h-[44px] sm:min-h-[36px] px-2 rounded-lg border flex items-center gap-2 text-xs font-medium transition-colors ${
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

          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 p-3 rounded-xl border border-border bg-surface">
            <div className="flex items-center gap-3">
              <label
                htmlFor="custom-accent-picker"
                className="relative w-10 h-10 rounded-lg border border-border overflow-hidden cursor-pointer shrink-0"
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
                  {t('settings.customAccentColor', 'Custom Accent Color')}
                </span>
                <span className="text-xs text-text-muted">
                  {t('settings.customAccentDesc', 'Use any hex accent color.')}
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
                className="w-28 font-mono text-xs"
              />
              <Button
                type="button"
                variant={accent === 'custom' ? 'primary' : 'outline'}
                size="sm"
                onClick={() => handleCustomHexChange(customHexInput)}
                className="min-h-[44px] sm:min-h-[36px] text-xs"
              >
                {accent === 'custom' ? t('common.active', 'Active') : t('common.apply', 'Apply')}
              </Button>
            </div>
          </div>
        </SettingsRow>
      )}

      {showGlass && (
        <SettingsRow
          testId="glass-settings-section"
          icon={<Sparkles size={16} />}
          label={t('settings.glassTitle', 'Glass & Translucency')}
          info={t(
            'settings.glassDesc',
            'Frosted translucent surfaces for headers, docks, sheets, and hero cards',
          )}
          warning={
            glassEnabled && glassTransparency > 80 ? (
              <span
                data-testid="glass-high-transparency-warning"
                role="note"
                className="inline-flex items-start gap-1.5"
              >
                <AlertTriangle size={14} className="shrink-0 mt-0.5" aria-hidden="true" />
                <span>
                  {t(
                    'settings.glassHighTransparencyWarning',
                    'High transparency may reduce text readability over bright or busy content.',
                  )}
                </span>
              </span>
            ) : undefined
          }
          action={
            <div className="flex items-center gap-1.5">
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={resetGlass}
                aria-label={t('settings.glassReset', 'Reset')}
                className="min-h-[44px] sm:min-h-[32px] px-2 text-xs text-text-muted"
              >
                <RotateCcw size={13} aria-hidden="true" />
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
                className="min-h-[44px] sm:min-h-[32px] px-3 text-xs"
              >
                {glassEnabled ? 'ON' : 'OFF'}
              </Button>
            </div>
          }
        >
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
                <p className="mt-1 font-medium">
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
                size="md"
                className="w-full max-w-xs"
              />
            </div>
          </div>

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
            <div
              aria-hidden="true"
              className="flex items-center justify-between px-2 text-xs font-semibold text-text-muted select-none"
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
        </SettingsRow>
      )}

      {showTextSize && (
        <SettingsRow
          icon={<Type size={16} />}
          label={t('settings.textSize', 'Text Size')}
          info={t('settings.textSizeHint', 'Scales typography, buttons, and spacing across all screens')}
        >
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
            className="rounded-xl border border-border bg-surface px-3 py-2.5 flex items-center justify-between gap-3"
          >
            <span className="text-sm font-medium text-text truncate">
              {t('settings.textSizePreview', 'Sample grocery expense')}
            </span>
            <span className="text-sm font-bold text-text tabular-nums shrink-0">
              {t('settings.textSizePreviewAmount', '−₹240.00')}
            </span>
          </div>
        </SettingsRow>
      )}

      {showLang && (
        <SettingsRow
          icon={<Globe size={16} />}
          label={t('settings.language', 'App Language')}
          value={currentLang === 'hi' ? 'हिन्दी' : 'English'}
          stackActionOnMobile
          action={
            <div className="w-full sm:w-44">
              <Select
                data-testid="lang-select"
                aria-label={t('settings.language', 'App Language')}
                value={currentLang}
                onChange={(e) => onLanguageChange(e.target.value as 'en' | 'hi')}
                options={[
                  { value: 'en', label: 'English' },
                  { value: 'hi', label: 'हिन्दी' },
                ]}
              />
            </div>
          }
        />
      )}

      {showCurrency && (
        <SettingsRow
          icon={<Coins size={16} />}
          label={t('settings.baseCurrency', 'Base Currency')}
          value={baseCurrency}
          stackActionOnMobile
          action={
            <div className="w-full sm:w-56">
              <Select
                aria-label={t('settings.baseCurrency', 'Base Currency')}
                value={baseCurrency}
                onChange={(e) => {
                  if (e.target.value !== baseCurrency) {
                    onRequestCurrencyChange(e.target.value)
                  }
                }}
                options={[
                  { value: 'INR', label: 'INR (₹)' },
                  { value: 'USD', label: 'USD ($)' },
                  { value: 'EUR', label: 'EUR (€)' },
                  { value: 'GBP', label: 'GBP (£)' },
                  { value: 'AED', label: 'AED (د.إ)' },
                ]}
              />
            </div>
          }
        />
      )}

      {showStart && (
        <SettingsRow
          icon={<Home size={16} />}
          label={t('settings.startScreen', 'Start Screen')}
          info={t('settings.startScreenHelper', 'Screen shown first when you open Sanchay')}
          stackActionOnMobile
          action={
            <div className="w-full sm:w-52">
              <Select
                aria-label={t('settings.startScreen', 'Start Screen')}
                value={startScreen}
                onChange={(e) => setStartScreen(e.target.value as StartScreen)}
                options={[
                  { value: 'daily', label: t('settings.startDaily', 'Transactions Daily') },
                  { value: 'home', label: t('settings.startHome', 'Home Dashboard') },
                  { value: 'calendar', label: t('settings.startCalendar', 'Transactions Calendar') },
                ]}
              />
            </div>
          }
        />
      )}

      {showMonthStart && (
        <SettingsRow
          icon={<Calendar size={16} />}
          label={t('settings.monthStartDay', 'Month Start Day (1 to 28)')}
          info={t('settings.monthStartHelper', 'Aligns monthly reports with your salary date (e.g. 1st or 25th)')}
          action={
            <div className="w-24">
              <Input
                type="number"
                min="1"
                max="28"
                aria-label={t('settings.monthStartDay', 'Month Start Day (1 to 28)')}
                value={monthStartDay}
                onChange={(e) => onMonthStartChange(e.target.value)}
              />
            </div>
          }
        />
      )}

      {showMarketValue && (
        <SettingsRow
          icon={<TrendingUp size={16} />}
          label={t('settings.useMarketValueInNetWorth', 'Use Current Value in Net Worth')}
          info={t(
            'settings.useMarketValueInNetWorthDesc',
            'Count recorded market valuations for investment accounts instead of invested cost basis',
          )}
          action={
            <Button
              type="button"
              variant={useMarketValueInNetWorth ? 'primary' : 'outline'}
              size="sm"
              role="switch"
              aria-checked={useMarketValueInNetWorth}
              onClick={() => setUseMarketValueInNetWorth(!useMarketValueInNetWorth)}
              className="min-h-[44px] sm:min-h-[34px] px-3 text-xs"
            >
              {useMarketValueInNetWorth ? 'ON' : 'OFF'}
            </Button>
          }
        >
          <div className="flex items-start gap-2 rounded-xl border border-border/70 bg-surface px-3 py-2 text-xs text-text-muted">
            <Info size={14} className="text-text-muted shrink-0 mt-0.5" aria-hidden="true" />
            <span>
              {t(
                'settings.netWorthPlainHelper',
                'Total Net Worth: Assets minus credit card & loan balances (excluding archived or hidden accounts).',
              )}
            </span>
          </div>
        </SettingsRow>
      )}

      {showAnimations && (
        <SettingsRow
          icon={<Zap size={16} />}
          label={t('settings.animationsEnabled', 'Animations & Motion')}
          info={t(
            'settings.animationsHelper',
            'Animate numbers, transitions, and charts (off saves battery on older devices)',
          )}
          action={
            <Button
              type="button"
              variant={animationsEnabled ? 'primary' : 'outline'}
              size="sm"
              role="switch"
              aria-checked={animationsEnabled}
              onClick={() => setAnimationsEnabled(!animationsEnabled)}
              className="min-h-[44px] sm:min-h-[34px] px-3 text-xs"
            >
              {animationsEnabled ? 'ON' : 'OFF'}
            </Button>
          }
        />
      )}
    </Card>
  )
}
