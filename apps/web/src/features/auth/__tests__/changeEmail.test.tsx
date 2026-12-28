import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { render, waitFor, cleanup } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import React from 'react'

const mockSignInWithPassword = vi.fn()
const mockUpdateUser = vi.fn()
const mockRpc = vi.fn()
const mockGetSession = vi.fn()
const mockExchangeCodeForSession = vi.fn()
const mockVerifyOtp = vi.fn()
const mockSetSession = vi.fn()
const mockRefreshSession = vi.fn()
const mockSignOut = vi.fn()

vi.mock('../../../pwa/register', () => ({
  registerSW: () => {},
  applyUpdate: async () => {},
  registerPeriodicSync: async () => {},
  initPWA: () => {},
  applyServiceWorkerUpdate: async () => {},
}))

vi.mock('../../../lib/supabase', () => ({
  supabase: {
    auth: {
      signInWithPassword: mockSignInWithPassword,
      updateUser: mockUpdateUser,
      getSession: mockGetSession,
      exchangeCodeForSession: mockExchangeCodeForSession,
      verifyOtp: mockVerifyOtp,
      setSession: mockSetSession,
      refreshSession: mockRefreshSession,
      signOut: mockSignOut,
    },
    rpc: mockRpc,
  },
}))

import '../../../i18n/i18n'
import {
  getEmailChangeRedirectUrl,
  isChangeEmailEnabled,
  requestEmailChange,
  userHasEmailPassword,
} from '../lib/changeEmail'
import { useAuthStore } from '../stores/authStore'
import AuthCallbackScreen from '../screens/AuthCallbackScreen'
import { buildHookEmailPlan } from '../../../../../../supabase/functions/auth-email-hook/emailChange'

