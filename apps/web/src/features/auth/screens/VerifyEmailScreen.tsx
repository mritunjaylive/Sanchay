import React, { useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { AlertCircle, CheckCircle } from 'lucide-react'
import { Button, Logo } from '../../../ui'
import { LoadingSpinner } from '../../../ui/LoadingSpinner'
import { maybeSendWelcomeEmail } from '../lib/welcomeEmail'

const SESSION_POLL_MS = 6_000

export default function VerifyEmailScreen() {
  const { t } = useTranslation()
  const navigate = useNavigate()
  const [status, setStatus] = useState<'verifying' | 'verified' | 'error'>('verifying')
  const [hasSession, setHasSession] = useState(false)
  const [errorMsg, setErrorMsg] = useState<string | null>(null)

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
      urlParams.has('token_hash') ||
      hashParams.has('access_token') ||
      hashParams.has('refresh_token')

    const confirmAndWelcome = async () => {
      try {
        const { supabase } = await import('../../../lib/supabase')
        const deadline = Date.now() + (hasTokensInUrl ? SESSION_POLL_MS : 1_000)
        let session = null

        while (Date.now() < deadline) {
          if (cancelled) return
          const { data } = await supabase.auth.getSession()
          if (data.session) {
            session = data.session
            break
          }
          await new Promise((r) => setTimeout(r, 250))
        }

        if (cancelled) return

        if (hasTokensInUrl) {
          history.replaceState(null, '', window.location.pathname)
        }

        if (session?.user) {
          setHasSession(true)
          void maybeSendWelcomeEmail(supabase, session, { fromVerificationCallback: true })
        }

        setStatus('verified')
      } catch (e: unknown) {
        if (!cancelled) {
          setStatus('error')
          setErrorMsg(
            e instanceof Error
              ? e.message
              : t('auth.errors.unknown', 'Something went wrong.'),
          )
        }
      }
    }

    void confirmAndWelcome()
    return () => {
      cancelled = true
    }
  }, [t])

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
          'auth.emailVerifiedBody',
          'Your email address has been verified successfully. You can now sign in to your account.',
        )}
      </p>
      <Button
        variant="primary"
        className="w-full mt-6"
        onClick={() => navigate(hasSession ? '/' : '/auth/sign-in', { replace: true })}
      >
        {hasSession
          ? t('auth.continueToApp', 'Continue to Sanchay')
          : t('auth.continueToSignIn', 'Continue to Sign In')}
      </Button>
    </div>
  )
}
