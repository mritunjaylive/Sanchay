/**
 * lib/nativeDeepLink.ts — Handles incoming Capacitor `appUrlOpen` deep links
 * (`sanchay://auth/callback`, App Links, and in-app custom scheme routes).
 *
 * Security:
 * - Implicit hash token callbacks (`#access_token=...`) are rejected; only PKCE
 *   `?code=...` and explicit `?token_hash=...&type=...` links are processed.
 * - Switching accounts always checks for unsynced outbox entries and prompts
 *   before wiping local data.
 *
 * Dynamically imports `@capacitor/app` and Supabase client so web bundle size
 * and offline cold-start remain unaffected.
 */

import type { EmailOtpType, Session } from '@supabase/supabase-js'
import { isNativePlatform } from './platform'

export type DeepLinkNavigate = (
  to: string,
  options?: { replace?: boolean; state?: unknown },
) => void

function extractAppPath(parsed: URL): string {
  if (parsed.protocol === 'sanchay:') {
    const joined = [parsed.host, parsed.pathname.replace(/^\/+/, '')]
      .filter(Boolean)
      .join('/')
    return `/${joined}`
  }
  return parsed.pathname || '/'
}

async function restoreOrClearSession(
  supabase: (typeof import('./supabase'))['supabase'],
  prevSession: Session | null,
): Promise<void> {
  if (prevSession?.access_token && prevSession?.refresh_token) {
    await supabase.auth
      .setSession({
        access_token: prevSession.access_token,
        refresh_token: prevSession.refresh_token,
      })
      .catch(() => {})
    return
  }
  await supabase.auth.signOut({ scope: 'local' }).catch(() => {})
}

/**
 * Processes an incoming deep-link or App Link URL:
 * - Auth callbacks (`sanchay://auth/callback` or `/auth/callback` with `code`,
 *   `token_hash`, or `error_description`) are exchanged with Supabase and routed
 *   to the appropriate screen. Implicit `#access_token=...` links are rejected.
 * - Other `sanchay://` routes navigate directly within the app router.
 */
