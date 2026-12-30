import { describe, it, expect, beforeEach, vi } from 'vitest'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom'
import { useAuthStore } from '../../auth/stores/authStore'
import { AdminRoute } from '../components/AdminRoute'
import { AdminDashboardScreen } from '../screens/AdminDashboardScreen'
import { AdminLoginScreen } from '../screens/AdminLoginScreen'
import { AdminTicketDetailScreen } from '../screens/AdminTicketDetailScreen'
import { UserProfileMenu } from '../../auth/components/UserProfileMenu'

const {
  mockFetchAdminDashboard,
  mockFetchSupportTickets,
  mockFetchSupportTicketById,
  mockAddTicketComment,
  mockUpdateTicketStatus,
  mockSignInWithPassword,
  mockSignOut,
} = vi.hoisted(() => ({
  mockFetchAdminDashboard: vi.fn(),
  mockFetchSupportTickets: vi.fn(),
  mockFetchSupportTicketById: vi.fn(),
  mockAddTicketComment: vi.fn(),
  mockUpdateTicketStatus: vi.fn(),
  mockSignInWithPassword: vi.fn(),
  mockSignOut: vi.fn(),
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
      signOut: mockSignOut,
      getSession: vi.fn().mockResolvedValue({ data: { session: null }, error: null }),
      getUser: vi.fn().mockResolvedValue({ data: { user: null }, error: null }),
      onAuthStateChange: vi.fn(() => ({ data: { subscription: { unsubscribe: vi.fn() } } })),
    },
  },
}))

vi.mock('../lib/adminApi', () => ({
  fetchAdminDashboard: mockFetchAdminDashboard,
  fetchSupportTickets: mockFetchSupportTickets,
  fetchSupportTicketById: mockFetchSupportTicketById,
  addTicketComment: mockAddTicketComment,
  updateTicketStatus: mockUpdateTicketStatus,
  performAdminAction: vi.fn(),
  replyToTicket: vi.fn(),
}))

function LocationProbe() {
  const loc = useLocation()
  return <div data-testid="location-probe">{loc.pathname}</div>
}

