import React, { useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { useAuthStore } from '../../auth/stores/authStore'
import { useSettingsStore } from '../stores/settingsStore'
import { useSyncStore } from '../../sync/stores/syncStore'
import { syncEngine } from '../../sync/services/syncEngine'
import { profileRepo } from '../../../db/repositories/profileRepo'
import { db } from '../../../db/db'
import {
  Page,
  PageHeader,
  Card,
  Button,
  Input,
  Select,
  Badge,
  Modal,
  Avatar,
  Logo,
  BrandName,
  SegmentedControl,
} from '../../../ui'
import { EditProfileModal } from '../../auth/components/EditProfileModal'
import { fxService } from '../../fx/services/fxService'
import { todayLocal } from '../../../domain/dates'
import { useAppLock } from '../../auth/hooks/useAppLock'
import { AUTO_LOCK_OPTIONS } from '../../auth/stores/appLockStore'
import { isPlatformBiometricAvailable } from '../../../lib/webauthn'
import { collectFullBackupPayload, createEncryptedBackup } from '../../../lib/backup'
import {
  Moon,
  Sun,
  Monitor,

  Shield,
  Download,
  RefreshCw,
  LogOut,
  Lock,
  Eye,
  EyeOff,
  AlertTriangle,
  User,
  Pencil,
  Check,
  Palette,
  Database,
  Info,
  Fingerprint,
  KeyRound,
  Upload,
} from 'lucide-react'
import type { Theme } from '@sanchay/shared'
import {
  DEFAULT_CUSTOM_ACCENT,
  type Accent,
  type StartScreen,
  type InputOrder,
  type TimeInputMode,
} from '../stores/settingsStore'

const ACCENTS: Array<{ id: Exclude<Accent, 'custom'>; label: string; color: string }> = [
  { id: 'teal', label: 'Teal', color: '#0F766E' },
  { id: 'blue', label: 'Blue', color: '#2563EB' },
  { id: 'violet', label: 'Violet', color: '#7C3AED' },
  { id: 'rose', label: 'Rose', color: '#E11D48' },
  { id: 'amber', label: 'Amber', color: '#D97706' },
  { id: 'emerald', label: 'Emerald', color: '#059669' },
]

type SettingsTab = 'profile' | 'preferences' | 'security' | 'data' | 'account' | 'about'

export default function SettingsScreen() {
  const { t, i18n } = useTranslation()
  const navigate = useNavigate()
  const user = useAuthStore((s) => s.session?.user)
  const profile = useAuthStore((s) => s.profile)
  const signOut = useAuthStore((s) => s.signOut)
  const signOutAll = useAuthStore((s) => s.signOutAll)
  const deleteAccount = useAuthStore((s) => s.deleteAccount)

  const {
    theme,
    setTheme,
    accent,
    setAccent,
    customAccentColor,
    setCustomAccentColor,
    locale,
    setLocale,
    baseCurrency,
    setBaseCurrency,
    hideBalances,
    setHideBalances,
    startScreen,
    setStartScreen,
    inputOrder,
    setInputOrder,
    showDescriptionInList,
    setShowDescriptionInList,
    autocompleteEnabled,
    setAutocompleteEnabled,
    timeInputMode,
    setTimeInputMode,
    subcategoriesEnabled,
    setSubcategoriesEnabled,
  } = useSettingsStore()

  const [activeTab, setActiveTab] = useState<SettingsTab>('profile')
  const [isEditProfileOpen, setIsEditProfileOpen] = useState(false)
  const [customHexInput, setCustomHexInput] = useState(customAccentColor || DEFAULT_CUSTOM_ACCENT)

  useEffect(() => {
    setCustomHexInput(customAccentColor || DEFAULT_CUSTOM_ACCENT)
  }, [customAccentColor])

  const displayName =
    profile?.displayName ||
    (user?.user_metadata?.full_name as string | undefined) ||
    user?.email?.split('@')[0] ||
    'User'

  const avatarUrl =
    (user?.user_metadata?.avatar_url as string | undefined) ||
    (user?.id ? localStorage.getItem(`sanchay_user_avatar_${user.id}`) : null) ||
    null

  const {
    hasPin,
    hasBiometric,
    autoLockMinutes,
    setPin,
    removePin,
    updateAutoLockMinutes,
    enableBiometric,
    disableBiometric,
  } = useAppLock()
  const [isPinModalOpen, setIsPinModalOpen] = useState(false)
  const [newPin, setNewPin] = useState('')
  const [confirmPin, setConfirmPin] = useState('')
  const [pinError, setPinError] = useState<string | null>(null)
  const [isBiometricSupported, setIsBiometricSupported] = useState(false)
  const [biometricBusy, setBiometricBusy] = useState(false)

  useEffect(() => {
    void isPlatformBiometricAvailable().then(setIsBiometricSupported)
  }, [])

  const handleAutoLockChange = async (valueStr: string) => {
    const nextMinutes = Number(valueStr)
    const result = await updateAutoLockMinutes(nextMinutes)
    if (!result.success && result.error === 'pin_required') {
      const currentPin = window.prompt('Enter your current PIN to relax the auto-lock timeout:')
      if (!currentPin) return
      const retry = await updateAutoLockMinutes(nextMinutes, currentPin)
      if (!retry.success) {
        window.alert(
          retry.error === 'locked_out'
            ? 'Too many incorrect attempts. Please try again later.'
            : 'Incorrect PIN. Auto-lock timeout unchanged.',
        )
      }
    }
  }

  const handleToggleBiometric = async () => {
    setBiometricBusy(true)
    try {
      if (hasBiometric) {
        await disableBiometric()
      } else {
        const res = await enableBiometric(user?.email ?? 'Sanchay User')
        if (!res.success && res.error) {
          window.alert(res.error)
        }
      }
    } finally {
      setBiometricBusy(false)
    }
  }

  const handleSavePin = async (e: React.FormEvent) => {
    e.preventDefault()
    setPinError(null)
    if (!/^\d{4,6}$/.test(newPin)) {
      setPinError('PIN must be 4 to 6 numeric digits')
      return
    }
    if (newPin !== confirmPin) {
      setPinError('PINs do not match')
      return
    }
    await setPin(newPin)
    setIsPinModalOpen(false)
    setNewPin('')
    setConfirmPin('')
  }

  const handleRemovePin = async () => {
    if (!window.confirm('Are you sure you want to remove the PIN lock?')) return
    // Removing the lock requires proving knowledge of the current PIN.
    const currentPin = window.prompt('Enter your current PIN to remove the lock:')
    if (!currentPin) return
    const result = await removePin(currentPin)
    if (!result.success) {
      window.alert(
        result.error === 'locked_out'
          ? 'Too many incorrect attempts. Please try again later.'
          : 'Incorrect PIN. The lock was not removed.',
      )
    }
  }

  const { status: syncStatus, lastSyncAt, pendingCount } = useSyncStore()
  const [isExporting, setIsExporting] = useState(false)
  const [isEncModalOpen, setIsEncModalOpen] = useState(false)
  const [encPassphrase, setEncPassphrase] = useState('')
  const [encConfirmPassphrase, setEncConfirmPassphrase] = useState('')
  const [encError, setEncError] = useState<string | null>(null)
  const [isEncExporting, setIsEncExporting] = useState(false)
  const [isDeleting, setIsDeleting] = useState(false)
  const [monthStartDay, setMonthStartDay] = useState(profile?.monthStartDay?.toString() ?? '1')

  // Base Currency Change Migration State
  const [pendingCurrency, setPendingCurrency] = useState<string | null>(null)
  const [shouldConvertBudgets, setShouldConvertBudgets] = useState(true)
  const [isConvertingCurrency, setIsConvertingCurrency] = useState(false)
  const [conversionProgress, setConversionProgress] = useState<{ processed: number; total: number } | null>(null)

  const handleConfirmCurrencyChange = async () => {
    if (!pendingCurrency) return
    setIsConvertingCurrency(true)
    setConversionProgress({ processed: 0, total: 1 })

    try {
      const oldCurrency = baseCurrency
      const newCurrency = pendingCurrency

      await fxService.recomputeAllBaseAmounts(newCurrency, (processed, total) => {
        setConversionProgress({ processed, total })
      })

      if (shouldConvertBudgets) {
        await fxService.convertAllBudgets(oldCurrency, newCurrency)
      }

      setBaseCurrency(newCurrency)
      if (user) {
        await profileRepo.update(user.id, { baseCurrency: newCurrency })
      }

      setPendingCurrency(null)
    } catch (err) {
      console.error('Failed to change base currency:', err)
      alert('Failed to change base currency. Please try again.')
    } finally {
      setIsConvertingCurrency(false)
      setConversionProgress(null)
    }
  }

  // Active language resolution
  const currentLang = (i18n.resolvedLanguage || i18n.language || locale || 'en').startsWith('hi') ? 'hi' : 'en'

  const handleLanguageChange = async (lang: string) => {
    const newLocale = lang === 'hi' ? 'hi-IN' : 'en-IN'
    setLocale(newLocale)
    try {
      localStorage.setItem('i18nextLng', lang)
    } catch {
      // ignore
    }
    await i18n.changeLanguage(lang)
    if (typeof document !== 'undefined') {
      document.documentElement.lang = lang
    }
    if (user) {
      void profileRepo.update(user.id, { locale: newLocale })
    }
  }

  const handleMonthStartChange = async (dayStr: string) => {
    setMonthStartDay(dayStr)
    const day = parseInt(dayStr, 10) || 1
    if (user) {
      await profileRepo.update(user.id, { monthStartDay: day })
    }
  }

  const handleFullExport = async () => {
    setIsExporting(true)
    try {
      const data = await collectFullBackupPayload()
      const jsonStr = JSON.stringify(data, null, 2)
      const blob = new Blob([jsonStr], { type: 'application/json' })
      const url = URL.createObjectURL(blob)
      const link = document.createElement('a')
      link.href = url
      link.download = `sanchay-backup-${todayLocal()}.json`
      link.click()
      URL.revokeObjectURL(url)
    } finally {
      setIsExporting(false)
    }
  }

  const handleEncryptedExport = async (e: React.FormEvent) => {
    e.preventDefault()
    setEncError(null)
    if (encPassphrase.length < 8) {
      setEncError(t('settings.passphraseMinLength', 'Passphrase must be at least 8 characters.'))
      return
    }
    if (encPassphrase !== encConfirmPassphrase) {
      setEncError(t('settings.passphraseMismatch', 'Passphrases do not match.'))
      return
    }

    setIsEncExporting(true)
    try {
      const encryptedPayload = await createEncryptedBackup(encPassphrase)
      const blob = new Blob([encryptedPayload], { type: 'application/octet-stream' })
      const url = URL.createObjectURL(blob)
      const link = document.createElement('a')
      link.href = url
      link.download = `sanchay-backup-${todayLocal()}.sanchay.enc`
      link.click()
      URL.revokeObjectURL(url)
      setIsEncModalOpen(false)
      setEncPassphrase('')
      setEncConfirmPassphrase('')
    } catch (err) {
      setEncError(err instanceof Error ? err.message : 'Failed to create encrypted backup')
    } finally {
      setIsEncExporting(false)
    }
  }

  const handleManualSync = () => {
    syncEngine.triggerSync(true)
  }

  const handleDeleteAccount = async () => {
    const confirmation = window.prompt(
      'WARNING: This will permanently delete your account, transactions, and cloud data. Type "DELETE" to confirm:',
    )
    if (confirmation === 'DELETE') {
      setIsDeleting(true)
      try {
        await deleteAccount()
        navigate('/auth/sign-in')
      } catch {
        alert('Failed to delete account. Please try again.')
      } finally {
        setIsDeleting(false)
      }
    }
  }

  const navItems = [
    { id: 'profile' as const, label: t('settings.profile', 'Profile'), icon: User },
    { id: 'preferences' as const, label: t('settings.preferences', 'Preferences'), icon: Palette },
    { id: 'security' as const, label: t('settings.privacy', 'Security'), icon: Shield },
    { id: 'data' as const, label: t('settings.syncAndData', 'Data & Sync'), icon: Database },
    { id: 'account' as const, label: t('settings.accountSecurity', 'Account'), icon: LogOut },
    { id: 'about' as const, label: t('settings.about', 'About'), icon: Info },
  ]

  const handleCustomHexChange = (raw: string) => {
    setCustomHexInput(raw)
    if (/^#[0-9a-fA-F]{6}$/.test(raw.trim())) {
      setCustomAccentColor(raw.trim())
    }
  }

  return (
    <Page width="default" className="space-y-5">
      <PageHeader
        title={t('settings.title', 'Settings')}
        subtitle={t('settings.subtitle', 'Manage preferences, accent color, currency, security, and data')}
      />

      {/* Unified Horizontal Tab Strip (zero nested left sidebar) */}
      <div className="border-b border-border overflow-x-auto no-scrollbar -mx-1 px-1">
        <div className="inline-flex items-center gap-1 min-w-full sm:min-w-0">
          {navItems.map((item) => {
            const Icon = item.icon
            const isActive = activeTab === item.id
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setActiveTab(item.id)}
                className={`relative px-3.5 py-2.5 text-xs font-semibold flex items-center gap-1.5 whitespace-nowrap transition-colors border-b-2 -mb-px ${
                  isActive
                    ? 'border-primary text-primary'
                    : 'border-transparent text-text-muted hover:text-text'
                }`}
              >
                <Icon size={14} />
                <span>{item.label}</span>
              </button>
            )
          })}
        </div>
      </div>

      {/* Full-width Responsive Content Area */}
      <div className="space-y-5">
        {/* PROFILE SECTION */}
        {activeTab === 'profile' && (
          <Card className="p-5 sm:p-6 space-y-5">
            <div className="flex items-center justify-between pb-3 border-b border-border/60">
              <div className="flex items-center gap-2">
                <User size={17} className="text-primary" />
                <h2 className="text-sm sm:text-base font-bold text-text">{t('settings.profile', 'Profile')}</h2>
              </div>
              <Button
                variant="outline"
                size="sm"
                leftIcon={<Pencil size={13} />}
                onClick={() => setIsEditProfileOpen(true)}
                className="h-8 text-xs"
              >
                {t('settings.editProfile', 'Edit Profile')}
              </Button>
            </div>

            <div className="flex items-center gap-4 p-4 bg-surface rounded-xl border border-border">
              <Avatar
                src={avatarUrl}
                name={displayName}
                size="lg"
                className="ring-1 ring-border shrink-0"
              />
              <div className="min-w-0 flex-1">
                <h3 className="text-base font-bold text-text truncate">{displayName}</h3>
                <p className="text-xs text-text-muted truncate mt-0.5">
                  {user?.email || t('auth.offlineMode', 'Offline Account')}
                </p>
                <div className="mt-2.5 flex items-center gap-1.5 flex-wrap">
                  <Badge variant="neutral" size="sm" className="font-mono text-[10px]">
                    {profile?.baseCurrency || baseCurrency}
                  </Badge>
                  <Badge variant="neutral" size="sm" className="text-[10px]">
                    {currentLang === 'hi' ? 'हिन्दी (Hindi)' : 'English'}
                  </Badge>
                  {hasPin && (
                    <Badge variant="primary" size="sm" className="text-[10px]">
                      PIN Locked
                    </Badge>
                  )}
                </div>
              </div>
            </div>
          </Card>
        )}

        {/* PREFERENCES SECTION */}
        {activeTab === 'preferences' && (
          <Card className="p-5 sm:p-6 space-y-6">
            <div className="flex items-center gap-2 pb-3 border-b border-border/60">
              <Palette size={17} className="text-primary" />
              <h2 className="text-sm sm:text-base font-bold text-text">{t('settings.preferences', 'Preferences')}</h2>
            </div>

            {/* Theme Mode */}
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

            {/* Single Brand Accent Color (Presets + Manual Custom Picker) */}
            <div className="space-y-3 pt-4 border-t border-border/60">
              <div className="flex items-center justify-between">
                <div>
                  <span className="text-xs font-semibold text-text uppercase tracking-wider block">
                    {t('settings.brandAccent', 'Brand Accent Color')}
                  </span>
                  <span className="text-[11px] text-text-muted">
                    {t('settings.brandAccentHint', 'Used as the single active highlight across light & dark surfaces.')}
                  </span>
                </div>
                <span className="text-[11px] font-mono text-text-muted uppercase">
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

              {/* Manual Custom Color Picker */}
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
                    <span className="text-[11px] text-text-muted">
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

            {/* Language & Base Currency */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-4 border-t border-border/60">
              <Select
                data-testid="lang-select"
                label={t('settings.language', 'Language')}
                value={currentLang}
                onChange={(e) => handleLanguageChange(e.target.value as 'en' | 'hi')}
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
                    setPendingCurrency(e.target.value)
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
            </div>

            <div className="pt-4 border-t border-border/60">
              <Input
                type="number"
                min="1"
                max="28"
                label={t('settings.monthStartDay', 'Month Start Day (1 to 28)')}
                value={monthStartDay}
                onChange={(e) => handleMonthStartChange(e.target.value)}
                helperText={t('settings.monthStartHelper', 'Aligns monthly reports with your salary date')}
                className="sm:max-w-xs"
              />
            </div>

            {/* Money Manager Power-User Category & Tag Settings */}
            <div className="space-y-3 pt-4 border-t border-border/60">
              <span className="text-xs font-semibold text-text uppercase tracking-wider block">
                {t('settings.categoryRepeatSection', 'Category & Tag Configuration')}
              </span>
              <div className="divide-y divide-border/60 border border-border rounded-xl overflow-hidden bg-surface">
                <button
                  type="button"
                  onClick={() => navigate('/categories?kind=income')}
                  className="w-full px-3.5 py-2.5 flex items-center justify-between text-xs font-medium text-text hover:bg-surface-overlay transition-colors"
                >
                  <span>{t('settings.incomeCategorySetting', 'Income Category Setting')}</span>
                  <span className="text-text-muted">→</span>
                </button>
                <button
                  type="button"
                  onClick={() => navigate('/categories?kind=expense')}
                  className="w-full px-3.5 py-2.5 flex items-center justify-between text-xs font-medium text-text hover:bg-surface-overlay transition-colors"
                >
                  <span>{t('settings.expenseCategorySetting', 'Expense Category Setting')}</span>
                  <span className="text-text-muted">→</span>
                </button>
                <button
                  type="button"
                  onClick={() => navigate('/categories?kind=transfer')}
                  className="w-full px-3.5 py-2.5 flex items-center justify-between text-xs font-medium text-text hover:bg-surface-overlay transition-colors"
                >
                  <span>{t('settings.transferCategorySetting', 'Transfer Category Setting')}</span>
                  <span className="text-text-muted">→</span>
                </button>
                <div className="px-3.5 py-2.5 flex items-center justify-between text-xs">
                  <div>
                    <span className="font-medium text-text block">
                      {t('settings.subcategorySetting', 'Subcategory')}
                    </span>
                    <span className="text-[11px] text-text-muted">
                      {t('settings.subcategorySettingDesc', 'Group subcategories inside parent categories')}
                    </span>
                  </div>
                  <Button
                    type="button"
                    variant={subcategoriesEnabled ? 'primary' : 'outline'}
                    size="sm"
                    onClick={() => setSubcategoriesEnabled(!subcategoriesEnabled)}
                    className="h-7 px-3 text-[11px]"
                  >
                    {subcategoriesEnabled ? 'ON' : 'OFF'}
                  </Button>
                </div>
                <button
                  type="button"
                  onClick={() => navigate('/categories?tab=tags')}
                  className="w-full px-3.5 py-2.5 flex items-center justify-between text-xs font-medium text-text hover:bg-surface-overlay transition-colors"
                >
                  <span>{t('settings.tagSettings', 'Tag Settings')}</span>
                  <span className="text-text-muted">→</span>
                </button>
              </div>
            </div>

            {/* Entry & Workflow Preferences */}
            <div className="space-y-3 pt-4 border-t border-border/60">
              <span className="text-xs font-semibold text-text uppercase tracking-wider block">
                {t('settings.entryPreferences', 'Entry & Workflow Preferences')}
              </span>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                <Select
                  label={t('settings.startScreen', 'Start Screen')}
                  value={startScreen}
                  onChange={(e) => setStartScreen(e.target.value as StartScreen)}
                  options={[
                    { value: 'home', label: t('settings.startHome', 'Home Dashboard') },
                    { value: 'daily', label: t('settings.startDaily', 'Daily Transactions') },
                    { value: 'calendar', label: t('settings.startCalendar', 'Calendar') },
                  ]}
                />
                <Select
                  label={t('settings.inputOrder', 'Input Order (Mobile Sheet)')}
                  value={inputOrder}
                  onChange={(e) => setInputOrder(e.target.value as InputOrder)}
                  options={[
                    { value: 'amount_first', label: t('settings.inputAmountFirst', 'From Amount') },
                    { value: 'category_first', label: t('settings.inputCategoryFirst', 'From Category') },
                  ]}
                />
                <Select
                  label={t('settings.timeInputMode', 'Time Input Mode')}
                  value={timeInputMode}
                  onChange={(e) => setTimeInputMode(e.target.value as TimeInputMode)}
                  options={[
                    { value: 'input_only_desc', label: t('settings.timeOnlyDesc', 'Show in Ledger Only') },
                    { value: 'always_show', label: t('settings.timeAlwaysShow', 'Always Show Time Picker') },
                    { value: 'off', label: t('settings.timeOff', 'Off') },
                  ]}
                />
                <div className="flex flex-col justify-between gap-2 p-3 rounded-lg border border-border bg-surface text-xs">
                  <label className="flex items-center justify-between gap-2 cursor-pointer">
                    <span className="font-medium text-text">
                      {t('settings.showDescriptionInList', 'Show Description in Ledger')}
                    </span>
                    <input
                      type="checkbox"
                      checked={showDescriptionInList}
                      onChange={(e) => setShowDescriptionInList(e.target.checked)}
                      className="w-4 h-4 rounded border-border text-primary focus:ring-primary"
                    />
                  </label>
                  <label className="flex items-center justify-between gap-2 cursor-pointer pt-1.5 border-t border-border/50">
                    <span className="font-medium text-text">
                      {t('settings.autocompleteEnabled', 'Payee Autocomplete')}
                    </span>
                    <input
                      type="checkbox"
                      checked={autocompleteEnabled}
                      onChange={(e) => setAutocompleteEnabled(e.target.checked)}
                      className="w-4 h-4 rounded border-border text-primary focus:ring-primary"
                    />
                  </label>
                </div>
              </div>
            </div>
          </Card>
        )}

        {/* SECURITY & PRIVACY SECTION */}
        {activeTab === 'security' && (
          <Card className="p-5 sm:p-6 space-y-5">
            <div className="flex items-center gap-2 pb-3 border-b border-border/60">
              <Shield size={17} className="text-primary" />
              <h2 className="text-sm sm:text-base font-bold text-text">{t('settings.privacy', 'Privacy & Security')}</h2>
            </div>

            <div className="flex items-center justify-between p-3.5 bg-surface rounded-lg border border-border">
              <div>
                <span className="text-sm font-semibold text-text block">
                  {t('settings.hideBalances', 'Hide Account Balances')}
                </span>
                <span className="text-xs text-text-muted">
                  {t('settings.hideBalancesDesc', 'Mask amounts across all screens for privacy in public')}
                </span>
              </div>
              <Button
                variant={hideBalances ? 'primary' : 'outline'}
                size="sm"
                onClick={() => setHideBalances(!hideBalances)}
                className="h-9 px-3"
              >
                {hideBalances ? <EyeOff size={15} /> : <Eye size={15} />}
              </Button>
            </div>

            <div className="flex items-center justify-between p-3.5 bg-surface rounded-lg border border-border">
              <div>
                <span className="text-sm font-semibold text-text block">
                  {t('settings.pinLock', 'PIN App Lock')}
                </span>
                <span className="text-xs text-text-muted">
                  {hasPin
                    ? t('settings.pinLockActive', 'PIN protection active • Locks when app is minimized or hidden.')
                    : t('settings.pinLockInactive', 'Require a 4 to 6-digit PIN to open the app.')}
                </span>
              </div>
              <div className="flex items-center gap-2">
                {hasPin ? (
                  <>
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() => {
                        setPinError(null)
                        setNewPin('')
                        setConfirmPin('')
                        setIsPinModalOpen(true)
                      }}
                      className="h-8 text-xs"
                    >
                      {t('settings.changePin', 'Change')}
                    </Button>
                    <Button
                      variant="danger"
                      size="sm"
                      onClick={handleRemovePin}
                      className="h-8 text-xs"
                    >
                      {t('settings.removePin', 'Remove')}
                    </Button>
                  </>
                ) : (
                  <Button
                    variant="outline"
                    size="sm"
                    leftIcon={<Lock size={14} />}
                    onClick={() => {
                      setPinError(null)
                      setNewPin('')
                      setConfirmPin('')
                      setIsPinModalOpen(true)
                    }}
                    className="h-8 text-xs"
                  >
                    {t('settings.setPin', 'Set PIN')}
                  </Button>
                )}
              </div>
            </div>

            {hasPin && (
              <div className="space-y-4 p-3.5 bg-surface rounded-lg border border-border">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div>
                    <span className="text-sm font-semibold text-text block">
                      {t('settings.autoLockTimeout', 'Auto-Lock Grace Period')}
                    </span>
                    <span className="text-xs text-text-muted">
                      {t('settings.autoLockDesc', 'How soon Sanchay locks after leaving the app.')}
                    </span>
                  </div>
                  <Select
                    aria-label={t('settings.autoLockTimeout', 'Auto-Lock Grace Period')}
                    value={String(autoLockMinutes)}
                    onChange={(e) => void handleAutoLockChange(e.target.value)}
                    options={AUTO_LOCK_OPTIONS.map((opt) => ({
                      value: String(opt.value),
                      label: t(opt.labelKey, opt.defaultLabel),
                    }))}
                    className="sm:w-52"
                  />
                </div>

                {isBiometricSupported && (
                  <div className="flex items-center justify-between pt-3 border-t border-border/60">
                    <div>
                      <span className="text-sm font-semibold text-text block">
                        {t('settings.biometricLock', 'Biometric Unlock')}
                      </span>
                      <span className="text-xs text-text-muted">
                        {hasBiometric
                          ? t('settings.biometricActive', 'Face ID / Fingerprint enabled alongside PIN fallback.')
                          : t('settings.biometricInactive', 'Use device biometrics to unlock Sanchay faster.')}
                      </span>
                    </div>
                    <Button
                      variant={hasBiometric ? 'danger' : 'outline'}
                      size="sm"
                      isLoading={biometricBusy}
                      leftIcon={<Fingerprint size={14} />}
                      onClick={() => void handleToggleBiometric()}
                      className="h-8 text-xs"
                    >
                      {hasBiometric
                        ? t('settings.disableBiometric', 'Disable')
                        : t('settings.enableBiometric', 'Enable')}
                    </Button>
                  </div>
                )}
              </div>
            )}
          </Card>
        )}

        {/* DATA & SYNC SECTION */}
        {activeTab === 'data' && (
          <Card className="p-5 sm:p-6 space-y-5">
            <div className="flex items-center gap-2 pb-3 border-b border-border/60">
              <Database size={17} className="text-primary" />
              <h2 className="text-sm sm:text-base font-bold text-text">{t('settings.syncAndData', 'Cloud Sync & Data Backup')}</h2>
            </div>

            <div className="flex items-center justify-between p-3.5 bg-surface rounded-lg border border-border text-xs">
              <div>
                <div className="flex items-center gap-2">
                  <span className="font-semibold text-text">{t('settings.syncStatus', 'Sync Status')}:</span>
                  <Badge variant={syncStatus === 'synced' ? 'success' : syncStatus === 'error' ? 'danger' : 'neutral'}>
                    {syncStatus}
                  </Badge>
                </div>
                <p className="text-text-muted mt-1">
                  {t('settings.lastSynced', 'Last synced')}: {lastSyncAt ? new Date(lastSyncAt).toLocaleTimeString() : t('settings.never', 'Never')}
                  {pendingCount > 0 ? ` • ${t('settings.pendingChanges', { count: pendingCount, defaultValue: `${pendingCount} pending local changes` })}` : ''}
                </p>
              </div>

              <Button
                variant="outline"
                size="sm"
                leftIcon={<RefreshCw size={14} />}
                onClick={handleManualSync}
                className="h-8 text-xs"
              >
                {t('settings.syncNow', 'Sync Now')}
              </Button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <Button
                variant="primary"
                className="w-full"
                leftIcon={<KeyRound size={15} />}
                onClick={() => {
                  setEncError(null)
                  setEncPassphrase('')
                  setEncConfirmPassphrase('')
                  setIsEncModalOpen(true)
                }}
              >
                {t('settings.exportEncrypted', 'Export Encrypted Backup (.sanchay.enc)')}
              </Button>

              <Button
                variant="secondary"
                className="w-full"
                leftIcon={<Download size={15} />}
                isLoading={isExporting}
                onClick={handleFullExport}
              >
                {t('settings.exportAll', 'Export All Data as JSON Backup')}
              </Button>
            </div>

            <div className="pt-4 border-t border-border/60 grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="flex items-center justify-between gap-3 p-3.5 bg-surface rounded-lg border border-border">
                <div>
                  <span className="text-xs font-semibold text-text block">
                    {t('settings.importDataTitle', 'Import Data')}
                  </span>
                  <span className="text-[11px] text-text-muted">
                    {t('settings.importDataDesc', 'CSV, Money Manager (.mmbak), SQLite, or Backup')}
                  </span>
                </div>
                <Button
                  variant="outline"
                  size="sm"
                  leftIcon={<Upload size={14} />}
                  onClick={() => navigate('/import')}
                  className="h-8 text-xs shrink-0"
                >
                  {t('common.open', 'Open')}
                </Button>
              </div>

              <div className="flex items-center justify-between gap-3 p-3.5 bg-surface rounded-lg border border-border">
                <div>
                  <span className="text-xs font-semibold text-text block">
                    {t('export.title', 'Export Data')}
                  </span>
                  <span className="text-[11px] text-text-muted">
                    {t('settings.exportCenterDesc', 'Download CSV, Excel (.xlsx), PDF, or TSV')}
                  </span>
                </div>
                <Button
                  variant="outline"
                  size="sm"
                  leftIcon={<Download size={14} />}
                  onClick={() => navigate('/export')}
                  className="h-8 text-xs shrink-0"
                >
                  {t('common.open', 'Open')}
                </Button>
              </div>
            </div>
          </Card>
        )}

        {/* ACCOUNT & SECURITY SECTION */}
        {activeTab === 'account' && (
          <Card className="p-5 sm:p-6 space-y-5 border-danger/30">
            <div className="flex items-center gap-2 pb-3 border-b border-border/60 text-danger">
              <LogOut size={17} />
              <h2 className="text-sm sm:text-base font-bold">{t('settings.accountSecurity', 'Account & Security')}</h2>
            </div>

            <p className="text-xs text-text-muted leading-relaxed">
              Manage sessions and account termination. Sign out from this device or all active sessions.
            </p>

            <div className="flex flex-col sm:flex-row gap-3">
              <Button
                variant="outline"
                className="flex-1"
                onClick={async () => {
                  const result = await signOut()
                  if (!result.ok) {
                    const proceed = window.confirm(
                      `${result.pending} change(s) have not synced yet. Signing out now will permanently discard them. Sign out anyway?`,
                    )
                    if (!proceed) return
                    await signOut({ discardUnsynced: true })
                  }
                  navigate('/auth/sign-in')
                }}
              >
                {t('settings.signOut', 'Sign Out')}
              </Button>

              <Button
                variant="outline"
                className="flex-1"
                onClick={async () => {
                  if (window.confirm('Sign out from all active devices and sessions?')) {
                    const result = await signOutAll()
                    if (!result.ok) {
                      const proceed = window.confirm(
                        `${result.pending} change(s) have not synced yet. Signing out now will permanently discard them. Sign out anyway?`,
                      )
                      if (!proceed) return
                      await signOutAll({ discardUnsynced: true })
                    }
                    navigate('/auth/sign-in')
                  }
                }}
              >
                {t('settings.signOutAll', 'Sign Out Everywhere')}
              </Button>

              <Button
                variant="danger"
                className="flex-1"
                isLoading={isDeleting}
                onClick={handleDeleteAccount}
              >
                {t('settings.deleteAccount', 'Delete Account')}
              </Button>
            </div>
          </Card>
        )}

        {/* ABOUT SECTION */}
        {activeTab === 'about' && (
          <Card className="p-5 sm:p-6 space-y-5">
            <div className="flex items-center gap-2 pb-3 border-b border-border/60">
              <Info size={17} className="text-primary" />
              <h2 className="text-sm sm:text-base font-bold text-text">{t('settings.about', 'About')}</h2>
            </div>

            <div className="flex flex-col items-center justify-center py-4 text-center space-y-2.5">
              <Logo size={44} className="rounded-xl" />
              <BrandName className="text-2xl text-text" />
              <p className="text-xs text-text-muted max-w-sm">
                Offline-first personal finance with Dexie.js local storage and Supabase cloud sync.
              </p>
              <Badge variant="neutral" size="sm" className="font-mono text-xs">
                Version 1.0.0
              </Badge>
            </div>

            <div className="p-4 rounded-lg bg-surface border border-border text-xs space-y-1">
              <p className="font-semibold text-text">Developer Information</p>
              <p className="text-text-muted">Mritunjay Pandey</p>
              <p className="text-text-muted">GitHub: @mritunjaylive</p>
              <p className="text-text-muted">Website: mritunjaylive.in</p>
              <p className="text-text-muted">Email: mritunjay@mritunjaylive.in</p>
            </div>
          </Card>
        )}
      </div>

      {/* Edit Profile Modal */}
      <EditProfileModal
        isOpen={isEditProfileOpen}
        onClose={() => setIsEditProfileOpen(false)}
      />

      {/* Base Currency Change Modal (Spec 8.6) */}
      <Modal
        isOpen={Boolean(pendingCurrency)}
        onClose={() => {
          if (!isConvertingCurrency) setPendingCurrency(null)
        }}
        title={`Change Base Currency to ${pendingCurrency}?`}
      >
        <div className="space-y-4">
          <div className="p-3 bg-warning/10 border border-warning/30 rounded-xl flex items-start gap-2.5 text-warning text-xs leading-relaxed">
            <AlertTriangle size={18} className="shrink-0 mt-0.5" />
            <div>
              <p className="font-bold">Important Information:</p>
              <p className="mt-1">
                Changing your base currency will recompute the base reporting amounts for all existing
                transactions using historical exchange rates. Reports and net worth charts will now display in{' '}
                <strong className="text-text">{pendingCurrency}</strong>.
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 p-3 bg-surface-elevated rounded-xl border border-border">
            <input
              type="checkbox"
              id="convertBudgetsCheckbox"
              checked={shouldConvertBudgets}
              disabled={isConvertingCurrency}
              onChange={(e) => setShouldConvertBudgets(e.target.checked)}
              className="w-4 h-4 rounded border-border text-primary focus:ring-primary"
            />
            <label htmlFor="convertBudgetsCheckbox" className="text-xs font-medium text-text select-none cursor-pointer">
              Convert existing budget amounts using current exchange rate
            </label>
          </div>

          {/* Progress bar during migration */}
          {isConvertingCurrency && conversionProgress && (
            <div className="space-y-1.5 pt-2">
              <div className="flex justify-between text-xs text-text-muted">
                <span>Updating transactions...</span>
                <span>
                  {conversionProgress.processed} / {conversionProgress.total}
                </span>
              </div>
              <div className="w-full h-2 bg-surface-overlay rounded-full overflow-hidden">
                <div
                  className="h-full bg-primary transition-all duration-150"
                  style={{
                    width: `${Math.round((conversionProgress.processed / Math.max(1, conversionProgress.total)) * 100)}%`,
                  }}
                />
              </div>
            </div>
          )}

          <div className="flex justify-end gap-3 pt-4 border-t border-border">
            <Button
              type="button"
              variant="outline"
              disabled={isConvertingCurrency}
              onClick={() => setPendingCurrency(null)}
            >
              {t('common.cancel', 'Cancel')}
            </Button>
            <Button
              type="button"
              variant="primary"
              isLoading={isConvertingCurrency}
              onClick={handleConfirmCurrencyChange}
            >
              Confirm Currency Change
            </Button>
          </div>
        </div>
      </Modal>

      {/* PIN Setup / Change Modal (Spec F-073) */}
      <Modal
        isOpen={isPinModalOpen}
        onClose={() => setIsPinModalOpen(false)}
        title={hasPin ? 'Change Application PIN' : 'Set Application PIN'}
      >
        <form onSubmit={handleSavePin} className="space-y-4">
          <p className="text-xs text-text-muted leading-relaxed">
            Choose a 4 to 6 digit security PIN. Your PIN is hashed with a cryptographic salt using the Web Crypto API
            and stored exclusively on this device.
          </p>

          {pinError && (
            <div className="p-3 bg-danger/10 border border-danger/20 rounded-xl text-xs text-danger font-medium">
              {pinError}
            </div>
          )}

          <Input
            type="password"
            label="Enter PIN (4-6 digits)"
            inputMode="numeric"
            pattern="[0-9]*"
            maxLength={6}
            value={newPin}
            onChange={(e) => setNewPin(e.target.value)}
            placeholder="••••"
            required
          />

          <Input
            type="password"
            label="Confirm PIN"
            inputMode="numeric"
            pattern="[0-9]*"
            maxLength={6}
            value={confirmPin}
            onChange={(e) => setConfirmPin(e.target.value)}
            placeholder="••••"
            required
          />

          <div className="flex justify-end gap-3 pt-3 border-t border-border">
            <Button
              type="button"
              variant="outline"
              onClick={() => setIsPinModalOpen(false)}
            >
              Cancel
            </Button>
            <Button type="submit" variant="primary">
              Save PIN
            </Button>
          </div>
        </form>
      </Modal>

      {/* Encrypted Backup Passphrase Modal */}
      <Modal
        isOpen={isEncModalOpen}
        onClose={() => setIsEncModalOpen(false)}
        title={t('settings.encryptedBackupTitle', 'Create Encrypted Backup')}
      >
        <form onSubmit={handleEncryptedExport} className="space-y-4">
          <p className="text-xs text-text-muted leading-relaxed">
            {t(
              'settings.encryptedBackupDesc',
              'Your backup is encrypted locally with AES-256-GCM using a key derived from your passphrase (PBKDF2 150,000 iterations). Do not lose this passphrase — it cannot be recovered.',
            )}
          </p>

          {encError && (
            <div className="p-3 bg-danger/10 border border-danger/20 rounded-xl text-xs text-danger font-medium">
              {encError}
            </div>
          )}

          <Input
            type="password"
            label={t('settings.backupPassphrase', 'Backup Passphrase (min 8 chars)')}
            value={encPassphrase}
            onChange={(e) => setEncPassphrase(e.target.value)}
            minLength={8}
            required
          />

          <Input
            type="password"
            label={t('settings.confirmPassphrase', 'Confirm Passphrase')}
            value={encConfirmPassphrase}
            onChange={(e) => setEncConfirmPassphrase(e.target.value)}
            minLength={8}
            required
          />

          <div className="flex justify-end gap-3 pt-3 border-t border-border">
            <Button type="button" variant="outline" onClick={() => setIsEncModalOpen(false)}>
              {t('common.cancel', 'Cancel')}
            </Button>
            <Button type="submit" variant="primary" isLoading={isEncExporting}>
              {t('settings.downloadEncrypted', 'Encrypt & Download')}
            </Button>
          </div>
        </form>
      </Modal>
    </Page>
  )
}