export async function handleNativeAppUrl(
  rawUrl: string,
  navigate: DeepLinkNavigate,
): Promise<void> {
  let parsed: URL
  try {
    parsed = new URL(rawUrl)
  } catch {
    return
  }

  const appPath = extractAppPath(parsed)
  const searchParams = parsed.searchParams
  const hashParams = new URLSearchParams(parsed.hash.replace(/^#/, ''))

  // Never accept implicit hash-fragment tokens (access_token / refresh_token).
  if (hashParams.has('access_token') || hashParams.has('refresh_token')) {
    navigate(
      `/auth/callback?error_description=${encodeURIComponent(
        'This sign-in link format is no longer supported. Please request a new link.',
      )}`,
      { replace: true },
    )
    return
  }

  const isAuthCallback =
    appPath === '/auth/callback' ||
    searchParams.has('code') ||
    searchParams.has('token_hash') ||
    searchParams.has('error_description') ||
    hashParams.has('error_description')

  if (!isAuthCallback) {
    if (parsed.protocol === 'sanchay:' && appPath !== '/') {
      navigate(`${appPath}${parsed.search}`)
    }
    return
  }

  const urlError =
    searchParams.get('error_description') ?? hashParams.get('error_description')
  const urlErrorCode =
    searchParams.get('error_code') ?? hashParams.get('error_code') ?? ''
  const urlType = searchParams.get('type') ?? hashParams.get('type') ?? ''
  if (urlError) {
    const parts = [`error_description=${encodeURIComponent(urlError)}`]
    if (urlErrorCode) parts.push(`error_code=${encodeURIComponent(urlErrorCode)}`)
    if (urlType) parts.push(`type=${encodeURIComponent(urlType)}`)
    navigate(`/auth/callback?${parts.join('&')}`, { replace: true })
    return
  }

  const urlMessage = searchParams.get('message') ?? hashParams.get('message')
  if (urlMessage && /confirmation link accepted|other email/i.test(urlMessage)) {
    navigate(`/auth/callback?message=${encodeURIComponent(urlMessage)}`, {
      replace: true,
    })
    return
  }

  const code = searchParams.get('code')
  const tokenHash = searchParams.get('token_hash')
  const flowType = searchParams.get('type') ?? hashParams.get('type')

  const { supabase } = await import('./supabase')
  const { useAuthStore, setSuppressAutoLogin, hasLocalOwner } = await import(
    '../features/auth/stores/authStore'
  )
  const { maybeSendWelcomeEmail } = await import(
    '../features/auth/lib/welcomeEmail'
  )

  const { data: prevData } = await supabase.auth.getSession()
  const prevSession = prevData.session
  const isTokenHashLink = Boolean(tokenHash && flowType)

  setSuppressAutoLogin(true)
  try {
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
    } else if (tokenHash && flowType) {
      const { data, error } = await supabase.auth.verifyOtp({
        token_hash: tokenHash,
        type: flowType as EmailOtpType,
      })
      session = data.session
      if (error) {
        authErrorMessage = error.message
        authErrorCode = String((error as { code?: unknown }).code ?? '')
      }
    } else {
      const { data } = await supabase.auth.getSession()
      session = data.session
    }

    if (authErrorMessage) {
      if (
        flowType === 'email_change' &&
        /code verifier|code_verifier|pkce/i.test(`${authErrorCode} ${authErrorMessage}`)
      ) {
        navigate('/auth/callback', {
          replace: true,
          state: { emailChangeOtherDevice: true },
        })
        return
      }
      navigate(
        `/auth/callback?error_description=${encodeURIComponent(authErrorMessage)}`,
        { replace: true },
      )
      return
    }

    if (!session) {
      navigate('/auth/sign-in', { replace: true })
      return
    }

    // On an empty device with a bearer-style token_hash link (sign-in, signup, or recovery),
    // explicitly confirm the target account email before any sync, welcome email, or navigation.
    if (isTokenHashLink && !prevSession && !(await hasLocalOwner?.())) {
      const { confirmDialog } = await import('../ui/confirmStore')
      const targetEmail = session.user?.email || 'this account'
      const confirmed = await confirmDialog({
        title: 'Confirm account',
        message: `Sign in as ${targetEmail}?`,
        confirmLabel: 'Continue',
        cancelLabel: 'Cancel',
      })
      if (!confirmed) {
        await supabase.auth.signOut({ scope: 'local' }).catch(() => {})
        useAuthStore.setState({ session: null, profile: null })
        navigate('/auth/sign-in', { replace: true })
        return
      }
    }

    if (flowType === 'signup') {
      const verifiedEmail = session.user?.email ?? ''
      await maybeSendWelcomeEmail(supabase, session, {
        fromVerificationCallback: true,
      })
      await restoreOrClearSession(supabase, prevSession)
      if (!prevSession) {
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
        await restoreOrClearSession(supabase, prevSession)
        if (switchResult === 'blocked_unsynced') {
          const { toast } = await import('../ui/Toast')
          toast.error(
            'Cannot switch accounts while you have unsynced changes. Please sync first.',
          )
        }
        navigate(prevSession ? '/' : '/auth/sign-in', { replace: true })
        return
      }
    }

    if (flowType === 'email_change') {
      useAuthStore.setState({ session })
      if (prevSession && prevSession.user?.id === session.user?.id) {
        await supabase.auth.refreshSession().catch(() => {})
      }
      navigate('/auth/callback', {
        replace: true,
        state: {
          emailChangeCompleted: true,
          email: session.user?.email ?? null,
        },
      })
      return
    }

    if (flowType === 'recovery') {
      useAuthStore.setState({ session })
      navigate('/auth/update-password', { replace: true })
      return
    }

    useAuthStore.setState({ session })
    void maybeSendWelcomeEmail(supabase, session)
    navigate('/', { replace: true })
  } finally {
    setSuppressAutoLogin(false)
  }
}

/**
 * Registers `@capacitor/app` `appUrlOpen` listener when running inside a native
 * Capacitor container. Returns a cleanup function for `useEffect`.
 */
export function registerNativeAppUrlListener(navigate: DeepLinkNavigate): () => void {
  if (!isNativePlatform()) return () => {}

  let disposed = false
  let removeHandle: (() => void) | undefined
  let lastHandledUrl: string | null = null

  const dispatchUrl = (url: string) => {
    if (!url || url === lastHandledUrl) return
    lastHandledUrl = url
    void handleNativeAppUrl(url, navigate)
  }

  void (async () => {
    const { App } = await import('@capacitor/app')
    const handle = await App.addListener('appUrlOpen', ({ url }) => {
      dispatchUrl(url)
    })
    if (disposed) {
      void handle.remove()
      return
    }
    removeHandle = () => void handle.remove()

    // Handle cold-launch deep link (e.g., home-screen Quick-Add widget)
    const launch = await App.getLaunchUrl().catch(() => undefined)
    if (!disposed && launch?.url) {
      dispatchUrl(launch.url)
    }
  })()

  return () => {
    disposed = true
    removeHandle?.()
  }
}
