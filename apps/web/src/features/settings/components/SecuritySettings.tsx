import React from 'react'
import { useTranslation } from 'react-i18next'
import { Eye, EyeOff, Fingerprint, KeyRound, Lock, LogOut, Shield } from 'lucide-react'
import { Button, Card, Select } from '../../../ui'
import { AUTO_LOCK_OPTIONS } from '../../auth/stores/appLockStore'

export interface SecuritySettingsProps {
  hideBalances: boolean
  setHideBalances: (hide: boolean) => void
  hasPin: boolean
  onOpenPinModal: () => void
  onRemovePin: () => void
  autoLockMinutes: number
  onAutoLockChange: (valueStr: string) => void
  isBiometricSupported: boolean
  hasBiometric: boolean
  biometricBusy: boolean
  onToggleBiometric: () => void
  isDeleting: boolean
  hasEmailPassword: boolean
  onOpenPasswordModal: () => void
  onSignOut: () => void
  onSignOutAll: () => void
  onDeleteAccount: () => void
  query?: string
}

function matchesQuery(q: string, keywords: string): boolean {
  if (!q) return true
  return keywords.toLowerCase().includes(q)
}

export function SecuritySettings({
  hideBalances,
  setHideBalances,
  hasPin,
  onOpenPinModal,
  onRemovePin,
  autoLockMinutes,
  onAutoLockChange,
  isBiometricSupported,
  hasBiometric,
  biometricBusy,
  onToggleBiometric,
  isDeleting,
  hasEmailPassword,
  onOpenPasswordModal,
  onSignOut,
  onSignOutAll,
  onDeleteAccount,
  query = '',
}: SecuritySettingsProps) {
  const { t } = useTranslation()
  const q = query.trim().toLowerCase()

  const showSecurityCard = matchesQuery(
    q,
    'security privacy hide balances pin lock auto lock timeout biometric fingerprint face password change reset',
  )
  const showAccountCard = matchesQuery(q, 'account session sign out everywhere delete account')

  if (!showSecurityCard && !showAccountCard) return null

  return (
    <div className="space-y-5">
      {showSecurityCard && (
        <Card className="p-4 sm:p-6 space-y-1 sm:space-y-4 rounded-2xl">
          <div className="flex items-center gap-2 pb-3 border-b border-border/60">
            <Shield size={17} className="text-primary" />
            <h2 className="text-sm sm:text-base font-bold text-text">
              {t('settings.privacy', 'Privacy & Security')}
            </h2>
          </div>

          <div className="flex items-center justify-between gap-3 py-3 border-b border-border/50 sm:border sm:border-border sm:p-3.5 sm:bg-surface sm:rounded-lg">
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

          <div className="flex items-center justify-between gap-3 py-3 border-b border-border/50 sm:border sm:border-border sm:p-3.5 sm:bg-surface sm:rounded-lg">
            <div>
              <span className="text-sm font-semibold text-text block">
                {t('settings.pinLock', 'PIN App Lock')}
              </span>
              <span className="text-xs text-text-muted block">
                {hasPin
                  ? t('settings.pinLockActive', 'PIN protection active • Locks when app is minimized or hidden.')
                  : t('settings.pinLockInactive', 'Require a 4 to 6-digit PIN to open the app.')}
              </span>
              <span className="text-xs text-text-subtle block mt-0.5">
                {t(
                  'settings.pinPrivacyScreenNote',
                  'Local record contents are encrypted with your vault passphrase; search and date indexes stay locally searchable.',
                )}
              </span>
            </div>
            <div className="flex items-center gap-2">
              {hasPin ? (
                <>
                  <Button variant="outline" size="sm" onClick={onOpenPinModal} className="h-8 text-xs">
                    {t('settings.changePin', 'Change')}
                  </Button>
                  <Button variant="danger" size="sm" onClick={onRemovePin} className="h-8 text-xs">
                    {t('settings.removePin', 'Remove')}
                  </Button>
                </>
              ) : (
                <Button
                  variant="outline"
                  size="sm"
                  leftIcon={<Lock size={14} />}
                  onClick={onOpenPinModal}
                  className="h-8 text-xs"
                >
                  {t('settings.setPin', 'Set PIN')}
                </Button>
              )}
            </div>
          </div>

          <div className="flex items-center justify-between gap-3 py-3 border-b border-border/50 sm:border sm:border-border sm:p-3.5 sm:bg-surface sm:rounded-lg">
            <div>
              <span className="text-sm font-semibold text-text block">
                {t('auth.password', 'Password')}
              </span>
              <span className="text-xs text-text-muted">
                {hasEmailPassword
                  ? t(
                      'settings.changePasswordDesc',
                      'Update the password used to sign in to your account.',
                    )
                  : t(
                      'settings.setPasswordDesc',
                      'Set an email password so you can also sign in without OAuth or Magic Link.',
                    )}
              </span>
            </div>
            <Button
              variant="outline"
              size="sm"
              leftIcon={<KeyRound size={14} />}
              onClick={onOpenPasswordModal}
              className="h-8 text-xs shrink-0"
            >
              {hasEmailPassword
                ? t('auth.changePassword', 'Change Password')
                : t('auth.setPassword', 'Set Password')}
            </Button>
          </div>

          {hasPin && (
            <div className="space-y-4 pt-3 sm:p-3.5 sm:bg-surface sm:rounded-lg sm:border sm:border-border">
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
                  onChange={(e) => onAutoLockChange(e.target.value)}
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
                    onClick={onToggleBiometric}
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

      {showAccountCard && (
        <Card className="p-5 sm:p-6 space-y-5 border-danger/30 rounded-2xl">
          <div className="flex items-center gap-2 pb-3 border-b border-border/60 text-danger">
            <LogOut size={17} />
            <h2 className="text-sm sm:text-base font-bold">
              {t('settings.accountSecurity', 'Account & Security')}
            </h2>
          </div>

          <p className="text-xs text-text-muted leading-relaxed">
            {t(
              'settings.accountSessionDesc',
              'Manage sessions and account termination. Sign out from this device or all active sessions.',
            )}
          </p>

          <div className="flex flex-col sm:flex-row gap-3">
            <Button variant="outline" className="flex-1" onClick={onSignOut}>
              {t('settings.signOut', 'Sign Out')}
            </Button>

            <Button variant="outline" className="flex-1" onClick={onSignOutAll}>
              {t('settings.signOutAll', 'Sign Out Everywhere')}
            </Button>

            <Button
              variant="danger"
              className="flex-1"
              isLoading={isDeleting}
              onClick={onDeleteAccount}
            >
              {t('settings.deleteAccount', 'Delete Account')}
            </Button>
          </div>
        </Card>
      )}
    </div>
  )
}
