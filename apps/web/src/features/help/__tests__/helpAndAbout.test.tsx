import { describe, it, expect, beforeEach, vi } from 'vitest'
import { render, screen, fireEvent } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { readFileSync } from 'node:fs'
import path from 'node:path'

const mockInsert = vi.fn(async () => ({ error: null }))
vi.mock('../../../lib/supabase', () => ({
  supabase: {
    from: vi.fn(() => ({
      select: vi.fn(() => ({
        eq: vi.fn(() => ({
          order: vi.fn(async () => ({ data: [], error: null })),
        })),
      })),
      insert: mockInsert,
    })),
  },
}))

vi.mock('../../../pwa/register', () => ({
  registerSW: () => {},
  applyUpdate: async () => {},
  registerPeriodicSync: async () => {},
  initPWA: () => {},
  applyServiceWorkerUpdate: async () => {},
}))

import '../../../i18n/i18n'
import { useAuthStore } from '../../auth/stores/authStore'
import HelpScreen from '../screens/HelpScreen'
import SettingsScreen from '../../settings/screens/SettingsScreen'

describe('Version consistency and Sanchay project contact email', () => {
  beforeEach(() => {
    useAuthStore.setState({ session: null })
  })

  it('keeps package.json versions aligned with __APP_VERSION__', () => {
    const repoRoot = path.resolve(process.cwd(), '../..')
    const rootPkg = JSON.parse(readFileSync(path.join(repoRoot, 'package.json'), 'utf8')) as {
      version: string
    }
    const webPkg = JSON.parse(readFileSync(path.join(process.cwd(), 'package.json'), 'utf8')) as {
      version: string
    }
    const sharedPkg = JSON.parse(
      readFileSync(path.join(repoRoot, 'packages/shared/package.json'), 'utf8'),
    ) as { version: string }

    expect(rootPkg.version).toMatch(/^\d+\.\d+\.\d+(-[0-9A-Za-z.-]+)?$/)
    expect(webPkg.version).toBe(rootPkg.version)
    expect(sharedPkg.version).toBe(rootPkg.version)
    expect(__APP_VERSION__).toBe(webPkg.version)
  })

  it('shows sanchay@mritunjaylive.in in Help FAQ, omits About tab, and redirects /help?tab=about to Settings About', async () => {
    const { unmount } = render(
      <MemoryRouter>
        <HelpScreen />
      </MemoryRouter>,
    )

    // FAQ / Help tab shows project contact mail
    const faqContactLink = screen.getByRole('link', { name: 'sanchay@mritunjaylive.in' })
    expect(faqContactLink).toHaveAttribute('href', 'mailto:sanchay@mritunjaylive.in')

    // About tab is removed from HelpScreen
    expect(screen.queryByRole('button', { name: /About Sanchay/i })).toBeNull()

    // Updated Privacy & Terms wording
    fireEvent.click(screen.getByRole('button', { name: /Privacy Policy/i }))
    expect(
      screen.getByText(/Sanchay is designed to collect only the data needed to manage your finances and sync them\./i),
    ).toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: /Terms of Service/i }))
    expect(
      screen.getByText(/While Sanchay works offline on your device, cloud sync and web companion access depend on network connectivity and server maintenance\./i),
    ).toBeInTheDocument()

    unmount()

    // /help?tab=about redirects to /settings?tab=about with single support email and no developer email/handle
    render(
      <MemoryRouter initialEntries={['/help?tab=about']}>
        <Routes>
          <Route path="/help" element={<HelpScreen />} />
          <Route path="/settings" element={<SettingsScreen />} />
        </Routes>
      </MemoryRouter>,
    )

    const escapedVersion = __APP_VERSION__.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
    expect(await screen.findByText(new RegExp(`v${escapedVersion}`, 'i'))).toBeInTheDocument()
    expect(screen.getByText(/Track spending, budgets and dues\. Works offline and syncs when you're back online\./i)).toBeInTheDocument()
    expect(screen.getByText(/Made by Mritunjay Pandey · mritunjaylive\.in/i)).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Open' })).toHaveAttribute('href', 'mailto:sanchay@mritunjaylive.in')
    expect(screen.queryByText(/mritunjay@mritunjaylive\.in/i)).toBeNull()
    expect(screen.queryByText(/@mritunjaylive(?!\.in)/i)).toBeNull()
    expect(screen.queryByText(/github/i)).toBeNull()
  })

  it('renders Support & Tickets inside HelpScreen, allows submitting a ticket, and redirects /settings?tab=help', async () => {
    useAuthStore.setState({
      session: { user: { id: 'u-1', email: 'user@example.com' } } as never,
    })

    render(
      <MemoryRouter initialEntries={['/settings?tab=help']}>
        <Routes>
          <Route path="/settings" element={<SettingsScreen />} />
          <Route path="/help" element={<HelpScreen />} />
        </Routes>
      </MemoryRouter>,
    )

    // Redirected from /settings?tab=help -> /help?tab=support
    const contactLink = await screen.findByRole('link', { name: 'sanchay@mritunjaylive.in' })
    expect(contactLink).toHaveAttribute('href', 'mailto:sanchay@mritunjaylive.in')

    fireEvent.change(screen.getByPlaceholderText(/Subject/i), { target: { value: 'Sync help' } })
    fireEvent.change(screen.getByPlaceholderText(/Describe your issue/i), {
      target: { value: 'Testing ticket form inside /help' },
    })
    fireEvent.click(screen.getByRole('button', { name: /Submit Ticket/i }))
    expect(await screen.findByText(/Support ticket submitted/i)).toBeInTheDocument()

    expect(mockInsert).toHaveBeenCalledWith(
      expect.objectContaining({
        user_id: 'u-1',
        subject: 'Sync help',
        message: 'Testing ticket form inside /help',
      }),
    )
  })

  it('omits internal framework/stack jargon from user-facing Settings About, Help, and Onboarding copy while preserving unencrypted storage disclosure', () => {
    const stackPattern = /\b(dexie(?:\.js)?|supabase|indexeddb|react|vite|tailwind|capacitor|typescript)\b/i

    for (const lang of ['en', 'hi']) {
      const corePath = path.resolve(process.cwd(), 'src/i18n/locales', lang, 'core.json')
      const settingsPath = path.resolve(process.cwd(), 'src/i18n/locales', lang, 'settings.json')
      const core = JSON.parse(readFileSync(corePath, 'utf8')) as {
        settings?: Record<string, unknown>
        help: Record<string, unknown>
      }
      const settingsChunk = JSON.parse(readFileSync(settingsPath, 'utf8')) as {
        settings: Record<string, unknown>
        onboarding: Record<string, unknown>
      }
      const mergedSettings = { ...(core.settings ?? {}), ...settingsChunk.settings }

      for (const section of [mergedSettings, core.help, settingsChunk.onboarding]) {
        for (const [k, val] of Object.entries(section)) {
          if (typeof val === 'string') {
            expect(val, `${lang}:${k}`).not.toMatch(stackPattern)
          }
        }
      }

      expect(String(mergedSettings.pinPrivacyScreenNote)).toMatch(/unencrypted|अनएन्क्रिप्टेड/i)
      expect(String(mergedSettings.pinModalDesc)).toMatch(/unencrypted|अनएन्क्रिप्टेड/i)
    }

    const { container } = render(
      <MemoryRouter>
        <HelpScreen />
      </MemoryRouter>,
    )
    expect(container.textContent).not.toMatch(stackPattern)
  })
})
