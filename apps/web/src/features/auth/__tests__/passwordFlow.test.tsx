import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { render, screen, fireEvent, waitFor } from '@testing-library/react'
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom'

const {
  mockSignInWithPassword,
  mockSignUp,
  mockSignOut,
  mockResend,
  mockGetSession,
  mockGetUser,
  mockUpdateUser,
  mockOnAuthStateChange,
  mockInvoke,
} = vi.hoisted(() => ({
  mockSignInWithPassword: vi.fn(),
  mockSignUp: vi.fn(),
  mockSignOut: vi.fn(),
  mockResend: vi.fn(),
  mockGetSession: vi.fn(),
  mockGetUser: vi.fn(),
  mockUpdateUser: vi.fn(),
  mockOnAuthStateChange: vi.fn(() => ({ data: { subscription: { unsubscribe: vi.fn() } } })),
  mockInvoke: vi.fn(),
}))

vi.mock('../../../pwa/register', () => ({
  registerPeriodicSync: async () => {},
  initPWA: () => {},
  applyServiceWorkerUpdate: async () => {},
}))

vi.mock('../../../lib/supabase', () => ({
  supabase: {
    auth: {
      signInWithPassword: mockSignInWithPassword,
      signUp: mockSignUp,
      signOut: mockSignOut,
      resend: mockResend,
      getSession: mockGetSession,
      getUser: mockGetUser,
      updateUser: mockUpdateUser,
      onAuthStateChange: mockOnAuthStateChange,
    },
    functions: {
      invoke: mockInvoke,
    },
    from: () => ({
      select: () => ({
        order: async () => ({ data: [], error: null }),
      }),
    }),
  },
}))

import 'fake-indexeddb/auto'
import { db } from '../../../db/db'
import { useAuthStore } from '../stores/authStore'
import { useConfirmStore } from '../../../ui/confirmStore'
import { useSyncStore } from '../../sync/stores/syncStore'
import UpdatePasswordScreen from '../screens/UpdatePasswordScreen'
import AuthCallbackScreen from '../screens/AuthCallbackScreen'
import VerifyEmailScreen from '../screens/VerifyEmailScreen'
import SignUpScreen from '../screens/SignUpScreen'
import SignInScreen from '../screens/SignInScreen'
import SettingsScreen from '../../settings/screens/SettingsScreen'
import { ChangePasswordModal } from '../components/ChangePasswordModal'
import { extractUserFullName } from '../lib/userDisplayName'
import {
  maybeSendWelcomeEmail,
  __resetWelcomeEmailDispatchForTests,
} from '../lib/welcomeEmail'
import { readFileSync } from 'node:fs'
import path from 'node:path'
import {
  buildVerificationEmailHtml,
  buildWelcomeEmailHtml,
} from '../../../../../../supabase/functions/_shared/emailTemplates'
import { sendBrevoEmail } from '../../../../../../supabase/functions/_shared/brevo'

function LocationProbe() {
  const loc = useLocation()
  return <div data-testid="location-probe">{loc.pathname + loc.search}</div>
}

