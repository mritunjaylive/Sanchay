import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom'

const mockGetSession = vi.fn()
const mockExchangeCodeForSession = vi.fn()
const mockVerifyOtp = vi.fn()
const mockSetSession = vi.fn()
const mockSignOut = vi.fn()
const mockEnsureLocalUser = vi.fn()
const mockSetSuppressAutoLogin = vi.fn()
const mockMaybeSendWelcomeEmail = vi.fn()
const mockConfirmDialog = vi.fn()
const mockHasLocalOwner = vi.fn()
const mockStoreState: { session: unknown } = {
  session: {
    access_token: 'prev-at',
    refresh_token: 'prev-rt',
    user: { id: 'owner-user', email: 'owner@example.com' },
  },
}

vi.mock('../../../pwa/register', () => ({
  registerPeriodicSync: async () => {},
  initPWA: () => {},
  applyServiceWorkerUpdate: async () => {},
}))

vi.mock('../../../lib/supabase', () => ({
  supabase: {
    auth: {
      getSession: (...args: unknown[]) => mockGetSession(...args),
      exchangeCodeForSession: (...args: unknown[]) => mockExchangeCodeForSession(...args),
      verifyOtp: (...args: unknown[]) => mockVerifyOtp(...args),
      setSession: (...args: unknown[]) => mockSetSession(...args),
      signOut: (...args: unknown[]) => mockSignOut(...args),
    },
  },
}))

vi.mock('../../../ui/confirmStore', () => ({
  confirmDialog: (...args: unknown[]) => mockConfirmDialog(...args),
}))

vi.mock('../stores/authStore', () => ({
  useAuthStore: {
    getState: () => ({
      session: mockStoreState.session,
      ensureLocalUser: mockEnsureLocalUser,
    }),
    setState: vi.fn((partial: Record<string, unknown>) => {
      if ('session' in partial) {
        mockStoreState.session = partial['session']
      }
    }),
  },
  setSuppressAutoLogin: (...args: unknown[]) => mockSetSuppressAutoLogin(...args),
  hasLocalOwner: (...args: unknown[]) => mockHasLocalOwner(...args),
}))

vi.mock('../lib/welcomeEmail', () => ({
  maybeSendWelcomeEmail: (...args: unknown[]) => mockMaybeSendWelcomeEmail(...args),
}))

import AuthCallbackScreen from '../screens/AuthCallbackScreen'

function LocationProbe() {
  const loc = useLocation()
  return <div data-testid="location-probe">{loc.pathname}</div>
}

