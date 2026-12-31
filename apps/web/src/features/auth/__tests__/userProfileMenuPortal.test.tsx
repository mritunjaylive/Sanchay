import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { render, screen, fireEvent, waitFor, cleanup, act } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'

vi.mock('../../../pwa/register', () => ({
  registerSW: () => {},
  applyUpdate: async () => {},
  registerPeriodicSync: async () => {},
  initPWA: () => {},
  applyServiceWorkerUpdate: async () => {},
}))

import '../../../i18n/i18n'
import { useAuthStore } from '../stores/authStore'
import { resetBackCloseForTests } from '../../../ui/useBackClose'
import { UserProfileMenu } from '../components/UserProfileMenu'

function seedUser(isAdmin = true) {
  const now = '2026-12-30T00:00:00.000Z'
  useAuthStore.setState({
    session: {
      access_token: 'tok',
      refresh_token: 'ref',
      user: {
        id: 'u-portal',
        email: 'portal@example.com',
        app_metadata: isAdmin ? { role: 'admin', providers: ['email'] } : { providers: ['email'] },
        user_metadata: { full_name: 'Portal User' },
        identities: [{ provider: 'email' }],
      },
    } as never,
    profile: {
      id: 'u-portal',
      userId: 'u-portal',
      displayName: 'Portal User',
      username: 'portal_user',
      usernameChangedAt: '2026-01-01T00:00:00.000Z',
      avatarPath: null,
      avatarUpdatedAt: null,
      baseCurrency: 'INR',
      locale: 'en-IN',
      timeZone: 'Asia/Kolkata',
      theme: 'system',
      accent: 'teal',
      defaultAccountId: null,
      hideBalances: false,
      weekStart: 1,
      monthStartDay: 1,
      onboardedAt: now,
      notificationPrefs: null,
      createdAt: now,
      updatedAt: now,
      deletedAt: null,
      serverSeq: 1,
      version: 1,
    },
  })
}