describe('AdminRoute & AdminDashboardScreen', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mockFetchSupportTickets.mockResolvedValue([])
    mockFetchSupportTicketById.mockResolvedValue({
      ticket: {
        id: 'ticket-1',
        user_id: 'u-2',
        email: 'banned@example.com',
        type: 'ban_appeal',
        subject: 'Account Ban Appeal',
        message: 'Please review my ban.',
        status: 'open',
        admin_reply: null,
        created_at: '2026-12-13T10:00:00Z',
      },
      comments: [],
    })
    mockAddTicketComment.mockResolvedValue(undefined)
    mockUpdateTicketStatus.mockResolvedValue(undefined)
    mockFetchAdminDashboard.mockResolvedValue({
      stats: {
        totalUsers: 12,
        verifiedUsers: 10,
        unverifiedUsers: 2,
        bannedUsers: 0,
        newLast7Days: 3,
        newLast30Days: 8,
      },
      users: [
        {
          id: 'u-1',
          email: 'admin@example.com',
          full_name: 'Admin User',
          created_at: '2026-01-01T00:00:00Z',
          last_sign_in_at: '2026-12-13T00:00:00Z',
          email_confirmed_at: '2026-01-01T00:00:00Z',
          is_banned: false,
          role: 'admin',
        },
      ],
    })
  })

  it('redirects unauthenticated users to /admin/login', () => {
    useAuthStore.setState({
      session: null,
      isLoading: false,
      hydrationStatus: 'idle',
    })

    render(
      <MemoryRouter initialEntries={['/admin']}>
        <Routes>
          <Route path="/admin/login" element={<LocationProbe />} />
          <Route path="/" element={<LocationProbe />} />
          <Route
            path="/admin"
            element={
              <AdminRoute>
                <AdminDashboardScreen />
              </AdminRoute>
            }
          />
        </Routes>
      </MemoryRouter>
    )

    expect(screen.getByTestId('location-probe').textContent).toBe('/admin/login')
    expect(mockFetchAdminDashboard).not.toHaveBeenCalled()
  })

  it('redirects non-admin users to /', () => {
    useAuthStore.setState({
      session: {
        user: {
          id: 'user-1',
          email: 'user@example.com',
          app_metadata: {},
        },
      } as never,
      isLoading: false,
      hydrationStatus: 'idle',
    })

    render(
      <MemoryRouter initialEntries={['/admin']}>
        <Routes>
          <Route path="/" element={<LocationProbe />} />
          <Route
            path="/admin"
            element={
              <AdminRoute>
                <AdminDashboardScreen />
              </AdminRoute>
            }
          />
        </Routes>
      </MemoryRouter>
    )

    expect(screen.getByTestId('location-probe').textContent).toBe('/')
    expect(mockFetchAdminDashboard).not.toHaveBeenCalled()
  })

  it('shows loading state while auth state is loading', () => {
    useAuthStore.setState({
      session: null,
      isLoading: true,
      hydrationStatus: 'loading',
    })

    render(
      <MemoryRouter initialEntries={['/admin']}>
        <Routes>
          <Route path="/" element={<LocationProbe />} />
          <Route
            path="/admin"
            element={
              <AdminRoute>
                <AdminDashboardScreen />
              </AdminRoute>
            }
          />
        </Routes>
      </MemoryRouter>
    )

    expect(screen.queryByTestId('location-probe')).toBeNull()
    expect(mockFetchAdminDashboard).not.toHaveBeenCalled()
  })

  it('renders AdminDashboardScreen for users with app_metadata.role === admin', async () => {
    useAuthStore.setState({
      session: {
        user: {
          id: 'admin-1',
          email: 'admin@example.com',
          app_metadata: { role: 'admin' },
        },
      } as never,
      isLoading: false,
      hydrationStatus: 'idle',
    })

    render(
      <MemoryRouter initialEntries={['/admin']}>
        <Routes>
          <Route path="/" element={<LocationProbe />} />
          <Route
            path="/admin"
            element={
              <AdminRoute>
                <AdminDashboardScreen />
              </AdminRoute>
            }
          />
        </Routes>
      </MemoryRouter>
    )

    await waitFor(() => {
      expect(mockFetchAdminDashboard).toHaveBeenCalledTimes(1)
    })
    expect(await screen.findByText('admin@example.com')).toBeTruthy()
    expect(screen.queryByRole('button', { name: /all overview/i })).toBeNull()
    expect(screen.getByRole('button', { name: /support & appeals/i })).toBeTruthy()
  })

  it('supports commenting, closing, and reopening a ticket on AdminTicketDetailScreen', async () => {
    useAuthStore.setState({
      session: {
        user: {
          id: 'admin-1',
          email: 'admin@example.com',
          app_metadata: { role: 'admin' },
        },
      } as never,
      isLoading: false,
      hydrationStatus: 'idle',
    })

    render(
      <MemoryRouter initialEntries={['/admin/tickets/ticket-1']}>
        <Routes>
          <Route path="/admin/tickets/:ticketId" element={<AdminTicketDetailScreen />} />
        </Routes>
      </MemoryRouter>
    )

    expect(await screen.findByText('Please review my ban.')).toBeTruthy()

    const textarea = screen.getByLabelText(/add reply or comment/i)
    fireEvent.change(textarea, { target: { value: 'Checking your logs now.' } })
    fireEvent.click(screen.getByRole('button', { name: /^post comment$/i }))

    await waitFor(() => {
      expect(mockAddTicketComment).toHaveBeenCalledWith(
        expect.objectContaining({
          ticketId: 'ticket-1',
          body: 'Checking your logs now.',
          authorRole: 'admin',
        }),
      )
    })

    mockFetchSupportTicketById.mockResolvedValueOnce({
      ticket: {
        id: 'ticket-1',
        user_id: 'u-2',
        email: 'banned@example.com',
        type: 'ban_appeal',
        subject: 'Account Ban Appeal',
        message: 'Please review my ban.',
        status: 'closed',
        admin_reply: 'Appeal reviewed.',
        created_at: '2026-12-13T10:00:00Z',
        closed_at: '2026-12-13T12:00:00Z',
      },
      comments: [
        {
          id: 'c-1',
          ticket_id: 'ticket-1',
          author_id: 'admin-1',
          author_role: 'admin',
          author_email: 'admin@example.com',
          body: 'Appeal reviewed.',
          created_at: '2026-12-13T11:00:00Z',
        },
      ],
    })

    fireEvent.click(screen.getByRole('button', { name: /^close ticket$/i }))

    await waitFor(() => {
      expect(mockUpdateTicketStatus).toHaveBeenCalledWith('ticket-1', 'closed')
    })

    expect(await screen.findByText(/this ticket is closed/i)).toBeTruthy()
    const [reopenBtn] = screen.getAllByRole('button', { name: /reopen ticket/i })
    expect(reopenBtn).toBeDefined()
    if (reopenBtn) {
      fireEvent.click(reopenBtn)
    }

    await waitFor(() => {
      expect(mockUpdateTicketStatus).toHaveBeenCalledWith('ticket-1', 'open')
    })
  })

  it('shows Admin Dashboard right below Settings in UserProfileMenu for admins only', () => {
    useAuthStore.setState({
      session: {
        user: {
          id: 'user-1',
          email: 'user@example.com',
          app_metadata: {},
        },
      } as never,
      isLoading: false,
      hydrationStatus: 'idle',
    })

    const { unmount } = render(
      <MemoryRouter initialEntries={['/']}>
        <UserProfileMenu />
      </MemoryRouter>
    )

    fireEvent.click(screen.getByRole('button', { name: /profile/i }))
    expect(screen.queryByRole('menuitem', { name: /admin dashboard/i })).toBeNull()
    unmount()

    useAuthStore.setState({
      session: {
        user: {
          id: 'admin-1',
          email: 'admin@example.com',
          app_metadata: { role: 'admin' },
        },
      } as never,
      isLoading: false,
      hydrationStatus: 'idle',
    })

    render(
      <MemoryRouter initialEntries={['/']}>
        <Routes>
          <Route path="/" element={<UserProfileMenu />} />
          <Route path="/admin" element={<LocationProbe />} />
        </Routes>
      </MemoryRouter>
    )

    fireEvent.click(screen.getByRole('button', { name: /profile/i }))
    const menuItems = screen.getAllByRole('menuitem')
    expect(menuItems).toHaveLength(5) // Profile header, <360px Hide Balances, Phone Sync row, Admin Dashboard, Sign Out
    expect(menuItems[1]).toHaveAttribute('data-testid', 'avatar-menu-hide-balances-btn')
    expect(menuItems[2]).toHaveAttribute('data-testid', 'avatar-menu-sync-btn')
    expect(menuItems[3]?.textContent).toContain('Admin Dashboard')

    fireEvent.click(screen.getByRole('menuitem', { name: /admin dashboard/i }))
    expect(screen.getByTestId('location-probe').textContent).toBe('/admin')
  })

  it('AdminLoginScreen updates authStore synchronously and navigates to /admin for admins', async () => {
    useAuthStore.setState({
      session: null,
      profile: null,
      isLoading: false,
      hydrationStatus: 'ready',
    })
    vi.spyOn(useAuthStore.getState(), 'ensureLocalUser').mockResolvedValue('same_user')
    vi.spyOn(useAuthStore.getState(), 'hydrateProfile').mockResolvedValue(undefined)
    vi.spyOn(useAuthStore.getState(), 'initialize').mockResolvedValue(undefined)

    const adminSession = {
      access_token: 'adm-jwt',
      user: {
        id: 'admin-1',
        email: 'admin@example.com',
        app_metadata: { role: 'admin' },
      },
    }
    mockSignInWithPassword.mockResolvedValue({
      data: { user: adminSession.user, session: adminSession },
      error: null,
    })

    render(
      <MemoryRouter initialEntries={['/admin/login']}>
        <Routes>
          <Route path="/admin/login" element={<AdminLoginScreen />} />
          <Route
            path="/admin"
            element={
              <AdminRoute>
                <AdminDashboardScreen />
              </AdminRoute>
            }
          />
        </Routes>
      </MemoryRouter>
    )

    fireEvent.change(screen.getByLabelText(/admin email/i), {
      target: { value: 'admin@example.com' },
    })
    fireEvent.change(screen.getByLabelText(/password/i), {
      target: { value: 'AdminSecret123!' },
    })
    fireEvent.click(screen.getByRole('button', { name: /sign in to admin dashboard/i }))

    expect(await screen.findByText('admin@example.com')).toBeTruthy()
    expect(useAuthStore.getState().session?.user?.id).toBe('admin-1')
  })
})