describe('Password reset & in-app password change flows', () => {
  const originalOnLine = navigator.onLine

  beforeEach(() => {
    vi.clearAllMocks()
    __resetWelcomeEmailDispatchForTests()
    mockInvoke.mockResolvedValue({ data: { ok: true }, error: null })
    mockSignOut.mockResolvedValue({ error: null })
    mockResend.mockResolvedValue({ error: null })
    mockGetUser.mockResolvedValue({
      data: { user: { id: 'user-1', email: 'test@example.com' } },
      error: null,
    })
    mockOnAuthStateChange.mockReturnValue({
      data: { subscription: { unsubscribe: vi.fn() } },
    })
    localStorage.clear()
    Object.defineProperty(navigator, 'onLine', { value: true, configurable: true })
    useAuthStore.setState({
      session: {
        user: {
          id: 'user-1',
          email: 'test@example.com',
          app_metadata: { providers: ['email'] },
          identities: [{ provider: 'email' }],
        },
      } as never,
      isLoading: false,
      error: null,
    })
  })

  afterEach(() => {
    Object.defineProperty(navigator, 'onLine', { value: originalOnLine, configurable: true })
  })

  describe('UpdatePasswordScreen', () => {
    it('shows recovery error and link to reset-password when session is missing', () => {
      useAuthStore.setState({ session: null, isLoading: false })

      render(
        <MemoryRouter initialEntries={['/auth/update-password']}>
          <UpdatePasswordScreen />
        </MemoryRouter>,
      )

      expect(screen.getByRole('alert')).toHaveTextContent(/invalid or has expired/i)
      const resetLink = screen.getByRole('link', { name: /request a new reset link/i })
      expect(resetLink).toHaveAttribute('href', '/auth/reset-password')
    })

    it('validates minimum length and password mismatch before submitting', async () => {
      const updateSpy = vi.fn().mockResolvedValue({ error: null })
      useAuthStore.setState({ updatePassword: updateSpy })

      render(
        <MemoryRouter initialEntries={['/auth/update-password']}>
          <UpdatePasswordScreen />
        </MemoryRouter>,
      )

      const newInput = screen.getByLabelText(/^new password$/i)
      const confirmInput = screen.getByLabelText(/^confirm new password$/i)
      const submitBtn = screen.getByRole('button', { name: /update password/i })

      // Min length check (< 10 chars)
      fireEvent.change(newInput, { target: { value: 'short' } })
      fireEvent.change(confirmInput, { target: { value: 'short' } })
      fireEvent.click(submitBtn)

      expect(await screen.findByRole('alert')).toHaveTextContent(
        /password must be at least 10 characters/i,
      )
      expect(updateSpy).not.toHaveBeenCalled()

      // Mismatch check
      fireEvent.change(newInput, { target: { value: 'StrongPass123' } })
      fireEvent.change(confirmInput, { target: { value: 'DifferentPass123' } })
      fireEvent.click(submitBtn)

      expect((await screen.findAllByText(/passwords do not match/i)).length).toBeGreaterThanOrEqual(1)
      expect(updateSpy).not.toHaveBeenCalled()
    })

    it('calls updatePassword and redirects to / on success', async () => {
      const updateSpy = vi.fn().mockResolvedValue({ error: null })
      useAuthStore.setState({ updatePassword: updateSpy })

      render(
        <MemoryRouter initialEntries={['/auth/update-password']}>
          <LocationProbe />
          <Routes>
            <Route path="/auth/update-password" element={<UpdatePasswordScreen />} />
            <Route path="/" element={<div>Home Destination</div>} />
          </Routes>
        </MemoryRouter>,
      )

      fireEvent.change(screen.getByLabelText(/^new password$/i), {
        target: { value: 'NewSecretPass99' },
      })
      fireEvent.change(screen.getByLabelText(/^confirm new password$/i), {
        target: { value: 'NewSecretPass99' },
      })
      fireEvent.click(screen.getByRole('button', { name: /update password/i }))

      await waitFor(() => {
        expect(updateSpy).toHaveBeenCalledWith('NewSecretPass99')
        expect(screen.getByTestId('location-probe').textContent).toBe('/')
      })
    })
  })

  describe('ChangePasswordModal', () => {
    it('verifies current password before updating and rejects incorrect current password', async () => {
      const updateSpy = vi.fn().mockResolvedValue({ error: null })
      useAuthStore.setState({ updatePassword: updateSpy })

      const onClose = vi.fn()
      render(<ChangePasswordModal isOpen={true} onClose={onClose} />)

      const currentInput = screen.getByLabelText(/^current password$/i)
      const newInput = screen.getByLabelText(/^new password$/i)
      const confirmInput = screen.getByLabelText(/^confirm new password$/i)
      const submitBtn = screen.getByRole('button', { name: /change password/i })

      // Wrong current password
      mockSignInWithPassword.mockResolvedValueOnce({
        data: { user: null, session: null },
        error: { message: 'Invalid login credentials' },
      })
      fireEvent.change(currentInput, { target: { value: 'WrongOldPass' } })
      fireEvent.change(newInput, { target: { value: 'UpdatedPass123' } })
      fireEvent.change(confirmInput, { target: { value: 'UpdatedPass123' } })
      fireEvent.click(submitBtn)

      expect(await screen.findByText(/current password is incorrect/i)).toBeInTheDocument()
      expect(mockSignInWithPassword).toHaveBeenCalledWith({
        email: 'test@example.com',
        password: 'WrongOldPass',
      })
      expect(updateSpy).not.toHaveBeenCalled()
      expect(onClose).not.toHaveBeenCalled()

      // Correct current password
      mockSignInWithPassword.mockResolvedValueOnce({
        data: { user: { id: 'user-1' }, session: {} },
        error: null,
      })
      fireEvent.change(currentInput, { target: { value: 'CorrectOldPass' } })
      fireEvent.click(submitBtn)

      await waitFor(() => {
        expect(mockSignInWithPassword).toHaveBeenLastCalledWith({
          email: 'test@example.com',
          password: 'CorrectOldPass',
        })
        expect(updateSpy).toHaveBeenCalledWith('UpdatedPass123')
        expect(onClose).toHaveBeenCalledTimes(1)
      })
    })

    it('hides current password and uses Set Password flow for OAuth-only users', async () => {
      const updateSpy = vi.fn().mockResolvedValue({ error: null })
      useAuthStore.setState({
        session: {
          user: {
            id: 'oauth-user-1',
            email: 'oauth@example.com',
            app_metadata: { providers: ['google'] },
            identities: [{ provider: 'google' }],
          },
        } as never,
        updatePassword: updateSpy,
      })

      const onClose = vi.fn()
      render(<ChangePasswordModal isOpen={true} onClose={onClose} />)

      expect(screen.queryByLabelText(/^current password$/i)).not.toBeInTheDocument()
      expect(screen.getByRole('heading', { name: /set password/i })).toBeInTheDocument()

      fireEvent.change(screen.getByLabelText(/^new password$/i), {
        target: { value: 'OAuthNewPass123' },
      })
      fireEvent.change(screen.getByLabelText(/^confirm new password$/i), {
        target: { value: 'OAuthNewPass123' },
      })
      fireEvent.click(screen.getByRole('button', { name: /set password/i }))

      await waitFor(() => {
        expect(mockSignInWithPassword).not.toHaveBeenCalled()
        expect(updateSpy).toHaveBeenCalledWith('OAuthNewPass123')
        expect(onClose).toHaveBeenCalledTimes(1)
      })
    })

    it('shows offline notice and disables submission when offline', () => {
      Object.defineProperty(navigator, 'onLine', { value: false, configurable: true })

      render(<ChangePasswordModal isOpen={true} onClose={vi.fn()} />)

      expect(
        screen.getByText(/you need an internet connection to update your password/i),
      ).toBeInTheDocument()
      expect(screen.getByRole('button', { name: /change password/i })).toBeDisabled()
    })
  })

  describe('AuthCallbackScreen recovery redirect', () => {
    it('routes ?type=recovery callbacks to /auth/update-password', async () => {
      mockGetSession.mockResolvedValue({
        data: { session: { user: { id: 'user-1' } } },
        error: null,
      })

      window.history.pushState(null, '', '/auth/callback?type=recovery')

      render(
        <MemoryRouter initialEntries={['/auth/callback?type=recovery']}>
          <LocationProbe />
          <Routes>
            <Route path="/auth/callback" element={<AuthCallbackScreen />} />
            <Route path="/auth/update-password" element={<div>Update Password Page</div>} />
            <Route path="/" element={<div>Home Page</div>} />
          </Routes>
        </MemoryRouter>,
      )

      await waitFor(() => {
        expect(screen.getByTestId('location-probe').textContent).toBe('/auth/update-password')
      })
    })
  })

  describe('Verification & Welcome Email flows', () => {
    it('formats verification and welcome HTML emails with Sanchay name, logo, and verification link', () => {
      const verifyHtml = buildVerificationEmailHtml({
        confirmationUrl: 'https://auth.example.com/verify?token=abc',
        siteUrl: 'https://sanchay.app/',
        displayName: 'Aarav',
      })
      const hasNonAscii = (text: string) => [...text].some((ch) => ch.charCodeAt(0) > 127)

      expect(verifyHtml).toContain('Sanchay (&#2360;&#2306;&#2330;&#2351;)')
      expect(verifyHtml).toContain('&mdash;')
      expect(verifyHtml).toContain('https://sanchay.app/icons/icon-192.png')
      expect(verifyHtml).toContain('alt="Sanchay Logo"')
      expect(verifyHtml).toContain('https://auth.example.com/verify?token=abc')
      expect(verifyHtml).toContain('Verify Email Address')
      expect(hasNonAscii(verifyHtml)).toBe(false)

      const welcomeHtml = buildWelcomeEmailHtml({
        appUrl: 'https://sanchay.app',
        siteUrl: 'https://sanchay.app',
        displayName: 'Aarav',
      })
      expect(welcomeHtml).toContain('Sanchay (&#2360;&#2306;&#2330;&#2351;)')
      expect(welcomeHtml).toContain('https://sanchay.app/icons/icon-192.png')
      expect(welcomeHtml).toContain('alt="Sanchay Logo"')
      expect(welcomeHtml).toContain('Welcome to Sanchay!')
      expect(hasNonAscii(welcomeHtml)).toBe(false)

      const templatesDir = path.resolve(process.cwd(), '../../supabase/templates')
      const confirmTpl = readFileSync(path.join(templatesDir, 'confirm-signup.html'), 'utf8')
      expect(confirmTpl).toContain('Sanchay (&#2360;&#2306;&#2330;&#2351;)')
      expect(confirmTpl).toContain('{{ .SiteURL }}/icons/icon-192.png')
      expect(confirmTpl).toContain('{{ .ConfirmationURL }}')
      expect(confirmTpl).toContain('Hello{{ if .Data.full_name }} {{ .Data.full_name }}{{ end }},')
      expect(hasNonAscii(confirmTpl)).toBe(false)

      const welcomeTpl = readFileSync(path.join(templatesDir, 'welcome.html'), 'utf8')
      expect(welcomeTpl).toContain('Sanchay (&#2360;&#2306;&#2330;&#2351;)')
      expect(welcomeTpl).toContain('{{ .SiteURL }}/icons/icon-192.png')
      expect(hasNonAscii(welcomeTpl)).toBe(false)
    })

    it('triggers send-welcome-email once after verified account confirmation and skips unverified/older users', async () => {
      const unverified = {
        user: { id: 'u-unverified', email: 'a@b.com', email_confirmed_at: null },
      }
      expect(await maybeSendWelcomeEmail({ functions: { invoke: mockInvoke } } as never, unverified as never)).toBe(false)
      expect(mockInvoke).not.toHaveBeenCalled()

      const staleUser = {
        user: {
          id: 'u-old',
          email: 'old@b.com',
          email_confirmed_at: '2026-01-01T00:00:00Z',
          created_at: '2026-01-01T00:00:00Z',
        },
      }
      expect(await maybeSendWelcomeEmail({ functions: { invoke: mockInvoke } } as never, staleUser as never)).toBe(false)
      expect(mockInvoke).not.toHaveBeenCalled()

      const freshUser = {
        user: {
          id: 'u-new',
          email: 'new@b.com',
          email_confirmed_at: new Date().toISOString(),
          created_at: new Date().toISOString(),
          user_metadata: {},
        },
      }
      expect(await maybeSendWelcomeEmail({ functions: { invoke: mockInvoke } } as never, freshUser as never)).toBe(true)
      expect(await maybeSendWelcomeEmail({ functions: { invoke: mockInvoke } } as never, freshUser as never)).toBe(false)
      expect(mockInvoke).toHaveBeenCalledTimes(1)
      expect(mockInvoke).toHaveBeenCalledWith('send-welcome-email', {
        body: { origin: window.location.origin },
      })
    })

    it('VerifyEmailScreen verifies callback token, dispatches welcome email, signs out, and redirects to Sign In', async () => {
      mockGetSession.mockResolvedValue({
        data: {
          session: {
            user: {
              id: 'u-verify-1',
              email: 'verified@example.com',
              email_confirmed_at: '2026-01-01T00:00:00Z',
              created_at: '2026-01-01T00:00:00Z',
              user_metadata: { full_name: 'Aarav' },
            },
          },
        },
        error: null,
      })

      window.history.pushState(null, '', '/auth/verify-email?code=pkce-tok&type=signup')

      render(
        <MemoryRouter initialEntries={['/auth/verify-email']}>
          <LocationProbe />
          <Routes>
            <Route path="/auth/verify-email" element={<VerifyEmailScreen />} />
            <Route path="/auth/sign-in" element={<SignInScreen />} />
          </Routes>
        </MemoryRouter>,
      )

      expect(await screen.findByText(/email verified! please sign in with your password\./i)).toBeInTheDocument()
      expect(screen.getByTestId('location-probe').textContent).toBe('/auth/sign-in')
      expect(mockInvoke).toHaveBeenCalledWith('send-welcome-email', {
        body: { origin: window.location.origin },
      })
      expect(mockSignOut).toHaveBeenCalledTimes(1)
    })

    it('persists full_name/name metadata on signup without auto-login and requires verification before sign-in', async () => {
      mockSignUp.mockResolvedValue({
        data: {
          user: { id: 'u-new-1' },
          session: { access_token: 'unexpected-session', user: { id: 'u-new-1' } },
        },
        error: null,
      })

      render(
        <MemoryRouter initialEntries={['/auth/sign-up']}>
          <LocationProbe />
          <Routes>
            <Route path="/auth/sign-up" element={<SignUpScreen />} />
            <Route path="/auth/verify-email" element={<VerifyEmailScreen />} />
            <Route path="/auth/sign-in" element={<SignInScreen />} />
          </Routes>
        </MemoryRouter>,
      )

      fireEvent.change(screen.getByLabelText(/full name/i), { target: { value: '  Aarav Sharma  ' } })
      fireEvent.change(screen.getByLabelText(/email address/i), { target: { value: 'aarav@example.com' } })
      fireEvent.change(screen.getByLabelText(/^password$/i), { target: { value: 'StrongPass123!' } })
      fireEvent.change(screen.getByLabelText(/^confirm password$/i), { target: { value: 'StrongPass123!' } })
      fireEvent.click(screen.getByRole('button', { name: /create account/i }))

      await waitFor(() => {
        expect(screen.getByTestId('location-probe').textContent).toBe('/auth/verify-email')
      })

      expect(mockSignUp).toHaveBeenCalledWith({
        email: 'aarav@example.com',
        password: 'StrongPass123!',
        options: {
          emailRedirectTo: `${window.location.origin}/auth/callback`,
          data: {
            full_name: 'Aarav Sharma',
            name: 'Aarav Sharma',
            display_name: 'Aarav Sharma',
          },
        },
      })
      expect(mockSignOut).toHaveBeenCalledTimes(1)
      expect(useAuthStore.getState().session).toBeNull()
      expect(await screen.findByText(/check your email/i)).toBeInTheDocument()
      expect(screen.getByRole('button', { name: /resend verification email/i })).toBeInTheDocument()

      expect(extractUserFullName({ user_metadata: { full_name: 'Aarav Sharma' } })).toBe('Aarav Sharma')
      expect(extractUserFullName({ user_metadata: { name: 'Fallback Name' } })).toBe('Fallback Name')
    })

    it('AuthCallbackScreen handles ?type=signup verification by sending welcome email, signing out, and showing banner on Sign In', async () => {
      mockGetSession.mockResolvedValue({
        data: {
          session: {
            user: {
              id: 'u-verify-cb',
              email: 'aarav@example.com',
              email_confirmed_at: new Date().toISOString(),
              created_at: new Date().toISOString(),
              user_metadata: { full_name: 'Aarav Sharma' },
            },
          },
        },
        error: null,
      })

      window.history.pushState(null, '', '/auth/callback?type=signup')

      render(
        <MemoryRouter initialEntries={['/auth/callback?type=signup']}>
          <LocationProbe />
          <Routes>
            <Route path="/auth/callback" element={<AuthCallbackScreen />} />
            <Route path="/auth/sign-in" element={<SignInScreen />} />
          </Routes>
        </MemoryRouter>,
      )

      expect(await screen.findByText(/email verified! please sign in with your password\./i)).toBeInTheDocument()
      expect(screen.getByTestId('location-probe').textContent).toBe('/auth/sign-in')
      expect(mockInvoke).toHaveBeenCalledWith('send-welcome-email', {
        body: { origin: window.location.origin },
      })
      expect(mockSignOut).toHaveBeenCalledTimes(1)
      expect(useAuthStore.getState().session).toBeNull()
    })

    it('blocks sign-in when email is unconfirmed and exposes Resend verification email action', async () => {
      useAuthStore.setState({ session: null })
      mockSignInWithPassword.mockResolvedValue({
        data: {
          user: { id: 'u-unverified', email: 'unverified@example.com', email_confirmed_at: null },
          session: { user: { id: 'u-unverified', email: 'unverified@example.com', email_confirmed_at: null } },
        },
        error: null,
      })

      render(
        <MemoryRouter initialEntries={['/auth/sign-in']}>
          <SignInScreen />
        </MemoryRouter>,
      )

      fireEvent.change(screen.getByLabelText(/email address/i), {
        target: { value: 'unverified@example.com' },
      })
      fireEvent.change(screen.getByLabelText(/^password$/i), {
        target: { value: 'StrongPass123!' },
      })
      fireEvent.click(screen.getByRole('button', { name: /^sign in$/i }))

      expect(await screen.findByText(/your account is not verified yet/i)).toBeInTheDocument()
      expect(mockSignOut).toHaveBeenCalledTimes(1)
      expect(useAuthStore.getState().session).toBeNull()

      const resendBtn = screen.getByRole('button', { name: /resend verification email/i })
      fireEvent.click(resendBtn)

      await waitFor(() => {
        expect(mockResend).toHaveBeenCalledWith({
          type: 'signup',
          email: 'unverified@example.com',
          options: { emailRedirectTo: `${window.location.origin}/auth/callback` },
        })
      })
      expect(await screen.findByText(/verification email resent/i)).toBeInTheDocument()
    })

    it('sendBrevoEmail posts payload to Brevo v3 transactional endpoint', async () => {
      const fetchSpy = vi
        .spyOn(globalThis, 'fetch')
        .mockResolvedValue(new Response(JSON.stringify({ messageId: 'msg-1' }), { status: 201 }))

      try {
        const res = await sendBrevoEmail({
          apiKey: 'brevo-key-123',
          fromEmail: 'noreply@sanchay.mritunjaylive.in',
          fromName: 'Sanchay',
          toEmail: 'user@example.com',
          toName: 'Aarav',
          subject: 'Welcome to Sanchay',
          html: '<p>Hello</p>',
        })

        expect(res).toEqual({ ok: true })
        expect(fetchSpy).toHaveBeenCalledTimes(1)
        const [url, init] = fetchSpy.mock.calls[0]!
        expect(url).toBe('https://api.brevo.com/v3/smtp/email')
        expect(init?.method).toBe('POST')
        expect(init?.headers).toEqual({
          'api-key': 'brevo-key-123',
          'Content-Type': 'application/json; charset=utf-8',
          Accept: 'application/json',
        })
        expect(JSON.parse(String(init?.body))).toEqual({
          sender: { name: 'Sanchay', email: 'noreply@sanchay.mritunjaylive.in' },
          to: [{ email: 'user@example.com', name: 'Aarav' }],
          subject: 'Welcome to Sanchay',
          htmlContent: '<p>Hello</p>',
        })
      } finally {
        fetchSpy.mockRestore()
      }
    })
  })

  describe('User Block, Delete, Session Validation & Self-Deletion Export', () => {
    it('blocks signup when Supabase returns empty identities (existing or banned account)', async () => {
      mockSignUp.mockResolvedValue({
        data: { user: { id: 'u-existing', identities: [] }, session: null },
        error: null,
      })

      render(
        <MemoryRouter initialEntries={['/auth/sign-up']}>
          <LocationProbe />
          <Routes>
            <Route path="/auth/sign-up" element={<SignUpScreen />} />
            <Route path="/auth/verify-email" element={<div>Verify Screen</div>} />
          </Routes>
        </MemoryRouter>,
      )

      fireEvent.change(screen.getByLabelText(/full name/i), { target: { value: 'Existing User' } })
      fireEvent.change(screen.getByLabelText(/email address/i), { target: { value: 'blocked@example.com' } })
      fireEvent.change(screen.getByLabelText(/^password$/i), { target: { value: 'StrongPass123!' } })
      fireEvent.change(screen.getByLabelText(/^confirm password$/i), { target: { value: 'StrongPass123!' } })
      fireEvent.click(screen.getByRole('button', { name: /create account/i }))

      expect(await screen.findByText(/already exists or cannot be registered/i)).toBeInTheDocument()
      expect(screen.getByTestId('location-probe').textContent).toBe('/auth/sign-up')
    })

    it('shows blocked-account message on SignInScreen when user_banned is returned', async () => {
      mockSignInWithPassword.mockResolvedValue({
        data: { user: null, session: null },
        error: { message: 'User is banned', code: 'user_banned', status: 400 },
      })

      render(
        <MemoryRouter initialEntries={['/auth/sign-in']}>
          <SignInScreen />
        </MemoryRouter>,
      )

      fireEvent.change(screen.getByLabelText(/email address/i), { target: { value: 'banned@example.com' } })
      fireEvent.change(screen.getByLabelText(/^password$/i), { target: { value: 'StrongPass123!' } })
      fireEvent.click(screen.getByRole('button', { name: /^sign in$/i }))

      expect(await screen.findByText(/account has been blocked/i)).toBeInTheDocument()
    })

    it('keeps local session on network/offline errors during getUser() validation, but wipes Dexie and logs out on 401/user_not_found/banned', async () => {
      await db.accounts.put({
        id: 'acc-wipe-1',
        userId: 'user-1',
        name: 'Wallet',
        kind: 'cash',
        currency: 'INR',
        openingBalanceMinor: 5000,
        openingDate: '2026-01-01',
        icon: null,
        color: null,
        sortOrder: 0,
        archivedAt: null,
        excludeFromNetWorth: false,
        creditLimitMinor: null,
        statementDay: null,
        dueDay: null,
        note: null,
        createdAt: '2026-01-01T00:00:00Z',
        updatedAt: '2026-01-01T00:00:00Z',
        deletedAt: null,
        serverSeq: null,
        version: 1,
      })

      // 1. Offline / fetch failure -> preserve session & local data
      mockGetUser.mockResolvedValueOnce({
        data: { user: null },
        error: { name: 'AuthRetryableFetchError', status: 0, message: 'Failed to fetch' },
      })
      const netRes = await useAuthStore.getState().validateServerSession()
      expect(netRes).toEqual({ valid: true, offline: true })
      expect(useAuthStore.getState().session).not.toBeNull()
      expect(await db.accounts.count()).toBe(1)

      // 2. Deleted user (403 user_not_found) -> local signOut + full Dexie wipe + store reset
      mockGetUser.mockResolvedValueOnce({
        data: { user: null },
        error: { status: 403, code: 'user_not_found', message: 'User from sub claim in JWT does not exist' },
      })
      const invalidRes = await useAuthStore.getState().validateServerSession()
      expect(invalidRes).toEqual({ valid: false, reason: 'session_invalid' })
      expect(mockSignOut).toHaveBeenCalledWith({ scope: 'local' })
      expect(useAuthStore.getState().session).toBeNull()
      expect(useAuthStore.getState().authTerminationReason).toBe('session_invalid')
      expect(useSyncStore.getState().status).toBe('auth_required')
      expect(await db.accounts.count()).toBe(0)
    })

    it('wipes previous user Dexie data when logging in as a different user', async () => {
      localStorage.setItem('sanchay_last_user_id', 'old-user')
      await db.accounts.put({
        id: 'acc-old-user',
        userId: 'old-user',
        name: 'Old User Bank',
        kind: 'bank',
        currency: 'INR',
        openingBalanceMinor: 9900,
        openingDate: '2026-01-01',
        icon: null,
        color: null,
        sortOrder: 0,
        archivedAt: null,
        excludeFromNetWorth: false,
        creditLimitMinor: null,
        statementDay: null,
        dueDay: null,
        note: null,
        createdAt: '2026-01-01T00:00:00Z',
        updatedAt: '2026-01-01T00:00:00Z',
        deletedAt: null,
        serverSeq: null,
        version: 1,
      })

      mockSignInWithPassword.mockResolvedValueOnce({
        data: {
          user: {
            id: 'new-user',
            email: 'newuser@example.com',
            email_confirmed_at: new Date().toISOString(),
            user_metadata: { full_name: 'New User' },
          },
          session: {
            access_token: 'tok-new',
            user: {
              id: 'new-user',
              email: 'newuser@example.com',
              email_confirmed_at: new Date().toISOString(),
              user_metadata: { full_name: 'New User' },
            },
          },
        },
        error: null,
      })

      Object.defineProperty(navigator, 'onLine', { value: false, configurable: true })
      const confirmSpy = vi.spyOn(useConfirmStore.getState(), 'enqueue').mockResolvedValueOnce(true)
      const loginRes = await useAuthStore.getState().signIn('newuser@example.com', 'StrongPass123!')
      expect(confirmSpy).toHaveBeenCalled()
      expect(loginRes).toEqual({ error: null })
      expect(await db.accounts.count()).toBe(0)
      expect(localStorage.getItem('sanchay_last_user_id')).toBe('new-user')
      confirmSpy.mockRestore()
    })

    it('refuses to wipe previous user Dexie data when unsynced outbox rows exist', async () => {
      localStorage.setItem('sanchay_last_user_id', 'old-user')
      await db.accounts.put({
        id: 'acc-unsynced-owner',
        userId: 'old-user',
        name: 'Owner Bank',
        kind: 'bank',
        currency: 'INR',
        openingBalanceMinor: 5000,
        openingDate: '2026-01-01',
        icon: null,
        color: null,
        sortOrder: 0,
        archivedAt: null,
        excludeFromNetWorth: false,
        creditLimitMinor: null,
        statementDay: null,
        dueDay: null,
        note: null,
        createdAt: '2026-01-01T00:00:00Z',
        updatedAt: '2026-01-01T00:00:00Z',
        deletedAt: null,
        serverSeq: null,
        version: 1,
      })
      await db.outbox.add({
        table: 'accounts',
        rowId: 'acc-unsynced-owner',
        op: 'upsert',
        snapshot: {},
        updatedAt: '2026-01-01T00:00:00Z',
        attempt: 0,
        attempts: 0,
        lastError: null,
        lastAttemptAt: null,
        status: 'pending',
      })

      const res = await useAuthStore.getState().ensureLocalUser('other-user', { promptBeforeSwitch: true })
      expect(res).toBe('blocked_unsynced')
      expect(await db.accounts.count()).toBe(1)
      expect(localStorage.getItem('sanchay_last_user_id')).toBe('old-user')
    })

    it('Delete Account modal warns, supports Download My Data export, wipes local DB on delete, and redirects to Sign In', async () => {
      await db.accounts.put({
        id: 'acc-del-1',
        userId: 'user-1',
        name: 'Primary Bank',
        kind: 'bank',
        currency: 'INR',
        openingBalanceMinor: 25000,
        openingDate: '2026-01-01',
        icon: null,
        color: null,
        sortOrder: 0,
        archivedAt: null,
        excludeFromNetWorth: false,
        creditLimitMinor: null,
        statementDay: null,
        dueDay: null,
        note: null,
        createdAt: '2026-01-01T00:00:00Z',
        updatedAt: '2026-01-01T00:00:00Z',
        deletedAt: null,
        serverSeq: null,
        version: 1,
      })
      useAuthStore.setState({
        session: {
          access_token: 'jwt-del-1',
          user: {
            id: 'user-1',
            email: 'test@example.com',
            app_metadata: { providers: ['email'] },
            identities: [{ provider: 'email' }],
            user_metadata: { full_name: 'Test User' },
          },
        } as never,
      })

      const origCreateObjectURL = URL.createObjectURL
      const origRevokeObjectURL = URL.revokeObjectURL
      URL.createObjectURL = vi.fn(() => 'blob:export-url')
      URL.revokeObjectURL = vi.fn()
      const anchorClickSpy = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {})
      const fetchSpy = vi
        .spyOn(globalThis, 'fetch')
        .mockResolvedValue(new Response(JSON.stringify({ success: true }), { status: 200 }))

      try {
        render(
          <MemoryRouter initialEntries={['/settings']}>
            <LocationProbe />
            <Routes>
              <Route path="/settings" element={<SettingsScreen />} />
              <Route path="/auth/sign-in" element={<SignInScreen />} />
            </Routes>
          </MemoryRouter>,
        )

        fireEvent.click(screen.getByRole('button', { name: /security/i }))
        const openDeleteBtn = await screen.findByRole('button', { name: /delete account/i })
        fireEvent.click(openDeleteBtn)

        expect(await screen.findByText(/erases all cloud and local financial data/i)).toBeInTheDocument()
        const downloadBtn = screen.getByRole('button', { name: /download my data/i })
        fireEvent.click(downloadBtn)

        expect(await screen.findByText(/data export downloaded/i)).toBeInTheDocument()
        expect(URL.createObjectURL).toHaveBeenCalledTimes(1)

        fireEvent.change(screen.getByLabelText(/type delete/i), { target: { value: 'DELETE' } })
        const deleteButtons = screen.getAllByRole('button', { name: /delete account/i })
        const confirmDeleteBtn = deleteButtons[deleteButtons.length - 1]!
        expect(confirmDeleteBtn).not.toBeDisabled()
        fireEvent.click(confirmDeleteBtn)

        await waitFor(() => {
          expect(screen.getByTestId('location-probe').textContent).toBe('/auth/sign-in')
        })
        expect(fetchSpy).toHaveBeenCalledWith(
          expect.stringContaining('/functions/v1/delete-account'),
          expect.objectContaining({ method: 'POST' }),
        )
        expect(await db.accounts.count()).toBe(0)
        expect(useAuthStore.getState().session).toBeNull()
      } finally {
        URL.createObjectURL = origCreateObjectURL
        URL.revokeObjectURL = origRevokeObjectURL
        anchorClickSpy.mockRestore()
        fetchSpy.mockRestore()
      }
    })

    it('SignInScreen shows Help me link to all users and Ban Appeal only on banned account errors', async () => {
      mockSignInWithPassword.mockResolvedValueOnce({
        data: { user: null, session: null },
        error: { message: 'Invalid login credentials', status: 400 },
      })

      render(
        <MemoryRouter initialEntries={['/auth/sign-in']}>
          <Routes>
            <Route path="/auth/sign-in" element={<SignInScreen />} />
            <Route path="/auth/help" element={<LocationProbe />} />
          </Routes>
        </MemoryRouter>,
      )

      // Public Help link visible immediately; Ban Appeal hidden initially
      const helpLink = screen.getByRole('link', { name: /help me/i })
      expect(helpLink.getAttribute('href')).toBe('/auth/help')
      expect(screen.queryByRole('button', { name: /account banned\? submit an appeal/i })).toBeNull()

      // Non-ban credential failure keeps Ban Appeal hidden
      fireEvent.change(screen.getByLabelText(/email/i), { target: { value: 'user@example.com' } })
      fireEvent.change(screen.getByLabelText(/password/i), { target: { value: 'WrongPassword1!' } })
      fireEvent.click(screen.getByRole('button', { name: /^sign in$/i }))
      expect(await screen.findByText(/incorrect email or password/i)).toBeInTheDocument()
      expect(screen.queryByRole('button', { name: /account banned\? submit an appeal/i })).toBeNull()

      // Banned user error reveals the appeal trigger
      mockSignInWithPassword.mockResolvedValueOnce({
        data: { user: null, session: null },
        error: { message: 'User is banned', code: 'user_banned', status: 400 },
      })
      fireEvent.click(screen.getByRole('button', { name: /^sign in$/i }))
      expect(await screen.findByText(/your account has been blocked/i)).toBeInTheDocument()
      expect(
        screen.getByRole('button', { name: /account banned\? submit an appeal/i }),
      ).toBeInTheDocument()
    })
  })
})