describe('UserProfileMenu portal layering, focus management, and repositioning', () => {
  beforeEach(() => {
    cleanup()
    resetBackCloseForTests()
    seedUser(true)
    Object.defineProperty(window, 'innerWidth', { writable: true, configurable: true, value: 390 })
    Object.defineProperty(window, 'innerHeight', { writable: true, configurable: true, value: 844 })
  })

  afterEach(() => {
    cleanup()
    resetBackCloseForTests()
    vi.restoreAllMocks()
  })

  it('renders dropdown in document.body portal with high z-index outside trigger stacking context', () => {
    const { container } = render(
      <MemoryRouter>
        <div style={{ transform: 'translateZ(0)', zIndex: 10 }}>
          <UserProfileMenu />
        </div>
      </MemoryRouter>,
    )

    const trigger = screen.getByRole('button', { name: /user profile/i })
    fireEvent.click(trigger)

    const dropdown = screen.getByTestId('avatar-menu-dropdown')
    expect(container.contains(dropdown)).toBe(false)
    expect(dropdown.parentElement).toBe(document.body)
    expect(dropdown.className).toContain('fixed')
    expect(dropdown.className).toContain('z-[100]')
  })

  it('closes on Escape and returns focus to trigger', async () => {
    render(
      <MemoryRouter>
        <UserProfileMenu />
      </MemoryRouter>,
    )

    const trigger = screen.getByRole('button', { name: /user profile/i })
    fireEvent.click(trigger)
    expect(screen.getByTestId('avatar-menu-dropdown')).toBeInTheDocument()
    fireEvent.keyDown(document, { key: 'Escape' })
    await waitFor(() => {
      expect(screen.queryByTestId('avatar-menu-dropdown')).toBeNull()
    })
    await waitFor(() => {
      expect(document.activeElement).toBe(trigger)
    })
  })

  it('closes on outside click without closing on inside click', async () => {
    render(
      <MemoryRouter>
        <div data-testid="outside-area">outside</div>
        <UserProfileMenu />
      </MemoryRouter>,
    )

    const trigger = screen.getByRole('button', { name: /user profile/i })
    fireEvent.click(trigger)
    fireEvent.mouseDown(screen.getByTestId('avatar-menu-dropdown'))
    expect(screen.getByTestId('avatar-menu-dropdown')).toBeInTheDocument()
    fireEvent.mouseDown(screen.getByTestId('outside-area'))
    await waitFor(() => {
      expect(screen.queryByTestId('avatar-menu-dropdown')).toBeNull()
    })
  })

  it('closes on browser back (popstate) and returns focus to trigger', async () => {
    render(
      <MemoryRouter>
        <UserProfileMenu />
      </MemoryRouter>,
    )

    const trigger = screen.getByRole('button', { name: /user profile/i })
    fireEvent.click(trigger)
    expect(screen.getByTestId('avatar-menu-dropdown')).toBeInTheDocument()
    act(() => {
      window.dispatchEvent(new PopStateEvent('popstate'))
    })
    await waitFor(() => {
      expect(screen.queryByTestId('avatar-menu-dropdown')).toBeNull()
    })
    await waitFor(() => {
      expect(document.activeElement).toBe(trigger)
    })
  })

  it('supports keyboard focus order (ArrowDown/ArrowUp/Tab out) and returns focus to avatar', async () => {
    render(
      <MemoryRouter>
        <UserProfileMenu />
      </MemoryRouter>,
    )

    const trigger = screen.getByRole('button', { name: /user profile/i })
    fireEvent.click(trigger)

    const profileBtn = screen.getByTestId('avatar-menu-profile-btn')
    const signOutBtn = screen.getByTestId('avatar-menu-signout-btn')

    await waitFor(() => {
      expect(document.activeElement).toBe(profileBtn)
    })

    fireEvent.keyDown(document, { key: 'End' })
    expect(document.activeElement).toBe(signOutBtn)

    fireEvent.keyDown(document, { key: 'Home' })
    expect(document.activeElement).toBe(profileBtn)

    // Shift+Tab on first item closes menu & returns focus
    fireEvent.keyDown(document, { key: 'Tab', shiftKey: true })
    await waitFor(() => {
      expect(screen.queryByTestId('avatar-menu-dropdown')).toBeNull()
    })
    await waitFor(() => {
      expect(document.activeElement).toBe(trigger)
    })
  })

  it('repositions on scroll, resize, and orientationchange events and stays clamped inside viewport', () => {
    render(
      <MemoryRouter>
        <UserProfileMenu />
      </MemoryRouter>,
    )

    const trigger = screen.getByRole('button', { name: /user profile/i })
    let rectTop = 10
    let rectBottom = 54
    let rectRight = 380

    vi.spyOn(trigger, 'getBoundingClientRect').mockImplementation(
      () =>
        ({
          top: rectTop,
          bottom: rectBottom,
          left: rectRight - 44,
          right: rectRight,
          width: 44,
          height: 44,
          x: rectRight - 44,
          y: rectTop,
          toJSON: () => ({}),
        }) as DOMRect,
    )

    fireEvent.click(trigger)
    const dropdown = screen.getByTestId('avatar-menu-dropdown')
    expect(dropdown.style.top).toBe('60px')

    // Scroll shifts trigger
    rectTop = 100
    rectBottom = 144
    act(() => {
      window.dispatchEvent(new Event('scroll'))
    })
    expect(dropdown.style.top).toBe('150px')

    // Resize shifts right edge and clamps within narrow viewport
    Object.defineProperty(window, 'innerWidth', { writable: true, configurable: true, value: 320 })
    rectRight = 312
    act(() => {
      window.dispatchEvent(new Event('resize'))
    })
    expect(parseFloat(dropdown.style.left)).toBeGreaterThanOrEqual(8)
    expect(parseFloat(dropdown.style.left) + parseFloat(dropdown.style.width)).toBeLessThanOrEqual(312)

    // Orientation change recalculates maxHeight
    Object.defineProperty(window, 'innerHeight', { writable: true, configurable: true, value: 360 })
    rectBottom = 60
    act(() => {
      window.dispatchEvent(new Event('orientationchange'))
    })
    expect(dropdown.style.top).toBe('66px')
    expect(parseFloat(dropdown.style.maxHeight)).toBe(360 - 66 - 8)
  })
})
