import React, { useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { useAuthStore } from '../stores/authStore'
import { Button, Input, LanguageSwitcher, Logo } from '../../../ui'
import { Mail, Lock, User, AlertCircle } from 'lucide-react'
import { PASSWORD_MIN_LENGTH, validatePassword } from '../lib/passwordPolicy'

export default function SignUpScreen() {
  const { t } = useTranslation()
  const navigate = useNavigate()
  const { signUpWithEmail, isLoading, error, clearError } = useAuthStore()

  const [displayName, setDisplayName] = useState('')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [confirmPassword, setConfirmPassword] = useState('')
  const [formError, setFormError] = useState<string | null>(null)

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    clearError()
    setFormError(null)

    const trimmedName = displayName.trim()
    const trimmedEmail = email.trim()

    if (!trimmedName) {
      setFormError(t('auth.nameRequired', 'Please enter your full name'))
      return
    }

    if (!validatePassword(password).isValid) {
      setFormError(
        t('auth.passwordLength', {
          min: PASSWORD_MIN_LENGTH,
          defaultValue: `Password must be at least ${PASSWORD_MIN_LENGTH} characters`,
        }),
      )
      return
    }

    if (password !== confirmPassword) {
      setFormError(t('auth.passwordMismatch', 'Passwords do not match'))
      return
    }

    const res = await signUpWithEmail(trimmedEmail, password, trimmedName)
    if (!res.error) {
      navigate('/auth/verify-email', {
        replace: true,
        state: { email: trimmedEmail },
      })
    }
  }

  return (
    <div className="w-full max-w-md mx-auto p-2 sm:p-6 lg:p-0 space-y-6">
      <div className="text-center lg:text-left mb-6">
        <div className="flex justify-center lg:justify-start mb-3 lg:hidden">
          <Logo size={48} className="shadow-md rounded-2xl" />
        </div>
        <h1 className="text-2xl sm:text-3xl font-extrabold text-text">
          {t('auth.createAccount', 'Create your account')}
        </h1>
        <p className="text-sm text-text-muted mt-1">{t('auth.signUpSubtitle', 'Start managing your finances with 100% privacy and speed')}</p>
        <div className="flex justify-center lg:justify-start mt-3">
          <LanguageSwitcher variant="buttons" />
        </div>
      </div>

      {(error || formError) && (
        <div className="mb-4 p-3 bg-danger/10 border border-danger/20 rounded-xl flex items-center gap-2.5 text-danger text-sm">
          <AlertCircle size={18} className="shrink-0" />
          <span>
            {formError ||
              (error === 'email_already_registered'
                ? t(
                    'auth.errors.emailAlreadyRegistered',
                    'An account with this email already exists or cannot be registered. Try signing in instead.',
                  )
                : error)}
          </span>
        </div>
      )}

      <form onSubmit={handleSubmit} className="space-y-4">
        <Input
          type="text"
          label={t('auth.name', 'Full Name')}
          placeholder="e.g. Rahul Sharma"
          value={displayName}
          onChange={(e) => setDisplayName(e.target.value)}
          leftIcon={<User size={18} />}
          required
        />

        <Input
          type="email"
          label={t('auth.email', 'Email Address')}
          placeholder="name@example.com"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          leftIcon={<Mail size={18} />}
          required
          autoComplete="email"
        />

        <Input
          type="password"
          label={t('auth.password', 'Password')}
          placeholder={t('auth.passwordHint', 'Minimum 10 characters')}
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          leftIcon={<Lock size={18} />}
          helperText={
            password.length === 0
              ? t('auth.passwordHint', 'Minimum 10 characters')
              : validatePassword(password).isValid
                ? t(`auth.strength.${validatePassword(password).strength}`, {
                    defaultValue: `Strength: ${validatePassword(password).strength}`,
                  })
                : t('auth.passwordCharsRemaining', {
                    count: PASSWORD_MIN_LENGTH - password.length,
                    defaultValue: `${PASSWORD_MIN_LENGTH - password.length} more character(s) needed`,
                  })
          }
          error={
            password.length > 0 && !validatePassword(password).isValid
              ? t('auth.passwordLength', {
                  min: PASSWORD_MIN_LENGTH,
                  defaultValue: `Password must be at least ${PASSWORD_MIN_LENGTH} characters`,
                })
              : undefined
          }
          minLength={PASSWORD_MIN_LENGTH}
          required
          autoComplete="new-password"
        />

        <Input
          type="password"
          label={t('auth.confirmPassword', 'Confirm Password')}
          placeholder={t('auth.reenterPassword', 'Re-enter password')}
          value={confirmPassword}
          onChange={(e) => setConfirmPassword(e.target.value)}
          leftIcon={<Lock size={18} />}
          error={
            confirmPassword.length > 0 && confirmPassword !== password
              ? t('auth.passwordMismatch', 'Passwords do not match')
              : undefined
          }
          required
          autoComplete="new-password"
        />

        <Button type="submit" variant="primary" className="w-full mt-2" isLoading={isLoading}>
          {t('auth.createAccount', 'Create Account')}
        </Button>
      </form>

      <p className="mt-6 text-center text-sm text-text-muted">
        {t('auth.alreadyHaveAccount', 'Already have an account?')}{' '}
        <Link to="/auth/sign-in" className="text-primary hover:underline font-semibold">
          {t('auth.signIn', 'Sign In')}
        </Link>
      </p>
    </div>
  )
}
