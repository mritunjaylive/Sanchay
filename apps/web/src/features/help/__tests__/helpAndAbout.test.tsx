import { describe, it, expect, beforeEach, vi } from 'vitest'
import { render, screen, fireEvent } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { readFileSync } from 'node:fs'
import path from 'node:path'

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
import { HelpSupportSection } from '../../settings/components/HelpSupportSection'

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

    expect(rootPkg.version).toBe('1.1.0')
    expect(webPkg.version).toBe('1.1.0')
    expect(sharedPkg.version).toBe('1.1.0')
    expect(__APP_VERSION__).toBe(webPkg.version)
  })

  it('shows sanchay@mritunjaylive.in in Help FAQ and About tabs, separate from developer mail', () => {
    render(
      <MemoryRouter>
        <HelpScreen />
      </MemoryRouter>,
    )

    // FAQ / Help tab shows project contact mail
    const faqContactLink = screen.getByRole('link', { name: 'sanchay@mritunjaylive.in' })
    expect(faqContactLink).toHaveAttribute('href', 'mailto:sanchay@mritunjaylive.in')

    // Switch to About Sanchay tab
    fireEvent.click(screen.getByRole('button', { name: /About Sanchay/i }))

    expect(screen.getByText(/Version 1\.1\.0/i)).toBeInTheDocument()
    const projectLink = screen.getByRole('link', { name: 'sanchay@mritunjaylive.in' })
    expect(projectLink).toHaveAttribute('href', 'mailto:sanchay@mritunjaylive.in')

    const devLink = screen.getByRole('link', { name: 'mritunjay@mritunjaylive.in' })
    expect(devLink).toHaveAttribute('href', 'mailto:mritunjay@mritunjaylive.in')
    expect(screen.getByText(/Developer & Creator/i)).toBeInTheDocument()
  })

  it('shows sanchay@mritunjaylive.in as project contact email in Settings Help & Support', () => {
    render(<HelpSupportSection />)

    const contactLink = screen.getByRole('link', { name: 'sanchay@mritunjaylive.in' })
    expect(contactLink).toHaveAttribute('href', 'mailto:sanchay@mritunjaylive.in')
  })
})
