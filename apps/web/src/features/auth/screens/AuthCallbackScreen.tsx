/**
 * features/auth/screens/AuthCallbackScreen.tsx
 *
 * P0-A: Handles OAuth/magic-link/email-confirm/email-change/password-reset redirects.
 * `supabase.ts` uses PKCE with `detectSessionInUrl: false`, so `prevSession` is
 * captured before any code/OTP exchange and account-switch protection always runs.
 */

import React, { useEffect, useState } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import type { EmailOtpType, Session } from '@supabase/supabase-js'
import { LoadingSpinner } from '../../../ui/LoadingSpinner'
import { Button } from '../../../ui'
import { AlertCircle, CheckCircle2, Clock, MailCheck } from 'lucide-react'
import { maybeSendWelcomeEmail } from '../lib/welcomeEmail'
import { useAuthStore, setSuppressAutoLogin, hasLocalOwner } from '../stores/authStore'
import { confirmDialog } from '../../../ui/confirmStore'

const TIMEOUT_MS = 10_000

export default function AuthCallbackScreen() {
  const { t } = useTranslation()
  const navigate = useNavigate()
  const location = useLocation()
  const [status, setStatus] = useState<
    | 'loading'
    | 'error'
    | 'email_change_pending'
    | 'email_change_completed'
    | 'email_change_other_device'
    | 'email_change_expired'
  >('loading')
  const [errorMsg, setErrorMsg] = useState<string | null>(null)
  const [updatedEmail, setUpdatedEmail] = useState<string | null>(null)

  useEffect(() => {
    let cancelled = false

    const navState = (location.state ?? null) as {
      emailChangeCompleted?: boolean
      emailChangeOtherDevice?: boolean
      email?: string | null
    } | null
    if (navState?.emailChangeOtherDevice) {
      setStatus('email_change_other_device')
      return
    }
    if (navState?.emailChangeCompleted) {
      setUpdatedEmail(navState.email ?? null)
      setStatus('email_change_completed')
      return
    }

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
    const urlErrorCode = urlParams.get('error_code') ?? hashParams.get('error_code') ?? ''
    const urlType = urlParams.get('type') ?? hashParams.get('type') ?? ''
    if (urlError) {
      const decodedError = decodeURIComponent(urlError)
      const isExpired =
        /expired|otp_expired|invalid.*link|token.*expired/i.test(`${urlErrorCode} ${decodedError}`)
      if (isExpired && urlType === 'email_change') {
        setStatus('email_change_expired')
        setErrorMsg(
          t(
            'profile.emailChangeExpiredBody',
            'This email confirmation link has expired or was already used. Request a new change from Edit Profile.',
          ),
        )
        return
      }
      setStatus('error')
      setErrorMsg(decodedError)
      return
    }

    // Handle Supabase Secure Email Change partial confirmation (1 of 2 confirmed).
    const urlMessage = urlParams.get('message') ?? hashParams.get('message') ?? ''
    if (
      urlMessage &&
      /confirmation link accepted|other email/i.test(decodeURIComponent(urlMessage))
    ) {
      history.replaceState(null, '', window.location.pathname)
      setStatus('email_change_pending')
      return
    }

    // Manual PKCE/OTP exchange (detectSessionInUrl is disabled so prevSession is always preserved first).
    const doCallback = async () => {
      setSuppressAutoLogin(true)
      try {
        const { supabase } = await import('../../../lib/supabase')
        const { data: prevData } = await supabase.auth.getSession()
        const prevSession: Session | null =
          prevData?.session ?? useAuthStore.getState().session ?? null

        const code = urlParams.get('code')
        const tokenHash = urlParams.get('token_hash')
        const type = urlParams.get('type') ?? hashParams.get('type')
        const isTokenHashLink = Boolean(tokenHash && type)

        let session: Session | null = null
        let authErrorMessage: string | null = null
        let authErrorCode = ''

        if (code) {
          const { data, error } = await supabase.auth.exchangeCodeForSession(code)
          session = data.session
          if (error) {
            authErrorMessage = error.message
            authErrorCode = String((error as { code?: unknown }).code ?? '')
          }
        } else if (tokenHash && type) {
          const { data, error } = await supabase.auth.verifyOtp({
            token_hash: tokenHash,
            type: type as EmailOtpType,
          })
          session = data.session
          if (error) {
            authErrorMessage = error.message
            authErrorCode = String((error as { code?: unknown }).code ?? '')
          }
        } else {
          // Wait briefly if session is being restored externally
          const deadline = Date.now() + TIMEOUT_MS
          while (Date.now() < deadline) {
            if (cancelled) return
            const { data } = await supabase.auth.getSession()
            if (data.session) {
              session = data.session
              break
            }
            await new Promise((r) => setTimeout(r, 300))
          }
        }

        if (cancelled) return

        // Clean up the URL immediately
        history.replaceState(null, '', window.location.pathname)

        if (authErrorMessage) {
          const isPkceVerifierMissing =
            /code verifier|code_verifier|pkce/i.test(`${authErrorCode} ${authErrorMessage}`)
          if (type === 'email_change' && isPkceVerifierMissing) {
            // Link was opened on a device/browser that didn't request the change.
            // Supabase has already processed the confirmation server-side before
            // redirecting here — never switch sessions or show a false error.
            if (!cancelled) {
              setStatus('email_change_other_device')
            }
            return
          }
          const isExpired = /expired|otp_expired|invalid.*link|token.*expired/i.test(authErrorMessage)
          if (type === 'email_change' && isExpired) {
            setStatus('email_change_expired')
            setErrorMsg(
              t(
                'profile.emailChangeExpiredBody',
                'This email confirmation link has expired or was already used. Request a new change from Edit Profile.',
              ),
            )
            return
          }
          setStatus('error')
          setErrorMsg(authErrorMessage)
          return
        }

        if (!session) {
          setStatus('error')
          setErrorMsg(t('auth.errors.callbackTimeout', 'Sign-in timed out. Please try again.'))
          return
        }

        // Empty device + token_hash bearer link (sign-in, signup, recovery, email_change):
        // confirm the target email before any sync, welcome email, or navigation.
        if (isTokenHashLink && !prevSession && !(await hasLocalOwner?.())) {
          const targetEmail = session.user?.email || 'this account'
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
            if (!cancelled) {
              setStatus('error')
              setErrorMsg(t('auth.errors.switchCancelled', 'Account switch cancelled.'))
            }
            return
          }
        }

        if (type === 'signup') {
          const verifiedEmail = session.user?.email ?? ''
          await maybeSendWelcomeEmail(supabase, session, {
            fromVerificationCallback: true,
          })
          if (prevSession?.access_token && prevSession?.refresh_token) {
            await supabase.auth
              .setSession({
                access_token: prevSession.access_token,
                refresh_token: prevSession.refresh_token,
              })
              .catch(() => {})
            useAuthStore.setState({ session: prevSession })
          } else {
            await supabase.auth.signOut({ scope: 'local' }).catch(() => {})
            useAuthStore.setState({ session: null, profile: null })
          }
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
              useAuthStore.setState({ session: prevSession })
            } else {
              await supabase.auth.signOut({ scope: 'local' }).catch(() => {})
              useAuthStore.setState({ session: null, profile: null })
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

        if (type === 'email_change') {
          const nextEmail = session.user?.email ?? null
          // Same user_id keeps all local Dexie data intact; a DIFFERENT signed-in
          // account still ran ensureLocalUser({ promptBeforeSwitch: true }) above.
          useAuthStore.setState({ session })
          if (prevSession && prevSession.user?.id === session.user?.id) {
            await supabase.auth.refreshSession().catch(() => {})
          }
          if (!cancelled) {
            setUpdatedEmail(nextEmail)
            setStatus('email_change_completed')
          }
          return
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
    return () => {
      cancelled = true
    }
  }, [navigate, t, location.state])

  if (status === 'loading') {
    return (
      <div className="min-h-dvh flex flex-col items-center justify-center gap-4 bg-surface">
        <LoadingSpinner size="lg" />
        <p className="text-text-muted text-sm">{t('auth.signingIn', 'Signing you in…')}</p>
      </div>
    )
  }

  if (status === 'email_change_pending') {
    return (
      <div className="min-h-dvh flex flex-col items-center justify-center gap-4 bg-surface p-6 text-center">
        <div className="flex items-center gap-2 text-primary">
          <MailCheck size={24} />
          <span className="font-semibold">
            {t('profile.emailChangePartialTitle', 'First email confirmed')}
          </span>
        </div>
        <p className="text-sm text-text-muted max-w-sm">
          {t(
            'profile.emailChangePartialBody',
            'Please open the confirmation link sent to your other email address to finish updating your account.',
          )}
        </p>
        <div className="flex flex-wrap items-center justify-center gap-2.5">
          <a
            href="sanchay://"
            data-testid="open-sanchay-app-link"
            className="inline-flex items-center justify-center min-h-[44px] px-4 rounded-xl border border-border bg-surface-elevated text-text text-sm font-medium hover:bg-surface-overlay transition-colors"
          >
            {t('profile.openSanchayApp', 'Open Sanchay App')}
          </a>
          <Button variant="primary" onClick={() => navigate('/', { replace: true })} className="min-h-[44px]">
            {t('common.done', 'Done')}
          </Button>
        </div>
      </div>
    )
  }

  if (status === 'email_change_other_device') {
    return (
      <div
        data-testid="email-change-other-device"
        className="min-h-dvh flex flex-col items-center justify-center gap-4 bg-surface p-6 text-center"
      >
        <div className="flex items-center gap-2 text-primary">
          <MailCheck size={24} />
          <span className="font-semibold">
            {t('profile.emailChangeOtherDeviceTitle', 'Confirmation link opened')}
          </span>
        </div>
        <p className="text-sm text-text-muted max-w-sm">
          {t(
            'profile.emailChangeOtherDeviceBody',
            'This link was opened in a browser without your active request (for example, on another device or in the browser after requesting from the Sanchay Android app), so we could not update your session here. If both confirmation links have been confirmed, your email change is complete — open Sanchay or return to where you requested it to see the updated email.',
          )}
        </p>
        <div className="flex flex-wrap items-center justify-center gap-2.5">
          <a
            href="sanchay://"
            data-testid="open-sanchay-app-link"
            className="inline-flex items-center justify-center min-h-[44px] px-4 rounded-xl border border-border bg-surface-elevated text-text text-sm font-medium hover:bg-surface-overlay transition-colors"
          >
            {t('profile.openSanchayApp', 'Open Sanchay App')}
          </a>
          <Button variant="primary" onClick={() => navigate('/', { replace: true })} className="min-h-[44px]">
            {t('common.done', 'Done')}
          </Button>
        </div>
      </div>
    )
  }

  if (status === 'email_change_completed') {
    return (
      <div className="min-h-dvh flex flex-col items-center justify-center gap-4 bg-surface p-6 text-center">
        <div className="flex items-center gap-2 text-income">
          <CheckCircle2 size={24} />
          <span className="font-semibold">
            {t('profile.emailChangeCompletedTitle', 'Email address updated')}
          </span>
        </div>
        <p className="text-sm text-text-muted max-w-sm">
          {updatedEmail
            ? t(
                'profile.emailChangeCompletedBody',
                'Your Sanchay account now uses {{email}}. Your local data is unchanged.',
                { email: updatedEmail },
              )
            : t(
                'profile.emailChangeCompletedGeneric',
                'Your email address has been updated. Your local data is unchanged.',
              )}
        </p>
        <div className="flex flex-wrap items-center justify-center gap-2.5">
          <a
            href="sanchay://"
            data-testid="open-sanchay-app-link"
            className="inline-flex items-center justify-center min-h-[44px] px-4 rounded-xl border border-border bg-surface-elevated text-text text-sm font-medium hover:bg-surface-overlay transition-colors"
          >
            {t('profile.openSanchayApp', 'Open Sanchay App')}
          </a>
          <Button variant="primary" onClick={() => navigate('/', { replace: true })} className="min-h-[44px]">
            {t('common.continue', 'Continue')}
          </Button>
        </div>
      </div>
    )
  }

  if (status === 'email_change_expired') {
    return (
      <div className="min-h-dvh flex flex-col items-center justify-center gap-4 bg-surface p-6 text-center">
        <div className="flex items-center gap-2 text-warning">
          <Clock size={24} />
          <span className="font-semibold">
            {t('profile.emailChangeExpiredTitle', 'Link expired')}
          </span>
        </div>
        {errorMsg && <p className="text-sm text-text-muted max-w-sm">{errorMsg}</p>}
        <div className="flex flex-wrap items-center justify-center gap-2.5">
          <a
            href="sanchay://"
            data-testid="open-sanchay-app-link"
            className="inline-flex items-center justify-center min-h-[44px] px-4 rounded-xl border border-border bg-surface-elevated text-text text-sm font-medium hover:bg-surface-overlay transition-colors"
          >
            {t('profile.openSanchayApp', 'Open Sanchay App')}
          </a>
          <Button variant="primary" onClick={() => navigate('/', { replace: true })} className="min-h-[44px]">
            {t('common.done', 'Done')}
          </Button>
        </div>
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
