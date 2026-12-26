import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { handleNativeAppUrl, registerNativeAppUrlListener } from '../nativeDeepLink'

const mockExchangeCodeForSession = vi.fn()
const mockSetSession = vi.fn()
const mockVerifyOtp = vi.fn()
const mockGetSession = vi.fn()
const mockSignOut = vi.fn()
const mockEnsureLocalUser = vi.fn()
const mockSetSuppressAutoLogin = vi.fn()
const mockHasLocalOwner = vi.fn()
const mockConfirmDialog = vi.fn()
const mockMaybeSendWelcomeEmail = vi.fn()
const mockAddListener = vi.fn()
const mockGetLaunchUrl = vi.fn()
const mockToastError = vi.fn()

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
  setSuppressAutoLogin: (...args: unknown[]) => mockSetSuppressAutoLogin(...args),
  hasLocalOwner: (...args: unknown[]) => mockHasLocalOwner(...args),
}))

vi.mock('../../ui/confirmStore', () => ({
  confirmDialog: (...args: unknown[]) => mockConfirmDialog(...args),
}))

vi.mock('../../features/auth/lib/welcomeEmail', () => ({
  maybeSendWelcomeEmail: (...args: unknown[]) => mockMaybeSendWelcomeEmail(...args),
}))

vi.mock('../../ui/Toast', () => ({
  toast: {
    error: (...args: unknown[]) => mockToastError(...args),
  },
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
    mockGetSession.mockResolvedValue({ data: { session: null } })
    mockSetSession.mockResolvedValue({ data: { session: null }, error: null })
    mockSignOut.mockResolvedValue({ error: null })
    mockEnsureLocalUser.mockResolvedValue('same_user')
    mockHasLocalOwner.mockResolvedValue(true)
    mockConfirmDialog.mockResolvedValue(true)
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

  it('exchanges PKCE auth code, prompts before account switch, and navigates home', async () => {
    mockExchangeCodeForSession.mockResolvedValue({
      data: { session: { user: { id: 'user-1', email: 'a@b.com' } } },
      error: null,
    })
    const navigate = vi.fn()

    await handleNativeAppUrl('sanchay://auth/callback?code=pkce-123', navigate)

    expect(mockSetSuppressAutoLogin).toHaveBeenCalledWith(true)
    expect(mockExchangeCodeForSession).toHaveBeenCalledWith('pkce-123')
    expect(mockEnsureLocalUser).toHaveBeenCalledWith('user-1', { promptBeforeSwitch: true })
    expect(mockSetSuppressAutoLogin).toHaveBeenCalledWith(false)
    expect(navigate).toHaveBeenCalledWith('/', { replace: true })
  })

  it('rejects implicit hash-fragment #access_token= links without calling setSession', async () => {
    const navigate = vi.fn()

    await handleNativeAppUrl(
      'sanchay://auth/callback#access_token=at-1&refresh_token=rt-1&type=recovery',
      navigate,
    )

    expect(mockSetSession).not.toHaveBeenCalled()
    expect(mockExchangeCodeForSession).not.toHaveBeenCalled()
    expect(mockEnsureLocalUser).not.toHaveBeenCalled()
    expect(navigate).toHaveBeenCalledWith(
      expect.stringContaining('/auth/callback?error_description='),
      { replace: true },
    )
  })

  it('verifies token_hash OTP links and prompts before switching accounts', async () => {
    mockVerifyOtp.mockResolvedValue({
      data: { session: { user: { id: 'user-3' } } },
      error: null,
    })
    const navigate = vi.fn()

    await handleNativeAppUrl(
      'sanchay://auth/callback?token_hash=th-xyz&type=magiclink',
      navigate,
    )

    expect(mockVerifyOtp).toHaveBeenCalledWith({
      token_hash: 'th-xyz',
      type: 'magiclink',
    })
    expect(mockEnsureLocalUser).toHaveBeenCalledWith('user-3', { promptBeforeSwitch: true })
    expect(navigate).toHaveBeenCalledWith('/', { replace: true })
  })

  it('blocks switching when unsynced local changes exist and restores previous session', async () => {
    const prevSession = {
      access_token: 'prev-at',
      refresh_token: 'prev-rt',
      user: { id: 'owner-user' },
    }
    mockGetSession.mockResolvedValue({ data: { session: prevSession } })
    mockVerifyOtp.mockResolvedValue({
      data: { session: { user: { id: 'other-user' } } },
      error: null,
    })
    mockEnsureLocalUser.mockResolvedValue('blocked_unsynced')
    const navigate = vi.fn()

    await handleNativeAppUrl(
      'sanchay://auth/callback?token_hash=th-other&type=magiclink',
      navigate,
    )

    expect(mockSetSession).toHaveBeenCalledWith({
      access_token: 'prev-at',
      refresh_token: 'prev-rt',
    })
    expect(mockToastError).toHaveBeenCalled()
    expect(navigate).toHaveBeenCalledWith('/', { replace: true })
  })

  it('signs out locally if user cancels account switch with no prior session', async () => {
    mockGetSession.mockResolvedValue({ data: { session: null } })
    mockExchangeCodeForSession.mockResolvedValue({
      data: { session: { user: { id: 'other-user' } } },
      error: null,
    })
    mockEnsureLocalUser.mockResolvedValue('cancelled')
    const navigate = vi.fn()

    await handleNativeAppUrl('sanchay://auth/callback?code=pkce-other', navigate)

    expect(mockSignOut).toHaveBeenCalledWith({ scope: 'local' })
    expect(navigate).toHaveBeenCalledWith('/auth/sign-in', { replace: true })
  })

  it('routes auth error_description URLs to /auth/callback error view', async () => {
    const navigate = vi.fn()

    await handleNativeAppUrl(
      'sanchay://auth/callback?error_description=Access%20denied',
      navigate,
    )

    expect(mockExchangeCodeForSession).not.toHaveBeenCalled()
    expect(navigate).toHaveBeenCalledWith(
      '/auth/callback?error_description=Access%20denied',
      { replace: true },
    )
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

  it('checks account switch before recovery and blocks redirect when unsynced changes exist', async () => {
    const prevSession = {
      access_token: 'prev-at',
      refresh_token: 'prev-rt',
      user: { id: 'owner-user' },
    }
    mockGetSession.mockResolvedValue({ data: { session: prevSession } })
    mockVerifyOtp.mockResolvedValue({
      data: { session: { user: { id: 'other-user' } } },
      error: null,
    })
    mockEnsureLocalUser.mockResolvedValue('blocked_unsynced')
    const navigate = vi.fn()

    await handleNativeAppUrl(
      'sanchay://auth/callback?token_hash=th-rec&type=recovery',
      navigate,
    )

    expect(mockEnsureLocalUser).toHaveBeenCalledWith('other-user', { promptBeforeSwitch: true })
    expect(mockSetSession).toHaveBeenCalledWith({
      access_token: 'prev-at',
      refresh_token: 'prev-rt',
    })
    expect(navigate).not.toHaveBeenCalledWith('/auth/update-password', expect.anything())
    expect(navigate).toHaveBeenCalledWith('/', { replace: true })
  })

  it('checks account switch before recovery and restores prior session when cancelled', async () => {
    const prevSession = {
      access_token: 'prev-at',
      refresh_token: 'prev-rt',
      user: { id: 'owner-user' },
    }
    mockGetSession.mockResolvedValue({ data: { session: prevSession } })
    mockVerifyOtp.mockResolvedValue({
      data: { session: { user: { id: 'other-user' } } },
      error: null,
    })
    mockEnsureLocalUser.mockResolvedValue('cancelled')
    const navigate = vi.fn()

    await handleNativeAppUrl(
      'sanchay://auth/callback?token_hash=th-rec&type=recovery',
      navigate,
    )

    expect(mockEnsureLocalUser).toHaveBeenCalledWith('other-user', { promptBeforeSwitch: true })
    expect(mockSetSession).toHaveBeenCalledWith({
      access_token: 'prev-at',
      refresh_token: 'prev-rt',
    })
    expect(navigate).not.toHaveBeenCalledWith('/auth/update-password', expect.anything())
    expect(navigate).toHaveBeenCalledWith('/', { replace: true })
  })

  it('allows same-account recovery links to proceed to /auth/update-password', async () => {
    mockGetSession.mockResolvedValue({
      data: { session: { access_token: 'a', refresh_token: 'r', user: { id: 'owner-user' } } },
    })
    mockVerifyOtp.mockResolvedValue({
      data: { session: { user: { id: 'owner-user' } } },
      error: null,
    })
    mockEnsureLocalUser.mockResolvedValue('same_user')
    const navigate = vi.fn()

    await handleNativeAppUrl(
      'sanchay://auth/callback?token_hash=th-same&type=recovery',
      navigate,
    )

    expect(mockEnsureLocalUser).toHaveBeenCalledWith('owner-user', { promptBeforeSwitch: true })
    expect(navigate).toHaveBeenCalledWith('/auth/update-password', { replace: true })
  })

  it('prompts "Sign in as <email>?" on empty device for token_hash magiclink and signs out on cancel', async () => {
    mockGetSession.mockResolvedValue({ data: { session: null } })
    mockHasLocalOwner.mockResolvedValue(false)
    mockVerifyOtp.mockResolvedValue({
      data: { session: { user: { id: 'new-user', email: 'stranger@example.com' } } },
      error: null,
    })
    mockConfirmDialog.mockResolvedValue(false)
    const navigate = vi.fn()

    await handleNativeAppUrl(
      'sanchay://auth/callback?token_hash=th-empty&type=magiclink',
      navigate,
    )

    expect(mockConfirmDialog).toHaveBeenCalledWith(
      expect.objectContaining({ message: 'Sign in as stranger@example.com?' }),
    )
    expect(mockSignOut).toHaveBeenCalledWith({ scope: 'local' })
    expect(mockEnsureLocalUser).not.toHaveBeenCalled()
    expect(mockMaybeSendWelcomeEmail).not.toHaveBeenCalled()
    expect(navigate).toHaveBeenCalledWith('/auth/sign-in', { replace: true })
  })

  it('prompts "Sign in as <email>?" on empty device for token_hash signup and recovery', async () => {
    mockGetSession.mockResolvedValue({ data: { session: null } })
    mockHasLocalOwner.mockResolvedValue(false)
    mockVerifyOtp.mockResolvedValue({
      data: { session: { user: { id: 'new-user', email: 'new@example.com' } } },
      error: null,
    })
    mockConfirmDialog.mockResolvedValue(false)
    const navigate = vi.fn()

    await handleNativeAppUrl(
      'sanchay://auth/callback?token_hash=th-signup&type=signup',
      navigate,
    )
    expect(mockConfirmDialog).toHaveBeenCalledWith(
      expect.objectContaining({ message: 'Sign in as new@example.com?' }),
    )
    expect(mockMaybeSendWelcomeEmail).not.toHaveBeenCalled()
    expect(mockSignOut).toHaveBeenCalledWith({ scope: 'local' })

    mockConfirmDialog.mockClear()
    mockSignOut.mockClear()
    await handleNativeAppUrl(
      'sanchay://auth/callback?token_hash=th-rec&type=recovery',
      navigate,
    )
    expect(mockConfirmDialog).toHaveBeenCalledWith(
      expect.objectContaining({ message: 'Sign in as new@example.com?' }),
    )
    expect(navigate).not.toHaveBeenCalledWith('/auth/update-password', expect.anything())
    expect(mockSignOut).toHaveBeenCalledWith({ scope: 'local' })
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
