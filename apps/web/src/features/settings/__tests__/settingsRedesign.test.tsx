import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, fireEvent, waitFor, cleanup } from '@testing-library/react'
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom'
import React from 'react'

const mockSignOut = vi.fn()
const mockSignOutAll = vi.fn()
const mockConfirmDialog = vi.fn()

vi.mock('../../../pwa/register', () => ({
  registerSW: () => {},
  applyUpdate: async () => {},
  registerPeriodicSync: async () => {},
  initPWA: () => {},
  applyServiceWorkerUpdate: async () => {},
}))

vi.mock('../../../ui/confirmStore', async () => {
  const actual = await vi.importActual<typeof import('../../../ui/confirmStore')>(
    '../../../ui/confirmStore',
  )
  return {
    ...actual,
    confirmDialog: (...args: unknown[]) => mockConfirmDialog(...args),
  }
})

import i18n, { ensureLocaleChunks } from '../../../i18n/i18n'
import { useAuthStore } from '../../auth/stores/authStore'
import { useAppLockStore } from '../../auth/stores/appLockStore'
import { useSettingsStore } from '../stores/settingsStore'
import { UserProfileMenu } from '../../auth/components/UserProfileMenu'
import SettingsScreen from '../screens/SettingsScreen'
import { DataSyncSection } from '../sections/DataSyncSection'
import { NotificationsSection } from '../sections/NotificationsSection'
import { PrivacySecuritySection } from '../sections/PrivacySecuritySection'
import { AboutSection } from '../sections/AboutSection'
import {
  getVisibleRowIdsForQuery,
  getVisibleSettingsSections,
  resolveSettingsSection,
  type SettingsVisibilityContext,
} from '../config/settingsRegistry'

const BASE_CTX: SettingsVisibilityContext = {
  isAndroid: false,
  isAdmin: false,
  hasPin: false,
  isBiometricSupported: false,
  changeEmailEnabled: false,
  folderBackupSupported: true,
  hasEmailPassword: true,
  isOnline: true,
}

function mockDesktopMatchMedia(desktop: boolean) {
  Object.defineProperty(window, 'matchMedia', {
    writable: true,
    configurable: true,
    value: vi.fn().mockImplementation((query: string) => ({
      matches: query.includes('min-width: 1024px') ? desktop : false,
      media: query,
      onchange: null,
      addListener: vi.fn(),
      removeListener: vi.fn(),
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      dispatchEvent: vi.fn(),
    })),
  })
}