describe('feat/change-email: hook routing, service guards, and callback protection', () => {
  const prevUrl = window.location.href

  beforeEach(() => {
    vi.clearAllMocks()
    vi.unstubAllEnvs()
    Object.defineProperty(navigator, 'onLine', { configurable: true, value: true })
    mockSetSession.mockResolvedValue({ data: {}, error: null })
    mockRefreshSession.mockResolvedValue({ data: {}, error: null })
    mockSignOut.mockResolvedValue({ error: null })
  })

  afterEach(() => {
    cleanup()
    vi.unstubAllEnvs()
    history.replaceState(null, '', prevUrl.replace(window.location.origin, '') || '/')
  })

  it('defaults VITE_ENABLE_CHANGE_EMAIL to OFF', () => {
    expect(isChangeEmailEnabled()).toBe(false)
    vi.stubEnv('VITE_ENABLE_CHANGE_EMAIL', 'true')
    expect(isChangeEmailEnabled()).toBe(true)
  })

  it('validates email_changed_notification and inverted email_change token mapping', () => {
    const notice = buildHookEmailPlan({
      user: { email: 'new@example.com' },
      email_data: {
        email_action_type: 'email_changed_notification',
        old_email: 'old@example.com',
      },
    })
    expect(notice).toEqual({
      ok: true,
      emails: [
        {
          kind: 'email_changed_notification',
          toEmail: 'old@example.com',
          newEmail: 'new@example.com',
          subject: 'Your Sanchay email address was changed',
        },
      ],
    })

    const dual = buildHookEmailPlan({
      user: { email: 'old@example.com', email_new: 'next@example.com' },
      email_data: {
        email_action_type: 'email_change',
        token: '111111',
        token_new: '222222',
        token_hash: 'hash_new',
        token_hash_new: 'hash_current',
      },
    })
    expect(dual.ok).toBe(true)
    if (dual.ok) {
      expect(dual.emails).toHaveLength(2)
      expect(dual.emails[0]).toMatchObject({
        toEmail: 'old@example.com',
        token: '111111',
        tokenHash: 'hash_current',
      })
      expect(dual.emails[1]).toMatchObject({
        toEmail: 'next@example.com',
        token: '222222',
        tokenHash: 'hash_new',
      })
    }
  })

  it('requires flag, password provider, password re-entry, passes emailRedirectTo, and parses cooldown', async () => {
    const emailUser = {
      id: 'u-1',
      email: 'alice@example.com',
      app_metadata: { providers: ['email'] },
      identities: [{ provider: 'email' }],
    } as never
    const oauthUser = {
      id: 'u-2',
      email: 'oauth@example.com',
      app_metadata: { providers: ['google'] },
      identities: [{ provider: 'google' }],
    } as never

    expect(userHasEmailPassword(emailUser)).toBe(true)
    expect(userHasEmailPassword(oauthUser)).toBe(false)

    // Flag off -> disabled
    expect(
      await requestEmailChange({ user: emailUser, newEmail: 'b@example.com', currentPassword: 'pw' }),
    ).toEqual({ ok: false, error: 'disabled' })

    vi.stubEnv('VITE_ENABLE_CHANGE_EMAIL', 'true')

    // Passwordless account rejected
    expect(
      await requestEmailChange({ user: oauthUser, newEmail: 'b@example.com', currentPassword: 'pw' }),
    ).toEqual({ ok: false, error: 'no_password' })

    // Cooldown surfaced clearly when trigger refuses the REQUEST
    mockSignInWithPassword.mockResolvedValueOnce({ data: {}, error: null })
    mockUpdateUser.mockResolvedValueOnce({
      data: {},
      error: { message: 'email_change_limit: Email address can only be changed once every 365 days. Next eligible date: 2027-12-29' },
    })
    const blocked = await requestEmailChange({
      user: emailUser,
      newEmail: 'new@example.com',
      currentPassword: 'correct-password',
    })
    expect(blocked).toMatchObject({ ok: false, error: 'cooldown', nextEligibleAt: '2027-12-29' })
    expect(mockUpdateUser).toHaveBeenCalledWith(
      { email: 'new@example.com' },
      { emailRedirectTo: getEmailChangeRedirectUrl() },
    )
  })

  it('shows pending and expired states on AuthCallbackScreen for email_change', async () => {
    history.replaceState(
      null,
      '',
      '/auth/callback?message=Confirmation+link+accepted.+Please+proceed+to+confirm+link+sent+to+the+other+email',
    )
    const pendingView = render(
      <MemoryRouter>
        <AuthCallbackScreen />
      </MemoryRouter>,
    )
    await waitFor(() => {
      expect(pendingView.container.textContent).toMatch(/First email confirmed/i)
    })
    pendingView.unmount()

    history.replaceState(
      null,
      '',
      '/auth/callback?type=email_change&error_code=otp_expired&error_description=Email+link+is+invalid+or+has+expired',
    )
    const expiredView = render(
      <MemoryRouter>
        <AuthCallbackScreen />
      </MemoryRouter>,
    )
    await waitFor(() => {
      expect(expiredView.container.textContent).toMatch(/Link expired/i)
    })
  })

  it('blocks switching accounts when an email_change link targets a DIFFERENT signed-in account with unsynced data', async () => {
    const prevSession = {
      access_token: 'prev-tok',
      refresh_token: 'prev-ref',
      user: { id: 'user-a', email: 'a@example.com' },
    }
    const targetSession = {
      access_token: 'target-tok',
      refresh_token: 'target-ref',
      user: { id: 'user-b', email: 'b-new@example.com' },
    }
    useAuthStore.setState({ session: prevSession as never })
    const ensureSpy = vi
      .spyOn(useAuthStore.getState(), 'ensureLocalUser')
      .mockResolvedValueOnce('blocked_unsynced')

    mockGetSession.mockResolvedValueOnce({ data: { session: prevSession } })
    mockExchangeCodeForSession.mockResolvedValueOnce({
      data: { session: targetSession },
      error: null,
    })

    history.replaceState(null, '', '/auth/callback?type=email_change&code=pkce-code-123')
    const view = render(
      <MemoryRouter>
        <AuthCallbackScreen />
      </MemoryRouter>,
    )

    await waitFor(() => {
      expect(view.container.textContent).toMatch(/unsynced local changes/i)
    })
    expect(ensureSpy).toHaveBeenCalledWith('user-b', { promptBeforeSwitch: true })
    expect(mockSetSession).toHaveBeenCalledWith({
      access_token: 'prev-tok',
      refresh_token: 'prev-ref',
    })
    expect(useAuthStore.getState().session?.user?.id).toBe('user-a')
  })
})
