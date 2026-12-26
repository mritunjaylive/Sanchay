import React, { useEffect, useState } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import type { EmailOtpType } from '@supabase/supabase-js'
import { AlertCircle, CheckCircle, Mail } from 'lucide-react'
import { Button, Logo } from '../../../ui'
import { LoadingSpinner } from '../../../ui/LoadingSpinner'
import { maybeSendWelcomeEmail } from '../lib/welcomeEmail'
import { useAuthStore, setSuppressAutoLogin } from '../stores/authStore'
import { confirmDialog } from '../../../ui/confirmStore'

const SESSION_POLL_MS = 6_000

export default function VerifyEmailScreen() {
  const { t } = useTranslation()
  const navigate = useNavigate()
  const location = useLocation()
  const resendConfirmation = useAuthStore((s) => s.resendConfirmation)

  const pendingEmail = (location.state as { email?: string } | null)?.email ?? ''

  const [status, setStatus] = useState<'verifying' | 'pending' | 'verified' | 'error'>(
    pendingEmail ? 'pending' : 'verifying',
  )
  const [errorMsg, setErrorMsg] = useState<string | null>(null)
  const [resendCooldown, setResendCooldown] = useState(0)
  const [resendMessage, setResendMessage] = useState<string | null>(null)

  useEffect(() => {
    let cancelled = false

    const urlParams = new URLSearchParams(window.location.search)
    const hashParams = new URLSearchParams(window.location.hash.replace(/^#/, ''))
    const urlError = urlParams.get('error_description') ?? hashParams.get('error_description')

    if (urlError) {
      setStatus('error')
      setErrorMsg(decodeURIComponent(urlError))
      return
    }

    const hasTokensInUrl =
      urlParams.has('code') ||
      urlParams.has('token_hash')

    if (pendingEmail && !hasTokensInUrl) {
      setStatus('pending')
      return
    }

    if (!hasTokensInUrl) {
      setStatus('verified')
      return
    }

    const confirmAndRedirectToSignIn = async () => {
      setSuppressAutoLogin(true)
      try {
        const { supabase } = await import('../../../lib/supabase')
        const code = urlParams.get('code')
        const tokenHash = urlParams.get('token_hash')
        const flowType = (urlParams.get('type') ?? 'signup') as EmailOtpType
        const isTokenHashLink = Boolean(tokenHash)

        let session = null
        if (code && typeof supabase.auth.exchangeCodeForSession === 'function') {
          const { data } = await supabase.auth.exchangeCodeForSession(code)
          session = data?.session ?? null
        } else if (tokenHash && typeof supabase.auth.verifyOtp === 'function') {
          const { data } = await supabase.auth.verifyOtp({ token_hash: tokenHash, type: flowType })
          session = data?.session ?? null
        }

        if (!session) {
          const deadline = Date.now() + SESSION_POLL_MS
          while (Date.now() < deadline) {
            if (cancelled) return
            const { data } = await supabase.auth.getSession()
            if (data.session) {
              session = data.session
              break
            }
            await new Promise((r) => setTimeout(r, 250))
          }
        }

        if (cancelled) return
        history.replaceState(null, '', window.location.pathname)

        if (isTokenHashLink && session?.user) {
          const targetEmail = session.user.email || 'this account'
          const confirmed = await confirmDialog({
            title: t('auth.confirmTokenSignInTitle', 'Confirm account'),
            message: t('auth.confirmTokenSignInMessage', {
              email: targetEmail,
              defaultValue: `Sign in as ${targetEmail}?`,
            }),
            confirmLabel: t('auth.confirmTokenSignInAction', 'Continue'),
            cancelLabel: t('common.cancel', 'Cancel'),
          })
          if (!confirmed) {
            await supabase.auth.signOut({ scope: 'local' }).catch(() => {})
            useAuthStore.setState({ session: null, profile: null })
            navigate('/auth/sign-in', { replace: true })
            return
          }
        }

        const verifiedEmail = session?.user?.email ?? ''
        if (session?.user) {
          await maybeSendWelcomeEmail(supabase, session, { fromVerificationCallback: true })
          await supabase.auth.signOut({ scope: 'local' }).catch(() => {})
          useAuthStore.setState({ session: null, profile: null })
        }

        if (cancelled) return
        navigate('/auth/sign-in', {
          replace: true,
          state: { verifiedMessage: true, ...(verifiedEmail ? { email: verifiedEmail } : {}) },
        })
      } catch (e: unknown) {
        if (!cancelled) {
          setStatus('error')
          setErrorMsg(
            e instanceof Error
              ? e.message
              : t('auth.errors.unknown', 'Something went wrong.'),
          )
        }
      } finally {
        setSuppressAutoLogin(false)
      }
    }

    void confirmAndRedirectToSignIn()
    return () => {
      cancelled = true
    }
  }, [navigate, pendingEmail, t])

  const handleResend = async () => {
    if (!pendingEmail || resendCooldown > 0) return
    setResendMessage(null)
    const { error } = await resendConfirmation(pendingEmail)
    if (!error) {
      setResendMessage(
        t('auth.verificationEmailResent', 'Verification email resent. Please check your inbox.'),
      )
      setResendCooldown(30)
      const interval = window.setInterval(() => {
        setResendCooldown((prev) => {
          if (prev <= 1) {
            window.clearInterval(interval)
            return 0
          }
          return prev - 1
        })
      }, 1000)
    } else {
      setErrorMsg(error)
    }
  }

  if (status === 'verifying') {
    return (
      <div className="w-full max-w-md mx-auto p-6 bg-surface-elevated border border-border rounded-2xl shadow-xl text-center">
        <Logo size={48} className="shadow-md rounded-2xl mx-auto mb-4" />
        <div className="flex justify-center mb-3">
          <LoadingSpinner size="lg" />
        </div>
        <p className="text-sm text-text-muted">
          {t('auth.verifyingEmail', 'Verifying your email address…')}
        </p>
      </div>
    )
  }

  if (status === 'error') {
    return (
      <div className="w-full max-w-md mx-auto p-6 bg-surface-elevated border border-border rounded-2xl shadow-xl text-center">
        <Logo size={48} className="shadow-md rounded-2xl mx-auto mb-4" />
        <div className="w-12 h-12 bg-danger/10 text-danger rounded-full flex items-center justify-center mx-auto mb-4">
          <AlertCircle size={28} />
        </div>
        <h1 className="text-xl font-bold text-text">
          {t('auth.verificationFailedTitle', 'Verification Failed')}
        </h1>
        {errorMsg && <p className="text-sm text-text-muted mt-2">{errorMsg}</p>}
        <Button
          variant="primary"
          className="w-full mt-6"
          onClick={() => navigate('/auth/sign-in', { replace: true })}
        >
          {t('auth.backToSignIn', 'Back to Sign In')}
        </Button>
      </div>
    )
  }

  if (status === 'pending') {
    return (
      <div className="w-full max-w-md mx-auto p-6 bg-surface-elevated border border-border rounded-2xl shadow-xl text-center">
        <Logo size={48} className="shadow-md rounded-2xl mx-auto mb-4" />
        <div className="w-12 h-12 bg-primary/10 text-primary rounded-full flex items-center justify-center mx-auto mb-4">
          <Mail size={26} />
        </div>
        <h1 className="text-xl font-bold text-text">
          {t('auth.checkEmail', 'Check your email')}
        </h1>
        <p className="text-sm text-text-muted mt-2">
          {t('auth.verificationLinkSent', 'We have sent a verification link to')}{' '}
          <span className="font-semibold text-text">{pendingEmail}</span>.{' '}
          {t(
            'auth.verifyInstructions',
            'Click the link in your inbox to activate your account, then sign in with your password.',
          )}
        </p>
        {resendMessage && (
          <p className="text-xs text-success font-medium mt-3">{resendMessage}</p>
        )}
        <div className="mt-6 space-y-2.5">
          <Button
            variant="primary"
            className="w-full"
            onClick={() =>
              navigate('/auth/sign-in', { replace: true, state: { email: pendingEmail } })
            }
          >
            {t('auth.continueToSignIn', 'Continue to Sign In')}
          </Button>
          <Button
            variant="outline"
            className="w-full"
            disabled={resendCooldown > 0}
            onClick={() => void handleResend()}
          >
            {resendCooldown > 0
              ? t('auth.resendCooldown', 'Resend in {{seconds}}s', { seconds: resendCooldown })
              : t('auth.resendVerificationEmail', 'Resend verification email')}
          </Button>
        </div>
      </div>
    )
  }

  return (
    <div className="w-full max-w-md mx-auto p-6 bg-surface-elevated border border-border rounded-2xl shadow-xl text-center">
      <Logo size={48} className="shadow-md rounded-2xl mx-auto mb-4" />
      <div className="w-12 h-12 bg-success/10 text-success rounded-full flex items-center justify-center mx-auto mb-4">
        <CheckCircle size={28} />
      </div>
      <h1 className="text-xl font-bold text-text">
        {t('auth.emailVerifiedTitle', 'Email Verified!')}
      </h1>
      <p className="text-sm text-text-muted mt-2">
        {t(
          'auth.emailVerifiedSignInPrompt',
          'Email verified! Please sign in with your password.',
        )}
      </p>
      <Button
        variant="primary"
        className="w-full mt-6"
        onClick={() => navigate('/auth/sign-in', { replace: true })}
      >
        {t('auth.continueToSignIn', 'Continue to Sign In')}
      </Button>
    </div>
  )
}
