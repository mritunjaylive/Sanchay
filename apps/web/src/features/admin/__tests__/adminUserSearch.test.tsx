import { beforeEach, describe, expect, it, vi } from 'vitest'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { useAuthStore } from '../../auth/stores/authStore'
import { AdminDashboardScreen } from '../screens/AdminDashboardScreen'

const { mockFetchAdminDashboard } = vi.hoisted(() => ({ mockFetchAdminDashboard: vi.fn() }))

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
  fetchSupportTicketById: vi.fn(),
  addTicketComment: vi.fn(),
  updateTicketStatus: vi.fn(),
  performAdminAction: vi.fn(),
  replyToTicket: vi.fn(),
}))

const STATS = {
  totalUsers: 1000,
  verifiedUsers: 900,
  unverifiedUsers: 90,
  bannedUsers: 10,
  newLast7Days: 5,
  newLast30Days: 20,
}

function user(email: string, extra: Record<string, unknown> = {}) {
  return {
    id: `id-${email}`,
    email,
    full_name: '',
    role: 'user',
    created_at: '2026-01-01T00:00:00Z',
    last_sign_in_at: null,
    email_confirmed_at: '2026-01-01T00:00:00Z',
    banned_until: null,
    is_banned: false,
    ...extra,
  }
}

function response(emails: string[], page = 1, total = emails.length, totalPages = 1) {
  return {
    stats: STATS,
    users: emails.map((e) => user(e)),
    total_count: total,
    pagination: { page, pageSize: 50, perPage: 50, total, total_count: total, totalPages },
  }
}

function renderDashboard() {
  useAuthStore.setState({
    session: {
      user: { id: 'admin-1', email: 'admin@example.com', app_metadata: { role: 'admin' } },
    } as never,
    isLoading: false,
    hydrationStatus: 'idle',
  })
  return render(
    <MemoryRouter initialEntries={['/admin']}>
      <Routes>
        <Route path="/admin" element={<AdminDashboardScreen />} />
      </Routes>
    </MemoryRouter>,
  )
}

const searchBox = () => screen.getByLabelText(/search users/i)

