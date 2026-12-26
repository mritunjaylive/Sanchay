import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom'

const mockGetSession = vi.fn()
const mockSetSession = vi.fn()
const mockSignOut = vi.fn()
const mockEnsureLocalUser = vi.fn()
const mockSetSuppressAutoLogin = vi.fn()
const mockMaybeSendWelcomeEmail = vi.fn()

vi.mock('../../../pwa/register', () => ({
  registerPeriodicSync: async () => {},
  initPWA: () => {},
  applyServiceWorkerUpdate: async () => {},
}))

vi.mock('../../../lib/supabase', () => ({
  supabase: {
    auth: {
      getSession: (...args: unknown[]) => mockGetSession(...args),
      setSession: (...args: unknown[]) => mockSetSession(...args),
      signOut: (...args: unknown[]) => mockSignOut(...args),
    },
  },
}))

vi.mock('../stores/authStore', () => ({
  useAuthStore: {
    getState: () => ({
      session: {
        access_token: 'prev-at',
        refresh_token: 'prev-rt',
        user: { id: 'owner-user' },
      },
      ensureLocalUser: mockEnsureLocalUser,
    }),
    setState: vi.fn(),
  },
  setSuppressAutoLogin: (...args: unknown[]) => mockSetSuppressAutoLogin(...args),
}))

vi.mock('../lib/welcomeEmail', () => ({
  maybeSendWelcomeEmail: (...args: unknown[]) => mockMaybeSendWelcomeEmail(...args),
}))

import AuthCallbackScreen from '../screens/AuthCallbackScreen'

function LocationProbe() {
  const loc = useLocation()
  return <div data-testid="location-probe">{loc.pathname}</div>
}

describe('AuthCallbackScreen account-switch ordering', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mockSetSession.mockResolvedValue({ data: { session: null }, error: null })
    mockSignOut.mockResolvedValue({ error: null })
    mockMaybeSendWelcomeEmail.mockResolvedValue(undefined)
  })

  afterEach(() => {
    window.history.replaceState(null, '', '/')
  })

  it('blocks recovery redirect and restores previous session when unsynced changes exist', async () => {
    window.history.replaceState(null, '', '/auth/callback?code=pkce-other&type=recovery')
    mockGetSession.mockResolvedValue({
      data: { session: { user: { id: 'other-user' } } },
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
    mockGetSession.mockResolvedValue({
      data: { session: { user: { id: 'other-user' } } },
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
    mockGetSession.mockResolvedValue({
      data: { session: { user: { id: 'owner-user' } } },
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
})
