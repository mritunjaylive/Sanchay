import { beforeEach, describe, expect, it, vi } from 'vitest'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { useAuthStore } from '../../auth/stores/authStore'
import { AdminDashboardScreen } from '../screens/AdminDashboardScreen'
import { AdminTicketDetailScreen } from '../screens/AdminTicketDetailScreen'

const {
  mockConfirmDialog,
  mockFetchAdminDashboard,
  mockPerformAdminAction,
  mockFetchSupportTicketById,
  mockAddTicketComment,
} = vi.hoisted(() => ({
  mockConfirmDialog: vi.fn(),
  mockFetchAdminDashboard: vi.fn(),
  mockPerformAdminAction: vi.fn(),
  mockFetchSupportTicketById: vi.fn(),
  mockAddTicketComment: vi.fn(),
}))

vi.mock('../../../ui', () => ({
  confirmDialog: mockConfirmDialog,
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
      onAuthStateChange: vi.fn(() => ({ data: { subscription: { unsubscribe: vi.fn() } } })),
    },
  },
}))
vi.mock('../lib/adminApi', () => ({
  fetchAdminDashboard: mockFetchAdminDashboard,
  fetchSupportTickets: vi.fn().mockResolvedValue([]),
  fetchSupportTicketById: mockFetchSupportTicketById,
  addTicketComment: mockAddTicketComment,
  updateTicketStatus: vi.fn(),
  performAdminAction: mockPerformAdminAction,
  replyToTicket: vi.fn(),
}))

const MOCK_USER = {
  id: 'u-target',
  email: 'user@example.com',
  full_name: 'Target User',
  role: 'user' as const,
  created_at: '2026-01-01T00:00:00Z',
  last_sign_in_at: null,
  email_confirmed_at: '2026-01-01T00:00:00Z',
  banned_until: null,
  is_banned: false,
}

describe('Admin screens use confirmDialog instead of window.confirm', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    useAuthStore.setState({
      session: {
        user: { id: 'admin-1', email: 'admin@example.com', app_metadata: { role: 'admin' } },
      } as never,
      isLoading: false,
      hydrationStatus: 'idle',
    })
    mockFetchAdminDashboard.mockResolvedValue({
      stats: { totalUsers: 1, verifiedUsers: 1, unverifiedUsers: 0, bannedUsers: 0, newLast7Days: 0, newLast30Days: 0 },
      users: [MOCK_USER],
      total_count: 1,
      pagination: { page: 1, pageSize: 50, perPage: 50, total: 1, total_count: 1, totalPages: 1 },
    })
    mockPerformAdminAction.mockResolvedValue({ message: 'OK' })
  })

  it('uses confirmDialog for Ban, Delete, and Send Reset without calling window.confirm', async () => {
    const windowConfirmSpy = vi.spyOn(window, 'confirm').mockReturnValue(true)
    mockConfirmDialog.mockResolvedValueOnce(false).mockResolvedValueOnce(true)

    render(
      <MemoryRouter initialEntries={['/admin']}>
        <Routes>
          <Route path="/admin" element={<AdminDashboardScreen />} />
        </Routes>
      </MemoryRouter>,
    )

    await screen.findByText('user@example.com')

    fireEvent.click(screen.getByRole('button', { name: /^ban$/i }))
    await waitFor(() =>
      expect(mockConfirmDialog).toHaveBeenCalledWith(
        expect.objectContaining({ variant: 'danger', title: 'Ban User' }),
      ),
    )
    expect(mockPerformAdminAction).not.toHaveBeenCalled()

    fireEvent.click(screen.getByRole('button', { name: /^delete$/i }))
    await waitFor(() =>
      expect(mockConfirmDialog).toHaveBeenLastCalledWith(
        expect.objectContaining({ variant: 'danger', title: 'Delete User' }),
      ),
    )
    await waitFor(() => expect(mockPerformAdminAction).toHaveBeenCalledWith('delete', 'u-target', 'user@example.com'))
    expect(windowConfirmSpy).not.toHaveBeenCalled()
    windowConfirmSpy.mockRestore()
  })

  it('uses confirmDialog for Unban & Close on AdminTicketDetailScreen', async () => {
    const windowConfirmSpy = vi.spyOn(window, 'confirm').mockReturnValue(true)
    mockConfirmDialog.mockResolvedValue(true)
    mockFetchSupportTicketById.mockResolvedValue({
      ticket: {
        id: 't-1',
        user_id: 'u-banned',
        email: 'banned@example.com',
        type: 'ban_appeal',
        status: 'open',
        subject: 'Appeal',
        message: 'Please unban',
        admin_reply: null,
        created_at: '2026-01-01T00:00:00Z',
        updated_at: '2026-01-01T00:00:00Z',
      },
      comments: [],
    })
    mockAddTicketComment.mockResolvedValue(undefined)

    render(
      <MemoryRouter initialEntries={['/admin/tickets/t-1']}>
        <Routes>
          <Route path="/admin/tickets/:ticketId" element={<AdminTicketDetailScreen />} />
        </Routes>
      </MemoryRouter>,
    )

    const unbanBtn = await screen.findByRole('button', { name: /unban & close/i })
    fireEvent.click(unbanBtn)

    await waitFor(() =>
      expect(mockConfirmDialog).toHaveBeenCalledWith(
        expect.objectContaining({ variant: 'default', title: 'Unban & Close Appeal' }),
      ),
    )
    await waitFor(() =>
      expect(mockPerformAdminAction).toHaveBeenCalledWith('unban', 'u-banned', 'banned@example.com'),
    )
    expect(windowConfirmSpy).not.toHaveBeenCalled()
    windowConfirmSpy.mockRestore()
  })
})
