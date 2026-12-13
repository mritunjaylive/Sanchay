import React, { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { useAuthStore } from '../../auth/stores/authStore'
import { extractUserFullName } from '../../auth/lib/userDisplayName'
import { useSettingsStore } from '../../settings/stores/settingsStore'
import { Button, Select, Card, Logo, BrandName } from '../../../ui'
import { accountRepo } from '../../../db/repositories/accountRepo'
import { categoryRepo } from '../../../db/repositories/categoryRepo'
import { profileRepo } from '../../../db/repositories/profileRepo'
import { db } from '../../../db/db'
import { requestPersistentStorage } from '../../../lib/storage'
import { todayLocal } from '../../../domain/dates'
import { Landmark, Banknote, Check, ArrowRight } from 'lucide-react'

export default function OnboardingScreen() {
  const { t, i18n } = useTranslation()
  const navigate = useNavigate()
  const user = useAuthStore((s) => s.session?.user)
  const setProfile = useAuthStore((s) => s.setProfile)
  const { setBaseCurrency: setSettingsCurrency, setLocale: setSettingsLocale } = useSettingsStore()

  const [language, setLanguage] = useState<'en' | 'hi'>(() =>
    i18n.language?.startsWith('hi') ? 'hi' : 'en',
  )
  const [baseCurrency, setBaseCurrency] = useState('INR')
  const [isLoading, setIsLoading] = useState(false)

  const handleLanguageChange = (lang: 'en' | 'hi') => {
    setLanguage(lang)
    void i18n.changeLanguage(lang)
    document.documentElement.lang = lang
    localStorage.setItem('i18nextLng', lang)
  }

  const handleGetStarted = async () => {
    if (!user) return
    setIsLoading(true)

    try {
      void requestPersistentStorage()

      const existingCategories = await db.categories
        .filter((c) => !c.deletedAt && c.userId === user.id)
        .count()
      if (existingCategories === 0) {
        await categoryRepo.seedDefaultCategories(user.id)
      }

      // Seed two zero-balance starter accounts (Cash & Bank) if none exist yet
      const existingAccounts = await db.accounts
        .filter((a) => !a.deletedAt && a.userId === user.id)
        .count()
      if (existingAccounts === 0) {
        const openedOn = todayLocal()
        await accountRepo.create({
          userId: user.id,
          name: t('onboarding.cashAccountName', 'Cash'),
          kind: 'cash',
          currency: baseCurrency,
          openingBalanceMinor: 0,
          openingDate: openedOn,
          creditLimitMinor: null,
          statementDay: null,
          dueDay: null,
          note: null,
          excludeFromNetWorth: false,
          icon: 'Banknote',
          color: '#0F766E',
          sortOrder: 0,
          archivedAt: null,
        })
        await accountRepo.create({
          userId: user.id,
          name: t('onboarding.bankAccountName', 'Bank'),
          kind: 'bank',
          currency: baseCurrency,
          openingBalanceMinor: 0,
          openingDate: openedOn,
          creditLimitMinor: null,
          statementDay: null,
          dueDay: null,
          note: null,
          excludeFromNetWorth: false,
          icon: 'Landmark',
          color: '#2563EB',
          sortOrder: 1,
          archivedAt: null,
        })
      }

      const nextLocale = language === 'hi' ? 'hi-IN' : 'en-IN'
      setSettingsCurrency(baseCurrency)
      setSettingsLocale(nextLocale)

      const fallbackName = extractUserFullName(user)
      const updatedProfile = await profileRepo.update(user.id, {
        ...(fallbackName ? { displayName: fallbackName } : {}),
        baseCurrency,
        locale: nextLocale,
        onboardedAt: new Date().toISOString(),
      })

      localStorage.setItem(`sanchay_onboarded_${user.id}`, '1')
      setProfile(updatedProfile)

      import('../../sync/services/syncEngine')
        .then(({ syncEngine }) => syncEngine.triggerSync(true))
        .catch(() => {})

      navigate('/', { replace: true })
    } catch (err) {
      console.error('Failed to complete onboarding:', err)
    } finally {
      setIsLoading(false)
    }
  }

  return (
    <div className="min-h-dvh bg-surface flex flex-col justify-between items-center p-4 sm:p-6 transition-colors">
      {/* Top Bar: Brand & Compact Language Toggle */}
      <header className="w-full max-w-md flex items-center justify-between py-2">
        <div className="flex items-center gap-2">
          <Logo size={32} className="shadow-xs rounded-xl" />
          <BrandName className="text-lg text-text" />
        </div>

        <div className="inline-flex rounded-lg border border-border bg-surface-elevated p-0.5 text-xs">
          <button
            type="button"
            onClick={() => handleLanguageChange('en')}
            className={`px-2.5 py-1 rounded-md font-semibold transition-colors ${
              language === 'en' ? 'bg-primary text-primary-foreground' : 'text-text-muted hover:text-text'
            }`}
          >
            EN
          </button>
          <button
            type="button"
            onClick={() => handleLanguageChange('hi')}
            className={`px-2.5 py-1 rounded-md font-semibold transition-colors ${
              language === 'hi' ? 'bg-primary text-primary-foreground' : 'text-text-muted hover:text-text'
            }`}
          >
            हिन्दी
          </button>
        </div>
      </header>

      {/* Single-Screen Quick Setup Card */}
      <div className="w-full max-w-md my-auto py-6">
        <Card className="p-6 sm:p-8 rounded-3xl space-y-6 shadow-lg border-border/60">
          <div className="text-center space-y-2">
            <h1 className="text-2xl font-black text-text">
              {t('onboarding.welcome', 'Welcome to')} <BrandName />
            </h1>
            <p className="text-xs sm:text-sm text-text-muted">
              {t(
                'onboarding.singleScreenDesc',
                'Pick your base currency and start recording expenses immediately.',
              )}
            </p>
          </div>

          <div className="space-y-2">
            <label
              htmlFor="onboarding-currency"
              className="text-xs font-bold uppercase tracking-wider text-text-muted block"
            >
              {t('settings.baseCurrency', 'Base Currency')}
            </label>
            <Select
              id="onboarding-currency"
              value={baseCurrency}
              onChange={(e) => setBaseCurrency(e.target.value)}
              options={[
                { value: 'INR', label: 'INR (₹) - Indian Rupee' },
                { value: 'USD', label: 'USD ($) - US Dollar' },
                { value: 'EUR', label: 'EUR (€) - Euro' },
                { value: 'GBP', label: 'GBP (£) - British Pound' },
                { value: 'AED', label: 'AED (د.إ) - UAE Dirham' },
                { value: 'SGD', label: 'SGD (S$) - Singapore Dollar' },
                { value: 'JPY', label: 'JPY (¥) - Japanese Yen' },
              ]}
            />
          </div>

          {/* Starter Accounts Preview */}
          <div className="rounded-2xl bg-surface-overlay/60 border border-border/60 p-3.5 space-y-2.5">
            <p className="text-[11px] font-semibold text-text-muted">
              {t('onboarding.starterAccountsTitle', 'Ready out of the box (customize anytime):')}
            </p>
            <div className="grid grid-cols-2 gap-2 text-xs">
              <div className="flex items-center gap-2 rounded-xl bg-surface-elevated border border-border/60 px-3 py-2 text-text">
                <Banknote size={15} className="text-primary shrink-0" />
                <span className="font-semibold truncate">{t('onboarding.cashAccountName', 'Cash')}</span>
              </div>
              <div className="flex items-center gap-2 rounded-xl bg-surface-elevated border border-border/60 px-3 py-2 text-text">
                <Landmark size={15} className="text-primary shrink-0" />
                <span className="font-semibold truncate">{t('onboarding.bankAccountName', 'Bank')}</span>
              </div>
            </div>
            <div className="flex items-center gap-2 text-[11px] text-text-muted">
              <Check size={13} className="text-success shrink-0" />
              <span>{t('onboarding.categoriesConfigured', 'Standard categories seeded automatically')}</span>
            </div>
          </div>

          <Button
            variant="primary"
            size="lg"
            className="w-full"
            onClick={() => void handleGetStarted()}
            isLoading={isLoading}
            rightIcon={<ArrowRight size={18} />}
          >
            {t('onboarding.getStarted', 'Get Started')}
          </Button>
        </Card>
      </div>

      <footer className="w-full max-w-md py-2 text-center text-xs text-text-muted">
        <span>
          © {new Date().getFullYear()} <BrandName className="text-xs font-semibold" />
        </span>
      </footer>
    </div>
  )
}
