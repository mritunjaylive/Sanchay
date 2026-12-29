import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent, waitFor, cleanup } from '@testing-library/react'
import { MemoryRouter, Route, Routes, useNavigate } from 'react-router-dom'
import React from 'react'

vi.mock('../../../pwa/register', () => ({
  registerSW: () => {},
  applyUpdate: async () => {},
  registerPeriodicSync: async () => {},
  initPWA: () => {},
  applyServiceWorkerUpdate: async () => {},
}))

import '../../../i18n/i18n'
import SettingsScreen from '../screens/SettingsScreen'

function BareSettingsButton() {
  const navigate = useNavigate()
  return (
    <button type="button" onClick={() => navigate('/settings')}>
      Go bare settings
    </button>
  )
}

describe('SettingsScreen URL tab synchronization', () => {
  beforeEach(() => {
    cleanup()
  })

  it('resets activeTab to basic when navigating from /settings?tab=data to /settings', async () => {
    render(
      <MemoryRouter initialEntries={['/settings?tab=data']}>
        <Routes>
          <Route
            path="/settings"
            element={
              <>
                <BareSettingsButton />
                <SettingsScreen />
              </>
            }
          />
        </Routes>
      </MemoryRouter>,
    )

    await waitFor(() => {
      expect(screen.getByRole('heading', { name: /Cloud Sync & Data Backup/i })).toBeInTheDocument()
    })

    fireEvent.click(screen.getByRole('button', { name: 'Go bare settings' }))

    await waitFor(() => {
      expect(screen.getByRole('heading', { name: /Basic Preferences/i })).toBeInTheDocument()
    })
    expect(screen.queryByRole('heading', { name: /Cloud Sync & Data Backup/i })).toBeNull()
  })
})
