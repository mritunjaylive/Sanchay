import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { render, fireEvent, waitFor, cleanup } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import React from 'react'

const rpcMock = vi.fn()
const invokeMock = vi.fn()

vi.mock('../../../pwa/register', () => ({
  registerSW: () => {},
  applyUpdate: async () => {},
  registerPeriodicSync: async () => {},
  initPWA: () => {},
  applyServiceWorkerUpdate: async () => {},
}))

vi.mock('../../../lib/supabase', () => ({
  supabase: {
    rpc: rpcMock,
    functions: { invoke: invokeMock },
  },
}))

import i18n from '../../../i18n/i18n'
import { db } from '../../../db/db'
import { useAuthStore } from '../stores/authStore'
import { UsernameField } from '../components/UsernameField'
import { UsernameLookupDialog } from '../components/UsernameLookupDialog'
import { UserProfileMenu } from '../components/UserProfileMenu'

const USER_ID = '11111111-1111-4111-8111-111111111111'

function seedAuthProfile(overrides?: Partial<{ username: string | null; usernameChangedAt: string | null }>) {
  const now = '2026-12-28T00:00:00.000Z'
  const profile = {
    id: USER_ID,
    userId: USER_ID,
    displayName: 'Alice Tester',
    username: overrides?.username ?? null,
    usernameChangedAt: overrides?.usernameChangedAt ?? null,
    avatarPath: null,
    avatarUpdatedAt: null,
    baseCurrency: 'INR',
    locale: 'en-IN',
    timeZone: 'Asia/Kolkata',
    theme: 'system' as const,
    accent: 'emerald',
    defaultAccountId: null,
    hideBalances: false,
    weekStart: 1,
    monthStartDay: 1,
    onboardedAt: now,
    notificationPrefs: {},
    createdAt: now,
    updatedAt: now,
    deletedAt: null,
    serverSeq: 1,
    version: 1,
  }
  useAuthStore.setState({
    session: {
      access_token: 'tok',
      refresh_token: 'ref',
      expires_in: 3600,
      token_type: 'bearer',
      user: {
        id: USER_ID,
        email: 'alice@example.com',
        app_metadata: {},
        user_metadata: { full_name: 'Alice Tester' },
        aud: 'authenticated',
        created_at: now,
      },
    } as never,
    profile,
  })
  return profile
}

