import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { render, screen, fireEvent, waitFor } from '@testing-library/react'
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom'

const { mockSignInWithPassword, mockGetSession, mockUpdateUser, mockInvoke } = vi.hoisted(() => ({
  mockSignInWithPassword: vi.fn(),
  mockGetSession: vi.fn(),
  mockUpdateUser: vi.fn(),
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
      getSession: mockGetSession,
      updateUser: mockUpdateUser,
    },
    functions: {
      invoke: mockInvoke,
    },
  },
}))

import { useAuthStore } from '../stores/authStore'
import UpdatePasswordScreen from '../screens/UpdatePasswordScreen'
import AuthCallbackScreen from '../screens/AuthCallbackScreen'
import VerifyEmailScreen from '../screens/VerifyEmailScreen'
import { ChangePasswordModal } from '../components/ChangePasswordModal'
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
      expect(verifyHtml).toContain('Sanchay')
      expect(verifyHtml).toContain('https://sanchay.app/icons/icon-192.png')
      expect(verifyHtml).toContain('alt="Sanchay Logo"')
      expect(verifyHtml).toContain('https://auth.example.com/verify?token=abc')
      expect(verifyHtml).toContain('Verify Email Address')

      const welcomeHtml = buildWelcomeEmailHtml({
        appUrl: 'https://sanchay.app',
        siteUrl: 'https://sanchay.app',
        displayName: 'Aarav',
      })
      expect(welcomeHtml).toContain('Sanchay')
      expect(welcomeHtml).toContain('https://sanchay.app/icons/icon-192.png')
      expect(welcomeHtml).toContain('alt="Sanchay Logo"')
      expect(welcomeHtml).toContain('Welcome to Sanchay!')

      const templatesDir = path.resolve(process.cwd(), '../../supabase/templates')
      const confirmTpl = readFileSync(path.join(templatesDir, 'confirm-signup.html'), 'utf8')
      expect(confirmTpl).toContain('Sanchay')
      expect(confirmTpl).toContain('{{ .SiteURL }}/icons/icon-192.png')
      expect(confirmTpl).toContain('{{ .ConfirmationURL }}')

      const welcomeTpl = readFileSync(path.join(templatesDir, 'welcome.html'), 'utf8')
      expect(welcomeTpl).toContain('Sanchay')
      expect(welcomeTpl).toContain('{{ .SiteURL }}/icons/icon-192.png')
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

    it('VerifyEmailScreen dispatches welcome email when verification session succeeds and renders logo', async () => {
      mockGetSession.mockResolvedValue({
        data: {
          session: {
            user: {
              id: 'u-verify-1',
              email: 'verified@example.com',
              email_confirmed_at: '2026-01-01T00:00:00Z',
              created_at: '2026-01-01T00:00:00Z',
              user_metadata: {},
            },
          },
        },
        error: null,
      })

      window.history.pushState(null, '', '/auth/verify-email#access_token=tok&type=signup')

      render(
        <MemoryRouter initialEntries={['/auth/verify-email']}>
          <VerifyEmailScreen />
        </MemoryRouter>,
      )

      expect(await screen.findByText(/email verified/i)).toBeInTheDocument()
      expect(screen.getByRole('img', { name: 'Sanchay Logo' })).toBeInTheDocument()
      expect(screen.getByRole('button', { name: /continue to sanchay/i })).toBeInTheDocument()
      await waitFor(() => {
        expect(mockInvoke).toHaveBeenCalledWith('send-welcome-email', {
          body: { origin: window.location.origin },
        })
      })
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
          'Content-Type': 'application/json',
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
})