describe('AuthCallbackScreen account-switch ordering & manual PKCE exchange', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mockStoreState.session = {
      access_token: 'prev-at',
      refresh_token: 'prev-rt',
      user: { id: 'owner-user', email: 'owner@example.com' },
    }
    mockSetSession.mockResolvedValue({ data: { session: null }, error: null })
    mockSignOut.mockResolvedValue({ error: null })
    mockMaybeSendWelcomeEmail.mockResolvedValue(undefined)
    mockConfirmDialog.mockResolvedValue(true)
    mockHasLocalOwner.mockResolvedValue(true)
  })

  afterEach(() => {
    window.history.replaceState(null, '', '/')
  })

  it('captures prevSession from supabase.auth.getSession() before manual exchangeCodeForSession and restores it on cancel', async () => {
    // Simulate a fresh page reload where Zustand store has not hydrated session yet,
    // while Supabase localStorage still holds owner-user's session (detectSessionInUrl: false).
    mockStoreState.session = null
    const storedPrev = {
      access_token: 'stored-owner-at',
      refresh_token: 'stored-owner-rt',
      user: { id: 'owner-user', email: 'owner@example.com' },
    }
    mockGetSession.mockResolvedValueOnce({ data: { session: storedPrev } })
    mockExchangeCodeForSession.mockResolvedValueOnce({
      data: { session: { user: { id: 'other-user', email: 'other@example.com' } } },
      error: null,
    })
    mockEnsureLocalUser.mockResolvedValue('cancelled')

    window.history.replaceState(null, '', '/auth/callback?code=pkce-other')

    render(
      <MemoryRouter initialEntries={['/auth/callback?code=pkce-other']}>
        <LocationProbe />
        <Routes>
          <Route path="/auth/callback" element={<AuthCallbackScreen />} />
          <Route path="/" element={<div>HOME</div>} />
        </Routes>
      </MemoryRouter>,
    )

    expect(await screen.findByText(/cancelled/i)).toBeInTheDocument()
    expect(mockExchangeCodeForSession).toHaveBeenCalledWith('pkce-other')
    expect(mockSetSession).toHaveBeenCalledWith({
      access_token: 'stored-owner-at',
      refresh_token: 'stored-owner-rt',
    })
    expect(mockStoreState.session).toEqual(storedPrev)
  })

  it('blocks recovery redirect and restores previous session when unsynced changes exist', async () => {
    window.history.replaceState(null, '', '/auth/callback?code=pkce-other&type=recovery')
    const storedPrev = {
      access_token: 'prev-at',
      refresh_token: 'prev-rt',
      user: { id: 'owner-user', email: 'owner@example.com' },
    }
    mockGetSession.mockResolvedValueOnce({ data: { session: storedPrev } })
    mockExchangeCodeForSession.mockResolvedValueOnce({
      data: { session: { user: { id: 'other-user', email: 'other@example.com' } } },
      error: null,
    })
    mockEnsureLocalUser.mockResolvedValue('blocked_unsynced')

    render(
      <MemoryRouter initialEntries={['/auth/callback?code=pkce-other&type=recovery']}>
        <LocationProbe />
        <Routes>
          <Route path="/auth/callback" element={<AuthCallbackScreen />} />
          <Route path="/auth/update-password" element={<div>UPDATE_PASSWORD</div>} />
        </Routes>
      </MemoryRouter>,
    )

    expect(await screen.findByText(/unsynced local changes/i)).toBeInTheDocument()
    expect(mockEnsureLocalUser).toHaveBeenCalledWith('other-user', { promptBeforeSwitch: true })
    expect(mockSetSession).toHaveBeenCalledWith({
      access_token: 'prev-at',
      refresh_token: 'prev-rt',
    })
    expect(screen.queryByText('UPDATE_PASSWORD')).toBeNull()
    expect(mockSetSuppressAutoLogin).toHaveBeenCalledWith(true)
    expect(mockSetSuppressAutoLogin).toHaveBeenCalledWith(false)
  })

  it('blocks recovery redirect and restores previous session when user cancels', async () => {
    window.history.replaceState(null, '', '/auth/callback?code=pkce-other&type=recovery')
    const storedPrev = {
      access_token: 'prev-at',
      refresh_token: 'prev-rt',
      user: { id: 'owner-user', email: 'owner@example.com' },
    }
    mockGetSession.mockResolvedValueOnce({ data: { session: storedPrev } })
    mockExchangeCodeForSession.mockResolvedValueOnce({
      data: { session: { user: { id: 'other-user', email: 'other@example.com' } } },
      error: null,
    })
    mockEnsureLocalUser.mockResolvedValue('cancelled')

    render(
      <MemoryRouter initialEntries={['/auth/callback?code=pkce-other&type=recovery']}>
        <LocationProbe />
        <Routes>
          <Route path="/auth/callback" element={<AuthCallbackScreen />} />
          <Route path="/auth/update-password" element={<div>UPDATE_PASSWORD</div>} />
        </Routes>
      </MemoryRouter>,
    )

    expect(await screen.findByText(/cancelled/i)).toBeInTheDocument()
    expect(mockSetSession).toHaveBeenCalledWith({
      access_token: 'prev-at',
      refresh_token: 'prev-rt',
    })
    expect(screen.queryByText('UPDATE_PASSWORD')).toBeNull()
  })

  it('allows same-account recovery to navigate to /auth/update-password', async () => {
    window.history.replaceState(null, '', '/auth/callback?code=pkce-same&type=recovery')
    const storedPrev = {
      access_token: 'prev-at',
      refresh_token: 'prev-rt',
      user: { id: 'owner-user', email: 'owner@example.com' },
    }
    mockGetSession.mockResolvedValueOnce({ data: { session: storedPrev } })
    mockExchangeCodeForSession.mockResolvedValueOnce({
      data: { session: { user: { id: 'owner-user', email: 'owner@example.com' } } },
      error: null,
    })
    mockEnsureLocalUser.mockResolvedValue('same_user')

    render(
      <MemoryRouter initialEntries={['/auth/callback?code=pkce-same&type=recovery']}>
        <LocationProbe />
        <Routes>
          <Route path="/auth/callback" element={<AuthCallbackScreen />} />
          <Route path="/auth/update-password" element={<div>UPDATE_PASSWORD</div>} />
        </Routes>
      </MemoryRouter>,
    )

    await waitFor(() => expect(screen.getByText('UPDATE_PASSWORD')).toBeInTheDocument())
    expect(mockEnsureLocalUser).toHaveBeenCalledWith('owner-user', { promptBeforeSwitch: true })
  })

  it('prompts "Sign in as <email>?" on empty device for token_hash recovery and signs out on cancel', async () => {
    mockStoreState.session = null
    mockHasLocalOwner.mockResolvedValue(false)
    mockGetSession.mockResolvedValue({ data: { session: null } })
    mockVerifyOtp.mockResolvedValue({
      data: { session: { user: { id: 'new-user', email: 'stranger@example.com' } } },
      error: null,
    })
    mockConfirmDialog.mockResolvedValueOnce(false)

    window.history.replaceState(null, '', '/auth/callback?token_hash=th-rec&type=recovery')

    render(
      <MemoryRouter initialEntries={['/auth/callback?token_hash=th-rec&type=recovery']}>
        <LocationProbe />
        <Routes>
          <Route path="/auth/callback" element={<AuthCallbackScreen />} />
          <Route path="/auth/update-password" element={<div>UPDATE_PASSWORD</div>} />
        </Routes>
      </MemoryRouter>,
    )

    expect(await screen.findByText(/cancelled/i)).toBeInTheDocument()
    expect(mockConfirmDialog).toHaveBeenCalledWith(
      expect.objectContaining({
        message: expect.stringContaining('stranger@example.com'),
      }),
    )
    expect(mockSignOut).toHaveBeenCalledWith({ scope: 'local' })
    expect(mockEnsureLocalUser).not.toHaveBeenCalled()
    expect(screen.queryByText('UPDATE_PASSWORD')).toBeNull()
  })
})