describe('UsernameField, UsernameLookupDialog, and UserProfileMenu', () => {
  beforeEach(async () => {
    await db.wipeAll()
    rpcMock.mockReset()
    invokeMock.mockReset()
    Object.defineProperty(navigator, 'onLine', { configurable: true, value: true })
  })

  afterEach(() => {
    cleanup()
    vi.restoreAllMocks()
  })

  it('claims a username via confirmation dialog and RPC, persisting to Dexie + authStore without outbox push', async () => {
    const profile = seedAuthProfile()
    await db.profiles.put(profile)

    rpcMock.mockResolvedValueOnce({
      data: {
        ok: true,
        username: 'alice_01',
        usernameChangedAt: '2026-12-28T10:00:00.000Z',
        nextEligibleAt: '2027-03-28T10:00:00.000Z',
      },
      error: null,
    })

    const view = render(<UsernameField />)
    fireEvent.change(view.getByLabelText('Username'), { target: { value: '@Alice_01' } })
    fireEvent.click(view.getByTestId('claim-username-btn'))

    // Dialog opens BEFORE any server call
    const dialog = view.getByTestId('username-confirm-dialog')
    expect(dialog).toBeTruthy()
    expect(view.getByTestId('username-confirm-old').textContent).toBe('None')
    expect(view.getByTestId('username-confirm-new').textContent).toBe('@alice_01')
    expect(dialog.textContent).toMatch(/90 days/i)
    expect(dialog.textContent).toMatch(/never given to anyone else/i)
    expect(rpcMock).not.toHaveBeenCalled()

    // Confirm submits the RPC once
    fireEvent.click(view.getByTestId('username-confirm-submit'))

    await waitFor(() => {
      expect(view.getByTestId('username-success').textContent).toContain('@alice_01')
    })

    expect(rpcMock).toHaveBeenCalledTimes(1)
    expect(rpcMock).toHaveBeenCalledWith('claim_or_change_username', { p_username: 'alice_01' })
    expect(useAuthStore.getState().profile?.username).toBe('alice_01')
    expect((await db.profiles.get(USER_ID))?.username).toBe('alice_01')
    expect(await db.outbox.count()).toBe(0)
  })

  it('cancelling the confirm dialog makes zero server calls and does not open for unchanged or invalid names', async () => {
    const oldChangedAt = '2026-01-01T00:00:00.000Z'
    const profile = seedAuthProfile({ username: 'alice_01', usernameChangedAt: oldChangedAt })
    await db.profiles.put(profile)

    const view = render(<UsernameField />)

    // Unchanged name keeps button disabled and opens no dialog
    expect(view.getByTestId('claim-username-btn').hasAttribute('disabled')).toBe(true)
    fireEvent.click(view.getByTestId('claim-username-btn'))
    expect(view.queryByTestId('username-confirm-dialog')).toBeNull()

    // Invalid format keeps button disabled and opens no dialog
    fireEvent.change(view.getByLabelText('Username'), { target: { value: '12' } })
    expect(view.getByTestId('claim-username-btn').hasAttribute('disabled')).toBe(true)
    fireEvent.click(view.getByTestId('claim-username-btn'))
    expect(view.queryByTestId('username-confirm-dialog')).toBeNull()

    // Valid new name opens dialog showing both old and new usernames
    fireEvent.change(view.getByLabelText('Username'), { target: { value: 'alice_02' } })
    fireEvent.click(view.getByTestId('claim-username-btn'))

    const dialog = view.getByTestId('username-confirm-dialog')
    expect(view.getByTestId('username-confirm-old').textContent).toBe('@alice_01')
    expect(view.getByTestId('username-confirm-new').textContent).toBe('@alice_02')
    const expectedDate = new Date(Date.now() + 90 * 24 * 60 * 60 * 1000).toLocaleDateString(
      i18n.language || 'en-IN',
      {
        year: 'numeric',
        month: 'short',
        day: 'numeric',
      },
    )
    expect(dialog.textContent).toContain(expectedDate)
    expect(dialog.textContent).toMatch(/old username @alice_01 will never be given to anyone else/i)
    expect(rpcMock).not.toHaveBeenCalled()

    // Clicking "Go back" closes dialog with zero RPC calls and preserves input
    fireEvent.click(view.getByTestId('username-confirm-cancel'))
    expect(view.queryByTestId('username-confirm-dialog')).toBeNull()
    expect(rpcMock).not.toHaveBeenCalled()
    expect((view.getByLabelText('Username') as HTMLInputElement).value).toBe('alice_02')
  })

  it('shows neutral error for unavailable name and rate-limit error', async () => {
    const profile = seedAuthProfile()
    await db.profiles.put(profile)

    rpcMock
      .mockResolvedValueOnce({ data: { ok: false, error: 'not_available' }, error: null })
      .mockResolvedValueOnce({ data: { ok: false, error: 'rate_limited' }, error: null })

    const view = render(<UsernameField />)
    fireEvent.change(view.getByLabelText('Username'), { target: { value: 'adm1n' } })
    fireEvent.click(view.getByTestId('claim-username-btn'))
    fireEvent.click(view.getByTestId('username-confirm-submit'))

    await waitFor(() => {
      expect(view.getByTestId('username-error').textContent).toMatch(/not available/i)
    })

    fireEvent.change(view.getByLabelText('Username'), { target: { value: 'validname' } })
    fireEvent.click(view.getByTestId('claim-username-btn'))
    fireEvent.click(view.getByTestId('username-confirm-submit'))

    await waitFor(() => {
      expect(view.getByTestId('username-error').textContent).toMatch(/too many/i)
    })
  })

  it('disables claim when offline or within 90-day cooldown', () => {
    seedAuthProfile({
      username: 'alice_01',
      usernameChangedAt: new Date().toISOString(),
    })

    const cooldownView = render(<UsernameField />)
    expect(cooldownView.getByTestId('claim-username-btn').hasAttribute('disabled')).toBe(true)
    expect(cooldownView.container.textContent).toMatch(/change your username again/i)
    cooldownView.unmount()

    Object.defineProperty(navigator, 'onLine', { configurable: true, value: false })
    seedAuthProfile({ username: null, usernameChangedAt: null })
    const offlineView = render(<UsernameField />)
    expect(offlineView.getByTestId('claim-username-btn').hasAttribute('disabled')).toBe(true)
    expect(offlineView.container.textContent).toMatch(/connect to the internet/i)
  })

  it('looks up an exact username via Edge Function without exposing email or user ID', async () => {
    seedAuthProfile()
    invokeMock
      .mockResolvedValueOnce({
        data: {
          ok: true,
          found: true,
          username: 'bob_99',
          displayName: 'Bob Builder',
          avatarUrl: null,
          avatarUpdatedAt: null,
        },
        error: null,
      })
      .mockResolvedValueOnce({
        data: { ok: false, error: 'rate_limited' },
        error: null,
      })

    const view = render(<UsernameLookupDialog isOpen={true} onClose={vi.fn()} />)
    fireEvent.change(view.getByLabelText('Username'), { target: { value: '@Bob_99' } })
    fireEvent.click(view.getByTestId('username-lookup-submit'))

    await waitFor(() => {
      expect(view.getByTestId('username-lookup-found')).toBeTruthy()
    })

    expect(invokeMock).toHaveBeenCalledWith('lookup-username', { body: { username: 'bob_99' } })
    const cardText = view.getByTestId('username-lookup-found').textContent ?? ''
    expect(cardText).toContain('Bob Builder')
    expect(cardText).toContain('@bob_99')
    expect(cardText).not.toContain('@example.com')
    expect(cardText).not.toContain(USER_ID)

    fireEvent.change(view.getByLabelText('Username'), { target: { value: 'other_user' } })
    fireEvent.click(view.getByTestId('username-lookup-submit'))

    await waitFor(() => {
      expect(view.getByTestId('username-lookup-error').textContent).toMatch(/too many/i)
    })
  })

  it('shows @username in UserProfileMenu and keeps Find a user out of the menu', () => {
    seedAuthProfile({ username: 'alice_01', usernameChangedAt: '2026-12-28T00:00:00.000Z' })
    const view = render(
      <MemoryRouter>
        <UserProfileMenu />
      </MemoryRouter>,
    )

    fireEvent.click(view.getByRole('button', { name: /user profile/i }))
    expect(document.body.textContent).toContain('@alice_01')
    expect(document.body.querySelector('[data-testid="open-username-lookup-btn"]')).toBeNull()
  })
})