function seedSignedInUser(isAdmin = false) {
  const now = '2026-12-30T00:00:00.000Z'
  useAuthStore.setState({
    session: {
      access_token: 'tok',
      refresh_token: 'ref',
      user: {
        id: 'u-redesign',
        email: 'alice@example.com',
        app_metadata: isAdmin ? { role: 'admin', providers: ['email'] } : { providers: ['email'] },
        user_metadata: { full_name: 'Alice Redesign' },
        identities: [{ provider: 'email' }],
      },
    } as never,
    profile: {
      id: 'u-redesign',
      userId: 'u-redesign',
      displayName: 'Alice Redesign',
      username: 'alice_01',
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
    signOut: mockSignOut,
    signOutAll: mockSignOutAll,
  })
}

describe('Settings redesign registry, links, offline states, dirty guard, and sign-out warnings', () => {
  beforeEach(() => {
    cleanup()
    vi.clearAllMocks()
    mockConfirmDialog.mockReset()
    vi.stubEnv('VITE_ENABLE_CHANGE_EMAIL', 'false')
    Object.defineProperty(navigator, 'onLine', { configurable: true, value: true })
    mockDesktopMatchMedia(true)
    seedSignedInUser(false)
  })

  afterEach(() => {
    vi.unstubAllEnvs()
  })

  it('maps every legacy and new ?tab= value and excludes hidden rows from UI and search', () => {
    expect(resolveSettingsSection('basic')).toBe('preferences')
    expect(resolveSettingsSection('advanced')).toBe('transactions')
    expect(resolveSettingsSection('security')).toBe('privacy')
    expect(resolveSettingsSection('data')).toBe('data')
    expect(resolveSettingsSection('about')).toBe('about')
    expect(resolveSettingsSection('profile')).toBe('profile')
    expect(resolveSettingsSection('notifications')).toBe('notifications')
    expect(resolveSettingsSection(null)).toBeNull()

    // Flagged-off change email and web-only bill alerts are excluded from both sections and search
    const hiddenSections = getVisibleSettingsSections(BASE_CTX)
    const hiddenIds = new Set(hiddenSections.flatMap((s) => s.rows.map((r) => r.id)))
    expect(hiddenIds.has('profile-change-email')).toBe(false)
    expect(hiddenIds.has('notif-bills')).toBe(false)
    expect(hiddenIds.has('sec-auto-lock')).toBe(false)
    expect(hiddenIds.has('sec-biometric')).toBe(false)

    expect(getVisibleRowIdsForQuery(BASE_CTX, 'change email').has('profile-change-email')).toBe(false)
    expect(getVisibleRowIdsForQuery(BASE_CTX, 'emi alerts').has('notif-bills')).toBe(false)

    // When enabled on Android with PIN + biometrics, all become visible & searchable
    const fullCtx: SettingsVisibilityContext = {
      ...BASE_CTX,
      isAndroid: true,
      hasPin: true,
      isBiometricSupported: true,
      changeEmailEnabled: true,
    }
    expect(getVisibleRowIdsForQuery(fullCtx, 'change email').has('profile-change-email')).toBe(true)
    expect(getVisibleRowIdsForQuery(fullCtx, 'emi').has('notif-bills')).toBe(true)
    expect(getVisibleRowIdsForQuery(fullCtx, 'biometric').has('sec-biometric')).toBe(true)
  })

  it('keeps server-only rows visible offline and disables them with "Needs internet"', async () => {
    vi.stubEnv('VITE_ENABLE_CHANGE_EMAIL', 'true')
    Object.defineProperty(navigator, 'onLine', { configurable: true, value: false })

    const profileView = render(
      <MemoryRouter initialEntries={['/settings?tab=profile']}>
        <SettingsScreen />
      </MemoryRouter>,
    )

    expect(screen.getByTestId('profile-password-btn')).toBeDisabled()
    expect(screen.getByTestId('profile-delete-btn')).toBeDisabled()
    expect(screen.getByTestId('open-change-email-btn')).toBeDisabled()
    expect(screen.getAllByText(/Needs internet/i).length).toBeGreaterThanOrEqual(3)

    // Username sub-page keeps claim action visible and disabled offline
    fireEvent.click(screen.getByTestId('settings-profile-username'))
    expect(await screen.findByTestId('claim-username-btn')).toBeDisabled()
    fireEvent.click(screen.getByTestId('settings-subpage-back'))

    // Photo sub-page stays enabled offline (queues locally)
    fireEvent.click(await screen.findByTestId('profile-photo-row'))
    expect(await screen.findByRole('button', { name: /Upload Photo/i })).not.toBeDisabled()
    profileView.unmount()

    const privacyView = render(
      <MemoryRouter initialEntries={['/settings?tab=privacy']}>
        <SettingsScreen />
      </MemoryRouter>,
    )
    expect(await screen.findByTestId('sign-out-all-btn')).toBeDisabled()
    privacyView.unmount()

    render(
      <MemoryRouter initialEntries={['/settings?tab=data']}>
        <SettingsScreen />
      </MemoryRouter>,
    )
    expect(await screen.findByTestId('sync-now-btn')).toBeDisabled()
  })

  it('warns before discarding unsaved inline Profile edits when switching sections', async () => {
    mockConfirmDialog.mockResolvedValueOnce(false).mockResolvedValueOnce(true)

    render(
      <MemoryRouter initialEntries={['/settings?tab=profile']}>
        <SettingsScreen />
      </MemoryRouter>,
    )

    fireEvent.click(screen.getByTestId('profile-name-row'))
    const nameInput = await screen.findByLabelText(/Full Name/i)
    fireEvent.change(nameInput, { target: { value: 'Unsaved Name' } })

    fireEvent.click(screen.getByTestId('settings-nav-preferences'))
    await waitFor(() => {
      expect(mockConfirmDialog).toHaveBeenCalledWith(
        expect.objectContaining({ title: 'Unsaved profile changes' }),
      )
    })
    // User chose "Keep editing" -> stays on Profile with unsaved text
    expect((screen.getByLabelText(/Full Name/i) as HTMLInputElement).value).toBe('Unsaved Name')

    // Second attempt: user chooses "Discard changes" -> navigates to Preferences
    fireEvent.click(screen.getByTestId('settings-nav-preferences'))
    await waitFor(() => {
      expect(screen.getByRole('heading', { name: /Preferences/i })).toBeInTheDocument()
    })
  })

  it('shows unsynced-changes confirmation on Avatar menu, Profile Sign Out, and Sign Out Everywhere', async () => {
    mockSignOut.mockResolvedValue({ ok: false, pending: 3 })
    mockSignOutAll.mockResolvedValue({ ok: false, pending: 2 })
    // User cancels the unsynced-changes warning each time
    mockConfirmDialog.mockResolvedValueOnce(false) // Avatar menu
    mockConfirmDialog.mockResolvedValueOnce(false) // Profile Sign Out
    mockConfirmDialog.mockResolvedValueOnce(true)  // Sign Out Everywhere initial confirm
    mockConfirmDialog.mockResolvedValueOnce(false) // Sign Out Everywhere unsynced warning

    // 1. Avatar menu (shows only name + @username, Admin only for admins, and Sign out)
    const { unmount } = render(
      <MemoryRouter>
        <UserProfileMenu />
      </MemoryRouter>,
    )
    fireEvent.click(screen.getByRole('button', { name: /user profile/i }))
    expect(screen.getByTestId('avatar-menu-profile-btn').textContent).toContain('Alice Redesign')
    expect(screen.getByTestId('avatar-menu-profile-btn').textContent).toContain('@alice_01')
    expect(screen.queryByTestId('avatar-menu-admin-btn')).toBeNull()
    expect(screen.queryByRole('menuitem', { name: /Edit Profile/i })).toBeNull()
    expect(screen.queryByRole('menuitem', { name: /^Settings$/i })).toBeNull()
    expect(screen.queryByRole('menuitem', { name: /Help/i })).toBeNull()

    fireEvent.click(screen.getByTestId('avatar-menu-signout-btn'))
    await waitFor(() => {
      expect(mockConfirmDialog).toHaveBeenCalledWith(
        expect.objectContaining({ title: 'Unsynced changes', message: expect.stringContaining('3 change(s)') }),
      )
    })
    expect(mockSignOut).toHaveBeenCalledTimes(1)
    unmount()

    // 2. Profile Sign Out
    const pView = render(
      <MemoryRouter initialEntries={['/settings?tab=profile']}>
        <SettingsScreen />
      </MemoryRouter>,
    )
    fireEvent.click(screen.getByTestId('profile-sign-out-btn'))
    await waitFor(() => {
      expect(mockSignOut).toHaveBeenCalledTimes(2)
    })
    pView.unmount()

    // 3. Privacy & Security Sign Out Everywhere
    render(
      <MemoryRouter initialEntries={['/settings?tab=privacy']}>
        <SettingsScreen />
      </MemoryRouter>,
    )
    fireEvent.click(screen.getByTestId('sign-out-all-btn'))
    await waitFor(() => {
      expect(mockConfirmDialog).toHaveBeenCalledWith(
        expect.objectContaining({ title: 'Unsynced changes', message: expect.stringContaining('2 change(s)') }),
      )
    })
    expect(mockSignOutAll).toHaveBeenCalledTimes(1)
  })

  it('shows Admin Dashboard in Avatar menu only for admins and routes legacy ?tab=security cleanly', async () => {
    seedSignedInUser(true)
    const { unmount } = render(
      <MemoryRouter>
        <UserProfileMenu />
      </MemoryRouter>,
    )
    fireEvent.click(screen.getByRole('button', { name: /user profile/i }))
    expect(screen.getByTestId('avatar-menu-admin-btn')).toBeInTheDocument()
    unmount()

    render(
      <MemoryRouter initialEntries={['/settings?tab=security']}>
        <Routes>
          <Route path="/settings" element={<SettingsScreen />} />
        </Routes>
      </MemoryRouter>,
    )
    expect(await screen.findByRole('heading', { name: /Privacy & Security/i })).toBeInTheDocument()
  })

  it('redirects hidden, unavailable, or unknown sub-page URLs back to their section', async () => {
    useSettingsStore.setState({ dailyReminderEnabled: false })
    useAppLockStore.setState({ isReady: true, hasPin: false, isLocked: false, autoLockMinutes: 5 })

    function LocationSpy() {
      const loc = useLocation()
      return <div data-testid="location-spy">{`${loc.pathname}${loc.search}`}</div>
    }

    const cases = [
      { initial: '/settings?tab=privacy&sub=auto-lock', expected: '/settings?tab=privacy' },
      { initial: '/settings?tab=notifications&sub=reminder-time', expected: '/settings?tab=notifications' },
      { initial: '/settings?tab=notifications&sub=bills', expected: '/settings?tab=notifications' },
      { initial: '/settings?tab=preferences&sub=nonexistent', expected: '/settings?tab=preferences' },
      { initial: '/settings?tab=data&sub=auto-backup', expected: '/settings?tab=data' },
    ]

    for (const c of cases) {
      const view = render(
        <MemoryRouter initialEntries={[c.initial]}>
          <LocationSpy />
          <Routes>
            <Route path="/settings" element={<SettingsScreen />} />
          </Routes>
        </MemoryRouter>,
      )
      await waitFor(() => {
        expect(screen.getByTestId('location-spy').textContent).toBe(c.expected)
      })
      view.unmount()
    }
  })

  it('allows auto-lock sub-page when PIN is set and still enforces the Verify Current PIN challenge', async () => {
    useAppLockStore.setState({ isReady: true, hasPin: true, isLocked: false, autoLockMinutes: 5 })
    const updateSpy = vi
      .spyOn(useAppLockStore.getState(), 'updateAutoLockMinutes')
      .mockResolvedValue({ success: false, error: 'pin_required' })

    render(
      <MemoryRouter initialEntries={['/settings?tab=privacy&sub=auto-lock']}>
        <Routes>
          <Route path="/settings" element={<SettingsScreen />} />
        </Routes>
      </MemoryRouter>,
    )

    const option = await screen.findByTestId('autolock-option-15')
    fireEvent.click(option)

    await waitFor(() => {
      expect(updateSpy).toHaveBeenCalledWith(15)
    })
    expect(await screen.findByText(/Verify Current PIN/i)).toBeInTheDocument()
    updateSpy.mockRestore()
  })

  it('translates every sync status and browser push permission in EN and HI without raw values', async () => {
    const syncCases: Array<[string, string, string]> = [
      ['synced', 'Synced', 'समन्वयित'],
      ['syncing', 'Syncing…', 'समन्वयित हो रहा है…'],
      ['pending', '3 pending', '3 लंबित'],
      ['offline', 'Offline', 'ऑफ़लाइन'],
      ['error', 'Sync error (retrying)', 'समन्वय त्रुटि (पुनः प्रयास)'],
      ['auth_required', 'Sign in required', 'साइन इन आवश्यक'],
      ['suspended', 'Account suspended', 'खाता निलंबित'],
    ]
    const pushCases: Array<[NotificationPermission, string, string]> = [
      ['granted', 'Allowed', 'अनुमति है'],
      ['denied', 'Blocked', 'अवरुद्ध'],
      ['default', 'Not asked yet', 'अभी तक नहीं पूछा गया'],
    ]

    try {
      for (const [lang, idx] of [
        ['en', 1],
        ['hi', 2],
      ] as const) {
        await i18n.changeLanguage(lang)
        await ensureLocaleChunks(['settings'])
        for (const c of syncCases) {
          const view = render(
            <MemoryRouter>
              <DataSyncSection
                visibleRowIds={new Set(['data-sync'])}
                isOnline={true}
                syncStatus={c[0]}
                lastSyncAt={null}
                pendingCount={3}
                onManualSync={vi.fn()}
                syncReceiptPhotos={false}
                onToggleSyncReceiptPhotos={vi.fn()}
                onOpenEncModal={vi.fn()}
                isExporting={false}
                onFullExport={vi.fn()}
                onRestoreBackupFile={vi.fn()}
                onOpenDuplicateScanner={vi.fn()}
                deletedTxCount={0}
              />
            </MemoryRouter>,
          )
          expect(screen.getByTestId('data-sync-status-badge').textContent).toBe(c[idx])
          expect(screen.getByTestId('data-sync-status-badge').textContent).not.toBe('auth_required')
          view.unmount()
        }

        for (const p of pushCases) {
          const view = render(
            <NotificationsSection
              visibleRowIds={new Set(['notif-daily'])}
              dailyReminderEnabled={true}
              dailyReminderTime="20:00"
              onToggleDailyReminder={vi.fn()}
              onDailyReminderTimeChange={vi.fn()}
              billAlertsEnabled={false}
              onToggleBillAlerts={vi.fn()}
              showBillAlerts={false}
              notificationsDisabled={false}
              pushSupported={true}
              pushPermission={p[0]}
              backupReminderDays={0}
              setBackupReminderDays={vi.fn()}
              lastBackupAt={null}
              reconcileReminderDays={0}
              setReconcileReminderDays={vi.fn()}
            />,
          )
          expect(view.container.textContent).toContain(p[idx])
          expect(view.container.textContent).not.toMatch(/:\s*(granted|denied|default)\b/)
          view.unmount()
        }
      }
    } finally {
      await i18n.changeLanguage('en')
    }
  })

  it('uses plain description for Sign Out Everywhere and keeps Advanced heading outside the card', () => {
    const pView = render(
      <PrivacySecuritySection
        visibleRowIds={new Set(['sec-sign-out-all'])}
        isOnline={true}
        hideBalances={false}
        setHideBalances={vi.fn()}
        hasPin={false}
        onOpenPinModal={vi.fn()}
        onRemovePin={vi.fn()}
        autoLockMinutes={5}
        onAutoLockChange={vi.fn()}
        isBiometricSupported={false}
        hasBiometric={false}
        biometricBusy={false}
        onToggleBiometric={vi.fn()}
        onSignOutAll={vi.fn()}
      />,
    )
    expect(pView.getByText('Signs you out from all active devices and sessions.')).toBeInTheDocument()
    expect(pView.queryByText('Sign out from all active devices and sessions?')).toBeNull()
    pView.unmount()

    const aView = render(
      <MemoryRouter>
        <AboutSection
          visibleRowIds={new Set(['about-diagnostics'])}
          appVersion="1.9.0"
          onOpenDiagnostics={vi.fn()}
        />
      </MemoryRouter>,
    )
    const heading = aView.getByRole('heading', { name: 'Advanced' })
    expect(heading.closest('[class*="bg-surface"]')).toBeNull()
    aView.unmount()
  })
})
