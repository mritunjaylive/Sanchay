import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import '../../../i18n/i18n'
import { DesktopSidebar } from '../components/DesktopSidebar'
import { MOBILE_BOTTOM_TABS } from '../config/navigationConfig'

function mockViewportWidth(width: number) {
  Object.defineProperty(window, 'innerWidth', {
    writable: true,
    configurable: true,
    value: width,
  })
  Object.defineProperty(window, 'matchMedia', {
    writable: true,
    configurable: true,
    value: vi.fn().mockImplementation((query: string) => ({
      matches: query.includes('max-width: 767px') ? width <= 767 : false,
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

describe('DesktopSidebar drawer deduplication by viewport', () => {
  beforeEach(() => {
    vi.restoreAllMocks()
  })

  it('omits bottom-dock tabs from the phone drawer at 390px while preserving secondary destinations', () => {
    mockViewportWidth(390)

    render(
      <MemoryRouter initialEntries={['/transactions']}>
        <DesktopSidebar isDrawerOpen onCloseDrawer={vi.fn()} />
      </MemoryRouter>,
    )

    const drawer = screen.getByRole('dialog', { name: /navigation/i })
    const drawerScope = within(drawer)

    for (const dockTab of MOBILE_BOTTOM_TABS) {
      expect(drawerScope.queryByRole('link', { name: dockTab.defaultLabel })).toBeNull()
    }

    expect(drawerScope.getByRole('link', { name: 'Daily' })).toBeInTheDocument()
    expect(drawerScope.getByRole('link', { name: 'Budget' })).toBeInTheDocument()
    expect(drawerScope.getByRole('link', { name: 'People & IOUs' })).toBeInTheDocument()
    expect(drawerScope.getByRole('link', { name: 'Categories' })).toBeInTheDocument()
    expect(drawerScope.getByRole('link', { name: 'Data & Backup' })).toBeInTheDocument()
    expect(drawerScope.getByRole('link', { name: 'Recently deleted' })).toBeInTheDocument()
    expect(drawerScope.getByRole('link', { name: 'Help & Support' })).toBeInTheDocument()
    expect(drawerScope.getByRole('link', { name: 'Settings' })).toBeInTheDocument()
    expect(drawerScope.queryByRole('link', { name: 'Import Data' })).toBeNull()
    expect(drawerScope.queryByRole('link', { name: 'Export' })).toBeNull()
  })

  it('renders full Workspace items in the tablet drawer at 800px when bottom dock is hidden', () => {
    mockViewportWidth(800)

    render(
      <MemoryRouter initialEntries={['/transactions']}>
        <DesktopSidebar isDrawerOpen onCloseDrawer={vi.fn()} />
      </MemoryRouter>,
    )

    const drawer = screen.getByRole('dialog', { name: /navigation/i })
    const drawerScope = within(drawer)

    for (const dockTab of MOBILE_BOTTOM_TABS) {
      expect(drawerScope.getByRole('link', { name: dockTab.defaultLabel })).toBeInTheDocument()
    }
    expect(drawerScope.getByRole('link', { name: 'Home' })).toBeInTheDocument()
    expect(drawerScope.getByRole('link', { name: 'Settings' })).toBeInTheDocument()
  })
})
