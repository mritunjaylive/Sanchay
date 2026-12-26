/**
 * features/auth/screens/AuthCallbackScreen.tsx
 *
 * P0-A: Handles OAuth/magic-link/email-confirm/password-reset redirects.
 * Supabase's detectSessionInUrl processes the code/tokens in the URL.
 * We simply wait for getSession() to confirm, then navigate to the app.
 */

import React, { useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { LoadingSpinner } from '../../../ui/LoadingSpinner'
import { Button } from '../../../ui'
import { AlertCircle } from 'lucide-react'
import { maybeSendWelcomeEmail } from '../lib/welcomeEmail'
import { useAuthStore, setSuppressAutoLogin } from '../stores/authStore'

const TIMEOUT_MS = 10_000

export default function AuthCallbackScreen() {
  const { t } = useTranslation()
  const navigate = useNavigate()
  const [status, setStatus] = useState<'loading' | 'error'>('loading')
  const [errorMsg, setErrorMsg] = useState<string | null>(null)

  useEffect(() => {
    let cancelled = false

    const urlParams = new URLSearchParams(window.location.search)
    const hashParams = new URLSearchParams(window.location.hash.replace(/^#/, ''))

    // Check for rejected implicit hash tokens first
    if (hashParams.has('access_token') || hashParams.has('refresh_token')) {
      history.replaceState(null, '', window.location.pathname)
      setStatus('error')
      setErrorMsg(
        t(
          'auth.errors.unsupportedLinkFormat',
          'This sign-in link format is no longer supported. Please request a new link.',
        ),
      )
      return
    }

    // Check for error in URL first
    const urlError = urlParams.get('error_description') ?? hashParams.get('error_description')
    if (urlError) {
      setStatus('error')
      setErrorMsg(decodeURIComponent(urlError))
      return
    }

    // Import the supabase client — this triggers detectSessionInUrl processing
    const doCallback = async () => {
      const prevSession = useAuthStore.getState().session
      setSuppressAutoLogin(true)
      try {
        const { supabase } = await import('../../../lib/supabase')

        // Poll for session (detectSessionInUrl runs asynchronously)
        const deadline = Date.now() + TIMEOUT_MS
        let session = null

        while (Date.now() < deadline) {
          if (cancelled) return
          const { data } = await supabase.auth.getSession()
          if (data.session) {
            session = data.session
            break
          }
          await new Promise((r) => setTimeout(r, 300))
        }

        if (cancelled) return

        if (!session) {
          setStatus('error')
          setErrorMsg(t('auth.errors.callbackTimeout', 'Sign-in timed out. Please try again.'))
          return
        }

        const type = urlParams.get('type') ?? hashParams.get('type')

        // Clean up the URL and redirect
        history.replaceState(null, '', window.location.pathname)
        if (type === 'signup') {
          const verifiedEmail = session.user?.email ?? ''
          await maybeSendWelcomeEmail(supabase, session, {
            fromVerificationCallback: true,
          })
          await supabase.auth.signOut({ scope: 'local' }).catch(() => {})
          useAuthStore.setState({ session: null, profile: null })
          navigate('/auth/sign-in', {
            replace: true,
            state: {
              verifiedMessage: true,
              ...(verifiedEmail ? { email: verifiedEmail } : {}),
            },
          })
          return
        }

        if (session.user?.id) {
          const switchResult = await useAuthStore
            .getState()
            .ensureLocalUser(session.user.id, { promptBeforeSwitch: true })
          if (switchResult === 'blocked_unsynced' || switchResult === 'cancelled') {
            if (prevSession?.access_token && prevSession?.refresh_token) {
              await supabase.auth
                .setSession({
                  access_token: prevSession.access_token,
                  refresh_token: prevSession.refresh_token,
                })
                .catch(() => {})
            } else {
              await supabase.auth.signOut({ scope: 'local' }).catch(() => {})
            }
            if (!cancelled) {
              setStatus('error')
              setErrorMsg(
                switchResult === 'blocked_unsynced'
                  ? t(
                      'auth.errors.unsyncedAccountSwitch',
                      'Cannot switch accounts while you have unsynced local changes. Please sync first.',
                    )
                  : t('auth.errors.switchCancelled', 'Account switch cancelled.'),
              )
            }
            return
          }
        }

        if (type === 'recovery') {
          useAuthStore.setState({ session })
          navigate('/auth/update-password', { replace: true })
        } else {
          useAuthStore.setState({ session })
          void maybeSendWelcomeEmail(supabase, session)
          navigate('/', { replace: true })
        }
      } catch (e: unknown) {
        if (!cancelled) {
          setStatus('error')
          setErrorMsg(e instanceof Error ? e.message : t('auth.errors.unknown', 'Something went wrong.'))
        }
      } finally {
        setSuppressAutoLogin(false)
      }
    }

    void doCallback()
    return () => { cancelled = true }
  }, [navigate, t])

  if (status === 'loading') {
    return (
      <div className="min-h-dvh flex flex-col items-center justify-center gap-4 bg-surface">
        <LoadingSpinner size="lg" />
        <p className="text-text-muted text-sm">{t('auth.signingIn', 'Signing you in…')}</p>
      </div>
    )
  }

  return (
    <div className="min-h-dvh flex flex-col items-center justify-center gap-4 bg-surface p-6">
      <div className="flex items-center gap-2 text-danger">
        <AlertCircle size={24} />
        <span className="font-semibold">{t('auth.errors.callbackFailed', 'Sign-in failed')}</span>
      </div>
      {errorMsg && <p className="text-sm text-text-muted text-center max-w-sm">{errorMsg}</p>}
      <Button variant="primary" onClick={() => navigate('/auth/sign-in', { replace: true })}>
        {t('auth.backToSignIn', 'Back to sign in')}
      </Button>
    </div>
  )
}