describe('AdminDashboardScreen server-side search and filters', () => {
  beforeEach(() => {
    mockFetchAdminDashboard.mockReset()
  })

  it('asks the server to search (debounced) and shows accounts that were NOT on the first page', async () => {
    mockFetchAdminDashboard.mockImplementation(async (params?: { search?: string }) =>
      params?.search === 'zed'
        ? response(['zed@far-away-page.test'])
        : response(['first@page.test'], 1, 1000, 20),
    )
    renderDashboard()
    expect(await screen.findByText('first@page.test')).toBeTruthy()
    expect(mockFetchAdminDashboard).toHaveBeenCalledTimes(1)

    fireEvent.change(searchBox(), { target: { value: 'zed' } })
    // Debounced: typing alone must not fire a request per keystroke.
    expect(mockFetchAdminDashboard).toHaveBeenCalledTimes(1)

    await waitFor(() => expect(mockFetchAdminDashboard).toHaveBeenCalledTimes(2), { timeout: 2000 })
    expect(mockFetchAdminDashboard).toHaveBeenLastCalledWith(
      expect.objectContaining({ search: 'zed', page: 1 }),
    )
    expect(await screen.findByText('zed@far-away-page.test')).toBeTruthy()
    expect(screen.queryByText('first@page.test')).toBeNull()
  })

  it('collapses keystrokes typed in quick succession into a single request', async () => {
    mockFetchAdminDashboard.mockImplementation(async (params?: { search?: string }) =>
      params?.search ? response([`${params.search}@match.test`]) : response(['initial@x.test']),
    )
    renderDashboard()
    await screen.findByText('initial@x.test')
    const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))

    fireEvent.change(searchBox(), { target: { value: 'z' } })
    await sleep(100)
    fireEvent.change(searchBox(), { target: { value: 'ze' } })
    await sleep(100)
    fireEvent.change(searchBox(), { target: { value: 'zed' } })

    await waitFor(() => expect(mockFetchAdminDashboard).toHaveBeenCalledTimes(2), { timeout: 2000 })
    await sleep(500)
    expect(mockFetchAdminDashboard).toHaveBeenCalledTimes(2)
    expect(mockFetchAdminDashboard).toHaveBeenLastCalledWith(
      expect.objectContaining({ search: 'zed', page: 1 }),
    )
    expect(mockFetchAdminDashboard).not.toHaveBeenCalledWith(expect.objectContaining({ search: 'z' }))
    expect(mockFetchAdminDashboard).not.toHaveBeenCalledWith(expect.objectContaining({ search: 'ze' }))
  })

  it('does not refetch when the search text is unchanged after trimming', async () => {
    mockFetchAdminDashboard.mockResolvedValue(response(['a@x.test']))
    renderDashboard()
    await screen.findByText('a@x.test')

    fireEvent.change(searchBox(), { target: { value: '   ' } })
    await new Promise((r) => setTimeout(r, 450))
    expect(mockFetchAdminDashboard).toHaveBeenCalledTimes(1)
  })

  it('sends filter chip to the server and resets to the first page without sending stale page', async () => {
    mockFetchAdminDashboard.mockImplementation(async (params?: { page?: number; filter?: string }) => {
      if (params?.filter === 'banned') return response(['banned@x.test'], 1, 10, 1)
      return response(
        [params?.page === 2 ? 'page2@x.test' : 'page1@x.test'],
        params?.page ?? 1,
        1000,
        20,
      )
    })
    renderDashboard()
    await screen.findByText('page1@x.test')

    fireEvent.click(screen.getByRole('button', { name: /^next$/i }))
    await screen.findByText('page2@x.test')
    expect(mockFetchAdminDashboard).toHaveBeenLastCalledWith(expect.objectContaining({ page: 2 }))

    fireEvent.click(screen.getByRole('button', { name: /^banned\b/i }))
    await screen.findByText('banned@x.test')
    expect(mockFetchAdminDashboard).toHaveBeenLastCalledWith(
      expect.objectContaining({ filter: 'banned', page: 1 }),
    )
    expect(mockFetchAdminDashboard).not.toHaveBeenCalledWith(
      expect.objectContaining({ page: 2, filter: 'banned' }),
    )
  })

  it('shows the filtered total against the overall total, and the real total on the All chip', async () => {
    mockFetchAdminDashboard.mockImplementation(async (params?: { filter?: string }) =>
      params?.filter === 'banned'
        ? response(['b@x.test'], 1, 10, 1)
        : response(['a@x.test'], 1, 1000, 20),
    )
    renderDashboard()
    await screen.findByText('a@x.test')
    expect(screen.getByRole('button', { name: /^all \(1000\)$/i })).toBeTruthy()

    fireEvent.click(screen.getByRole('button', { name: /^banned\b/i }))
    await screen.findByText('b@x.test')
    expect(screen.getByText(/user accounts \(10\s*of 1000\)/i)).toBeTruthy()
  })

  it('ignores a slow, older response that arrives after a newer one', async () => {
    let releaseSlow: (v: unknown) => void = () => {}
    mockFetchAdminDashboard.mockImplementation((params?: { search?: string }) => {
      if (params?.search === 'a') return new Promise((resolve) => { releaseSlow = resolve })
      if (params?.search === 'ab') return Promise.resolve(response(['ab-result@x.test']))
      return Promise.resolve(response(['initial@x.test']))
    })
    renderDashboard()
    await screen.findByText('initial@x.test')

    fireEvent.change(searchBox(), { target: { value: 'a' } })
    await waitFor(
      () => expect(mockFetchAdminDashboard).toHaveBeenLastCalledWith(expect.objectContaining({ search: 'a' })),
      { timeout: 2000 },
    )
    fireEvent.change(searchBox(), { target: { value: 'ab' } })
    await waitFor(
      () => expect(mockFetchAdminDashboard).toHaveBeenLastCalledWith(expect.objectContaining({ search: 'ab' })),
      { timeout: 2000 },
    )
    expect(await screen.findByText('ab-result@x.test')).toBeTruthy()

    // The older "a" request finally answers; it must NOT replace the newer results.
    releaseSlow(response(['stale-a-result@x.test']))
    await new Promise((r) => setTimeout(r, 50))
    expect(screen.queryByText('stale-a-result@x.test')).toBeNull()
    expect(screen.getByText('ab-result@x.test')).toBeTruthy()
  })

  it('follows the server when the requested page no longer exists', async () => {
    let shrunk = false
    mockFetchAdminDashboard.mockImplementation(async (params?: { page?: number }) => {
      const requested = params?.page ?? 1
      if (requested === 3) {
        shrunk = true
        return response(['clamped@x.test'], 2, 100, 2)
      }
      return shrunk
        ? response([`p${requested}@x.test`], requested, 100, 2)
        : response([`p${requested}@x.test`], requested, 150, 3)
    })
    renderDashboard()
    await screen.findByText('p1@x.test')
    fireEvent.click(screen.getByRole('button', { name: /^next$/i }))
    await screen.findByText('p2@x.test')
    fireEvent.click(screen.getByRole('button', { name: /^next$/i }))

    await waitFor(() =>
      expect(mockFetchAdminDashboard).toHaveBeenLastCalledWith(expect.objectContaining({ page: 2 })),
    )
    expect(await screen.findByText(/page 2 of 2/i)).toBeTruthy()
    await waitFor(() =>
      expect(screen.getByRole('button', { name: /^next$/i }).hasAttribute('disabled')).toBe(true),
    )
  })
})
