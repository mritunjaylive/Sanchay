import { describe, it, expect, beforeEach, vi } from 'vitest'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom'
import { useAuthStore } from '../../auth/stores/authStore'
import { AdminRoute } from '../components/AdminRoute'
import { AdminDashboardScreen } from '../screens/AdminDashboardScreen'
import { UserProfileMenu } from '../../auth/components/UserProfileMenu'

const { mockFetchAdminDashboard, mockFetchSupportTickets } = vi.hoisted(() => ({
  mockFetchAdminDashboard: vi.fn(),
  mockFetchSupportTickets: vi.fn(),
}))

vi.mock('../../../pwa/register', () => ({
  registerPeriodicSync: async () => {},
  initPWA: () => {},
  applyServiceWorkerUpdate: async () => {},
}))

vi.mock('../../../lib/supabase', () => ({
  supabase: {
    auth: {
      getSession: vi.fn().mockResolvedValue({ data: { session: null }, error: null }),
      getUser: vi.fn().mockResolvedValue({ data: { user: null }, error: null }),
      onAuthStateChange: vi.fn(() => ({ data: { subscription: { unsubscribe: vi.fn() } } })),
    },
  },
}))

vi.mock('../lib/adminApi', () => ({
  fetchAdminDashboard: mockFetchAdminDashboard,
  fetchSupportTickets: mockFetchSupportTickets,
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
    const items = screen.getAllByRole('menuitem').map((el) => el.textContent?.trim())
    const settingsIdx = items.findIndex((txt) => txt?.includes('Settings'))
    const adminIdx = items.findIndex((txt) => txt?.includes('Admin Dashboard'))
    expect(settingsIdx).toBeGreaterThanOrEqual(0)
    expect(adminIdx).toBe(settingsIdx + 1)

    fireEvent.click(screen.getByRole('menuitem', { name: /admin dashboard/i }))
    expect(screen.getByTestId('location-probe').textContent).toBe('/admin')
  })
})
