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
    Object.defineProperty(window, 'matchMedia', {
      writable: true,
      configurable: true,
      value: vi.fn().mockImplementation((query: string) => ({
        matches: query.includes('min-width: 1024px'),
        media: query,
        onchange: null,
        addListener: vi.fn(),
        removeListener: vi.fn(),
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
        dispatchEvent: vi.fn(),
      })),
    })
  })

  it('resets active section to Preferences on desktop when navigating from /settings?tab=data to /settings', async () => {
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
      expect(screen.getByRole('heading', { name: /Data & Sync/i })).toBeInTheDocument()
    })

    fireEvent.click(screen.getByRole('button', { name: 'Go bare settings' }))

    await waitFor(() => {
      expect(screen.getByRole('heading', { name: /Preferences/i })).toBeInTheDocument()
    })
    expect(screen.queryByRole('heading', { name: /Data & Sync/i })).toBeNull()
  })
})
