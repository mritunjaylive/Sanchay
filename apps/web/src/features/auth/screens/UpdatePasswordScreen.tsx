import React, { useEffect, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { AlertCircle, ArrowLeft, Eye, EyeOff, Lock } from 'lucide-react'
import { useAuthStore } from '../stores/authStore'
import { Button, Input, LanguageSwitcher, Logo, toast } from '../../../ui'
import { PASSWORD_MIN_LENGTH, validatePassword } from '../lib/passwordPolicy'

export default function UpdatePasswordScreen() {
  const { t } = useTranslation()
  const navigate = useNavigate()
  const { session, isLoading, error, updatePassword, clearError } = useAuthStore()

  const [newPassword, setNewPassword] = useState('')
  const [confirmPassword, setConfirmPassword] = useState('')
  const [showNewPassword, setShowNewPassword] = useState(false)
  const [showConfirmPassword, setShowConfirmPassword] = useState(false)
  const [formError, setFormError] = useState<string | null>(null)
  const [isOnline, setIsOnline] = useState(() =>
    typeof navigator !== 'undefined' ? navigator.onLine : true,
  )

  useEffect(() => {
    const handleOnline = () => setIsOnline(true)
    const handleOffline = () => setIsOnline(false)
    window.addEventListener('online', handleOnline)
    window.addEventListener('offline', handleOffline)
    return () => {
      window.removeEventListener('online', handleOnline)
      window.removeEventListener('offline', handleOffline)
    }
  }, [])

  const isOffline = !isOnline || (typeof navigator !== 'undefined' && !navigator.onLine)

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    clearError()
    setFormError(null)

    if (typeof navigator !== 'undefined' && !navigator.onLine) {
      setFormError(
        t('auth.offlinePasswordNotice', 'You need an internet connection to update your password.'),
      )
      return
    }

    if (!validatePassword(newPassword).isValid) {
      setFormError(
        t('auth.passwordLength', {
          min: PASSWORD_MIN_LENGTH,
          defaultValue: `Password must be at least ${PASSWORD_MIN_LENGTH} characters`,
        }),
      )
      return
    }

    if (newPassword !== confirmPassword) {
      setFormError(t('auth.passwordMismatch', 'Passwords do not match'))
      return
    }

    const { error: updateErr } = await updatePassword(newPassword)
    if (updateErr) {
      setFormError(updateErr)
      return
    }

    toast.success(t('auth.passwordUpdated', 'Password updated successfully'))
    navigate('/', { replace: true })
  }

  const displayedError = formError ?? error

  return (
    <div className="w-full max-w-md mx-auto p-6 bg-surface-elevated border border-border rounded-2xl shadow-xl">
      <Link
        to="/auth/sign-in"
        className="inline-flex items-center gap-1.5 text-xs text-text-muted hover:text-text mb-4"
      >
        <ArrowLeft size={16} />
        <span>{t('auth.backToSignIn', 'Back to sign in')}</span>
      </Link>

      <div className="text-center mb-6">
        <div className="flex justify-center mb-3">
          <Logo size={48} className="shadow-md rounded-2xl" />
        </div>
        <h1 className="text-2xl font-bold text-text">
          {t('auth.updatePasswordTitle', 'Set New Password')}
        </h1>
        <p className="text-sm text-text-muted mt-1">
          {t(
            'auth.updatePasswordSubtitle',
            'Choose a strong new password (at least 10 characters) for your account.',
          )}
        </p>
        <div className="flex justify-center mt-3">
          <LanguageSwitcher variant="buttons" />
        </div>
      </div>

      {!session && !isLoading ? (
        <div
          role="alert"
          className="p-4 bg-danger/10 border border-danger/20 rounded-xl space-y-3 text-sm"
        >
          <div className="flex items-start gap-2.5 text-danger">
            <AlertCircle size={18} className="shrink-0 mt-0.5" />
            <span>
              {t(
                'auth.recoverySessionMissing',
                'Your password reset link is invalid or has expired. Please request a new reset link.',
              )}
            </span>
          </div>
          <Link
            to="/auth/reset-password"
            className="inline-flex items-center justify-center w-full h-10 px-4 rounded-xl bg-primary text-primary-foreground text-sm font-semibold hover:opacity-95 transition-opacity"
          >
            {t('auth.requestNewResetLink', 'Request a New Reset Link')}
          </Link>
        </div>
      ) : (
        <form onSubmit={handleSubmit} className="space-y-4" noValidate>
          {isOffline && (
            <div
              role="status"
              className="p-3 bg-warning/10 border border-warning/30 rounded-xl flex items-center gap-2.5 text-warning text-xs font-medium"
            >
              <AlertCircle size={16} className="shrink-0" />
              <span>
                {t(
                  'auth.offlinePasswordNotice',
                  'You need an internet connection to update your password.',
                )}
              </span>
            </div>
          )}

          {displayedError && (
            <div
              role="alert"
              className="p-3 bg-danger/10 border border-danger/20 rounded-xl flex items-center gap-2.5 text-danger text-sm"
            >
              <AlertCircle size={18} className="shrink-0" />
              <span>{displayedError}</span>
            </div>
          )}

          <Input
            type={showNewPassword ? 'text' : 'password'}
            label={t('auth.newPassword', 'New Password')}
            placeholder="••••••••"
            value={newPassword}
            onChange={(e) => setNewPassword(e.target.value)}
            leftIcon={<Lock size={18} />}
            helperText={
              newPassword.length > 0 && validatePassword(newPassword).isValid
                ? t(`auth.strength.${validatePassword(newPassword).strength}`, {
                    defaultValue: `Strength: ${validatePassword(newPassword).strength}`,
                  })
                : t('auth.passwordHint', 'Minimum 10 characters')
            }
            error={
              newPassword.length > 0 && !validatePassword(newPassword).isValid
                ? t('auth.passwordLength', {
                    min: PASSWORD_MIN_LENGTH,
                    defaultValue: `Password must be at least ${PASSWORD_MIN_LENGTH} characters`,
                  })
                : undefined
            }
            rightIcon={
              <button
                type="button"
                onClick={() => setShowNewPassword((v) => !v)}
                className="text-text-muted hover:text-text focus:outline-none"
                aria-label={
                  showNewPassword
                    ? t('auth.hidePassword', 'Hide password')
                    : t('auth.showPassword', 'Show password')
                }
              >
                {showNewPassword ? <EyeOff size={16} /> : <Eye size={16} />}
              </button>
            }
            minLength={PASSWORD_MIN_LENGTH}
            required
            autoComplete="new-password"
          />

          <Input
            type={showConfirmPassword ? 'text' : 'password'}
            label={t('auth.confirmNewPassword', 'Confirm New Password')}
            placeholder="••••••••"
            value={confirmPassword}
            onChange={(e) => setConfirmPassword(e.target.value)}
            leftIcon={<Lock size={18} />}
            error={
              confirmPassword.length > 0 && confirmPassword !== newPassword
                ? t('auth.passwordMismatch', 'Passwords do not match')
                : undefined
            }
            rightIcon={
              <button
                type="button"
                onClick={() => setShowConfirmPassword((v) => !v)}
                className="text-text-muted hover:text-text focus:outline-none"
                aria-label={
                  showConfirmPassword
                    ? t('auth.hidePassword', 'Hide password')
                    : t('auth.showPassword', 'Show password')
                }
              >
                {showConfirmPassword ? <EyeOff size={16} /> : <Eye size={16} />}
              </button>
            }
            minLength={PASSWORD_MIN_LENGTH}
            required
            autoComplete="new-password"
          />

          <Button
            type="submit"
            variant="primary"
            className="w-full"
            isLoading={isLoading}
            disabled={isOffline || isLoading}
          >
            {t('auth.updatePasswordAction', 'Update Password')}
          </Button>
        </form>
      )}
    </div>
  )
}
