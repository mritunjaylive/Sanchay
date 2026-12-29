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
const mockIsNativePlatform = vi.fn(() => false)

vi.mock('../../../lib/platform', async () => {
  const actual = await vi.importActual<typeof import('../../../lib/platform')>('../../../lib/platform')
  return {
    ...actual,
    isNativePlatform: () => mockIsNativePlatform(),
  }
})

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
import {
  buildHookEmailPlan,
  checkEmailChangeAllowed,
} from '../../../../../../supabase/functions/auth-email-hook/emailChange'

describe('feat/change-email: hook routing, service guards, and callback protection', () => {
  const prevUrl = window.location.href

  beforeEach(() => {
    vi.clearAllMocks()
    vi.unstubAllEnvs()
    vi.stubEnv('VITE_ENABLE_CHANGE_EMAIL', 'false')
    Object.defineProperty(navigator, 'onLine', { configurable: true, value: true })
    mockSetSession.mockResolvedValue({ data: {}, error: null })
    mockRefreshSession.mockResolvedValue({ data: {}, error: null })
    mockSignOut.mockResolvedValue({ error: null })
    mockRpc.mockResolvedValue({
      data: { eligible: true, lastChangedAt: null, nextEligibleAt: null, hasOverride: false },
      error: null,
    })
    mockIsNativePlatform.mockReturnValue(false)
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

  it('uses a web callback URL (never sanchay://) when requested from Android', () => {
    mockIsNativePlatform.mockReturnValue(true)
    expect(getEmailChangeRedirectUrl()).toBe(
      'https://sanchay.mritunjaylive.in/auth/callback?type=email_change',
    )
    vi.stubEnv('VITE_APP_URL', 'https://staging.sanchay.example/')
    expect(getEmailChangeRedirectUrl()).toBe(
      'https://staging.sanchay.example/auth/callback?type=email_change',
    )
  })

  it('surfaces the real cooldown date even when Supabase Auth masks the trigger error', async () => {
    vi.stubEnv('VITE_ENABLE_CHANGE_EMAIL', 'true')
    const emailUser = {
      id: 'u-1',
      email: 'alice@example.com',
      app_metadata: { providers: ['email'] },
      identities: [{ provider: 'email' }],
    } as never

    // 1. Pre-check returns exact date before calling updateUser
    mockSignInWithPassword.mockResolvedValueOnce({ data: {}, error: null })
    mockRpc.mockResolvedValueOnce({
      data: {
        eligible: false,
        lastChangedAt: '2026-12-29T00:00:00.000Z',
        nextEligibleAt: '2027-12-29T00:00:00.000Z',
        hasOverride: false,
      },
      error: null,
    })
    const preBlocked = await requestEmailChange({
      user: emailUser,
      newEmail: 'new@example.com',
      currentPassword: 'correct-password',
    })
    expect(preBlocked).toEqual({
      ok: false,
      error: 'cooldown',
      nextEligibleAt: '2027-12-29T00:00:00.000Z',
    })
    expect(mockUpdateUser).not.toHaveBeenCalled()

    // 2. Race where pre-check looked eligible, then GoTrue returned masked HTTP 500
    mockSignInWithPassword.mockResolvedValueOnce({ data: {}, error: null })
    mockRpc
      .mockResolvedValueOnce({
        data: { eligible: true, lastChangedAt: null, nextEligibleAt: null, hasOverride: false },
        error: null,
      })
      .mockResolvedValueOnce({
        data: {
          eligible: false,
          lastChangedAt: '2026-12-29T00:00:00.000Z',
          nextEligibleAt: '2027-12-29T00:00:00.000Z',
          hasOverride: false,
        },
        error: null,
      })
    mockUpdateUser.mockResolvedValueOnce({
      data: {},
      error: { status: 500, message: 'Database error updating user' },
    })
    const masked = await requestEmailChange({
      user: emailUser,
      newEmail: 'new2@example.com',
      currentPassword: 'correct-password',
    })
    expect(masked).toMatchObject({
      ok: false,
      error: 'cooldown',
      nextEligibleAt: '2027-12-29T00:00:00.000Z',
    })
  })

  it('shows neutral cross-device message without false error or session change when PKCE verifier is missing', async () => {
    const prevSession = {
      access_token: 'other-tok',
      refresh_token: 'other-ref',
      user: { id: 'other-user', email: 'other@example.com' },
    }
    useAuthStore.setState({ session: prevSession as never })
    mockGetSession.mockResolvedValueOnce({ data: { session: prevSession } })
    mockExchangeCodeForSession.mockResolvedValueOnce({
      data: { session: null },
      error: { code: 'pkce_code_verifier_not_found', message: 'PKCE code verifier not found in storage.' },
    })

    history.replaceState(null, '', '/auth/callback?type=email_change&code=other-device-code')
    const view = render(
      <MemoryRouter>
        <AuthCallbackScreen />
      </MemoryRouter>,
    )

    await waitFor(() => {
      expect(view.getByTestId('email-change-other-device')).toBeTruthy()
    })
    expect(view.container.textContent).not.toMatch(/Sign-in failed/i)
    expect(view.getByTestId('open-sanchay-app-link').getAttribute('href')).toBe('sanchay://')
    expect(mockSetSession).not.toHaveBeenCalled()
    expect(mockSignOut).not.toHaveBeenCalled()
    expect(useAuthStore.getState().session?.user?.id).toBe('other-user')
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

  it('refuses email_change sends in auth-email-hook within 365 days without active override and fails closed', async () => {
    const blockedFetch = vi
      .fn()
      .mockResolvedValueOnce(
        new Response(JSON.stringify([{ changed_at: '2026-06-01T00:00:00.000Z' }]), { status: 200 }),
      )
      .mockResolvedValueOnce(new Response(JSON.stringify([]), { status: 200 }))

    const blocked = await checkEmailChangeAllowed({
      supabaseUrl: 'https://example.supabase.co',
      serviceRoleKey: 'svc-key',
      userId: 'user-1',
      nowMs: Date.parse('2026-12-29T00:00:00.000Z'),
      fetchImpl: blockedFetch as typeof fetch,
    })
    expect(blocked).toEqual({
      allowed: false,
      reason: 'cooldown',
      nextEligibleAt: '2027-06-01T00:00:00.000Z',
    })

    const overrideFetch = vi
      .fn()
      .mockResolvedValueOnce(
        new Response(JSON.stringify([{ changed_at: '2026-06-01T00:00:00.000Z' }]), { status: 200 }),
      )
      .mockResolvedValueOnce(new Response(JSON.stringify([{ id: 7 }]), { status: 200 }))

    const overridden = await checkEmailChangeAllowed({
      supabaseUrl: 'https://example.supabase.co',
      serviceRoleKey: 'svc-key',
      userId: 'user-1',
      nowMs: Date.parse('2026-12-29T00:00:00.000Z'),
      fetchImpl: overrideFetch as typeof fetch,
    })
    expect(overridden).toEqual({ allowed: true, overrideActive: true })

    const errFetch = vi.fn().mockResolvedValueOnce(new Response('boom', { status: 500 }))
    const failClosed = await checkEmailChangeAllowed({
      supabaseUrl: 'https://example.supabase.co',
      serviceRoleKey: 'svc-key',
      userId: 'user-1',
      fetchImpl: errFetch as typeof fetch,
    })
    expect(failClosed.allowed).toBe(false)
  })
})
