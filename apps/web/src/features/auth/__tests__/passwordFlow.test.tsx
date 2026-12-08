import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { render, screen, fireEvent, waitFor } from '@testing-library/react'
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom'

const { mockSignInWithPassword, mockGetSession, mockUpdateUser } = vi.hoisted(() => ({
  mockSignInWithPassword: vi.fn(),
  mockGetSession: vi.fn(),
  mockUpdateUser: vi.fn(),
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
  },
}))

import { useAuthStore } from '../stores/authStore'
import UpdatePasswordScreen from '../screens/UpdatePasswordScreen'
import AuthCallbackScreen from '../screens/AuthCallbackScreen'
import { ChangePasswordModal } from '../components/ChangePasswordModal'

function LocationProbe() {
  const loc = useLocation()
  return <div data-testid="location-probe">{loc.pathname + loc.search}</div>
}

describe('Password reset & in-app password change flows', () => {
  const originalOnLine = navigator.onLine

  beforeEach(() => {
    vi.clearAllMocks()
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
})
