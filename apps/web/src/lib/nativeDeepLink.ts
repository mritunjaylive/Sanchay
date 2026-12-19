/**
 * lib/nativeDeepLink.ts — Handles incoming Capacitor `appUrlOpen` deep links
 * (`sanchay://auth/callback`, App Links, and in-app custom scheme routes).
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

/**
 * Processes an incoming deep-link or App Link URL:
 * - Auth callbacks (`https://sanchay.mritunjaylive.in/auth/callback` with `code`,
 *   `access_token`, `token_hash`, or `error_description`) are exchanged with
 *   Supabase and routed to the appropriate screen.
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

  const isAuthCallback =
    appPath === '/auth/callback' ||
    searchParams.has('code') ||
    searchParams.has('access_token') ||
    searchParams.has('refresh_token') ||
    searchParams.has('token_hash') ||
    hashParams.has('token_hash') ||
    hashParams.has('access_token') ||
    hashParams.has('refresh_token') ||
    searchParams.has('error_description') ||
    hashParams.has('error_description')

  if (
    isAuthCallback &&
    (parsed.protocol !== 'https:' ||
      parsed.hostname !== 'sanchay.mritunjaylive.in' ||
      parsed.port !== '' ||
      appPath !== '/auth/callback')
  ) {
    return
  }

  if (!isAuthCallback) {
    if (parsed.protocol === 'sanchay:' && appPath !== '/') {
      navigate(`${appPath}${parsed.search}`)
    }
    return
  }

  const urlError =
    searchParams.get('error_description') ?? hashParams.get('error_description')
  if (urlError) {
    navigate(
      `/auth/callback?error_description=${encodeURIComponent(urlError)}`,
      { replace: true },
    )
    return
  }

  const code = searchParams.get('code')
  const accessToken = hashParams.get('access_token')
  const refreshToken = hashParams.get('refresh_token')
  const tokenHash = searchParams.get('token_hash')
  const flowType = searchParams.get('type') ?? hashParams.get('type')

  const { supabase } = await import('./supabase')
  let session: Session | null = null
  let authErrorMessage: string | null = null

  if (code) {
    const { data, error } = await supabase.auth.exchangeCodeForSession(code)
    session = data.session
    if (error) authErrorMessage = error.message
  } else if (accessToken && refreshToken) {
    const { data, error } = await supabase.auth.setSession({
      access_token: accessToken,
      refresh_token: refreshToken,
    })
    session = data.session
    if (error) authErrorMessage = error.message
  } else if (tokenHash && flowType) {
    const { data, error } = await supabase.auth.verifyOtp({
      token_hash: tokenHash,
      type: flowType as EmailOtpType,
    })
    session = data.session
    if (error) authErrorMessage = error.message
  } else {
    const { data } = await supabase.auth.getSession()
    session = data.session
  }

  if (authErrorMessage) {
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

  const { useAuthStore } = await import('../features/auth/stores/authStore')
  const { maybeSendWelcomeEmail } = await import('../features/auth/lib/welcomeEmail')

  if (flowType === 'recovery') {
    navigate('/auth/update-password', { replace: true })
    return
  }

  if (flowType === 'signup') {
    const verifiedEmail = session.user?.email ?? ''
    await maybeSendWelcomeEmail(supabase, session, {
      fromVerificationCallback: true,
    })
    await supabase.auth.signOut().catch(() => {})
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
    await useAuthStore.getState().ensureLocalUser(session.user.id)
  }
  void maybeSendWelcomeEmail(supabase, session)
  navigate('/', { replace: true })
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
