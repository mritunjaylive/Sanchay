import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { handleNativeAppUrl, registerNativeAppUrlListener } from '../nativeDeepLink'

const mockExchangeCodeForSession = vi.fn()
const mockSetSession = vi.fn()
const mockVerifyOtp = vi.fn()
const mockGetSession = vi.fn()
const mockSignOut = vi.fn()
const mockEnsureLocalUser = vi.fn()
const mockMaybeSendWelcomeEmail = vi.fn()
const mockAddListener = vi.fn()
const mockGetLaunchUrl = vi.fn()

vi.mock('../supabase', () => ({
  supabase: {
    auth: {
      exchangeCodeForSession: (...args: unknown[]) => mockExchangeCodeForSession(...args),
      setSession: (...args: unknown[]) => mockSetSession(...args),
      verifyOtp: (...args: unknown[]) => mockVerifyOtp(...args),
      getSession: (...args: unknown[]) => mockGetSession(...args),
      signOut: (...args: unknown[]) => mockSignOut(...args),
    },
  },
}))

vi.mock('../../features/auth/stores/authStore', () => ({
  useAuthStore: {
    getState: () => ({
      ensureLocalUser: mockEnsureLocalUser,
    }),
    setState: vi.fn(),
  },
}))

vi.mock('../../features/auth/lib/welcomeEmail', () => ({
  maybeSendWelcomeEmail: (...args: unknown[]) => mockMaybeSendWelcomeEmail(...args),
}))

vi.mock('@capacitor/app', () => ({
  App: {
    addListener: (...args: unknown[]) => mockAddListener(...args),
    getLaunchUrl: (...args: unknown[]) => mockGetLaunchUrl(...args),
  },
}))

describe('nativeDeepLink.ts', () => {
  const originalCapacitor = (window as Window & { Capacitor?: unknown }).Capacitor

  beforeEach(() => {
    vi.clearAllMocks()
    mockSignOut.mockResolvedValue({ error: null })
    mockEnsureLocalUser.mockResolvedValue(undefined)
    mockMaybeSendWelcomeEmail.mockResolvedValue(undefined)
    mockGetLaunchUrl.mockResolvedValue(undefined)
  })

  afterEach(() => {
    if (originalCapacitor === undefined) {
      delete (window as Window & { Capacitor?: unknown }).Capacitor
    } else {
      ;(window as Window & { Capacitor?: unknown }).Capacitor = originalCapacitor
    }
  })

  it('exchanges PKCE auth code from the verified HTTPS callback and navigates home', async () => {
    mockExchangeCodeForSession.mockResolvedValue({
      data: { session: { user: { id: 'user-1', email: 'a@b.com' } } },
      error: null,
    })
    const navigate = vi.fn()

    await handleNativeAppUrl(
      'https://sanchay.mritunjaylive.in/auth/callback?code=pkce-123',
      navigate,
    )

    expect(mockExchangeCodeForSession).toHaveBeenCalledWith('pkce-123')
    expect(mockEnsureLocalUser).toHaveBeenCalledWith('user-1')
    expect(navigate).toHaveBeenCalledWith('/', { replace: true })
  })

  it('sets implicit session and routes recovery links to /auth/update-password', async () => {
    mockSetSession.mockResolvedValue({
      data: { session: { user: { id: 'user-2' } } },
      error: null,
    })
    const navigate = vi.fn()

    await handleNativeAppUrl(
      'https://sanchay.mritunjaylive.in/auth/callback#access_token=at-1&refresh_token=rt-1&type=recovery',
      navigate,
    )

    expect(mockSetSession).toHaveBeenCalledWith({
      access_token: 'at-1',
      refresh_token: 'rt-1',
    })
    expect(navigate).toHaveBeenCalledWith('/auth/update-password', { replace: true })
  })

  it('verifies token_hash OTP links and navigates home', async () => {
    mockVerifyOtp.mockResolvedValue({
      data: { session: { user: { id: 'user-3' } } },
      error: null,
    })
    const navigate = vi.fn()

    await handleNativeAppUrl(
      'https://sanchay.mritunjaylive.in/auth/callback?token_hash=th-xyz&type=magiclink',
      navigate,
    )

    expect(mockVerifyOtp).toHaveBeenCalledWith({
      token_hash: 'th-xyz',
      type: 'magiclink',
    })
    expect(navigate).toHaveBeenCalledWith('/', { replace: true })
  })

  it('routes auth error_description URLs to /auth/callback error view', async () => {
    const navigate = vi.fn()

    await handleNativeAppUrl(
      'https://sanchay.mritunjaylive.in/auth/callback?error_description=Access%20denied',
      navigate,
    )

    expect(mockExchangeCodeForSession).not.toHaveBeenCalled()
    expect(navigate).toHaveBeenCalledWith(
      '/auth/callback?error_description=Access%20denied',
      { replace: true },
    )
  })

  it('ignores authentication material delivered through an unverified custom scheme', async () => {
    const navigate = vi.fn()

    await handleNativeAppUrl('sanchay://auth/callback?token_hash=stolen&type=magiclink', navigate)
    await handleNativeAppUrl('sanchay://transactions/new?access_token=stolen', navigate)

    expect(mockVerifyOtp).not.toHaveBeenCalled()
    expect(mockSetSession).not.toHaveBeenCalled()
    expect(navigate).not.toHaveBeenCalled()
  })

  it('navigates to non-auth sanchay:// deep links directly', async () => {
    const navigate = vi.fn()

    await handleNativeAppUrl('sanchay://transactions/new?type=expense', navigate)

    expect(navigate).toHaveBeenCalledWith('/transactions/new?type=expense')
  })

  it('only registers @capacitor/app appUrlOpen listener when running natively', async () => {
    delete (window as Window & { Capacitor?: unknown }).Capacitor
    const cleanupWeb = registerNativeAppUrlListener(vi.fn())
    cleanupWeb()
    expect(mockAddListener).not.toHaveBeenCalled()

    const mockRemove = vi.fn().mockResolvedValue(undefined)
    mockAddListener.mockResolvedValue({ remove: mockRemove })
    ;(window as Window & { Capacitor?: unknown }).Capacitor = {
      getPlatform: () => 'android',
      isNativePlatform: () => true,
    }

    const cleanupNative = registerNativeAppUrlListener(vi.fn())
    await vi.waitFor(() => {
      expect(mockAddListener).toHaveBeenCalledWith('appUrlOpen', expect.any(Function))
    })
    await Promise.resolve()
    cleanupNative()
    expect(mockRemove).toHaveBeenCalled()
  })

  it('handles cold-launch widget deep links via App.getLaunchUrl()', async () => {
    mockAddListener.mockResolvedValue({ remove: vi.fn().mockResolvedValue(undefined) })
    mockGetLaunchUrl.mockResolvedValue({ url: 'sanchay://transactions/new?type=income' })
    ;(window as Window & { Capacitor?: unknown }).Capacitor = {
      getPlatform: () => 'android',
      isNativePlatform: () => true,
    }
    const navigate = vi.fn()

    const cleanup = registerNativeAppUrlListener(navigate)
    await vi.waitFor(() => {
      expect(navigate).toHaveBeenCalledWith('/transactions/new?type=income')
    })
    cleanup()
  })
})
