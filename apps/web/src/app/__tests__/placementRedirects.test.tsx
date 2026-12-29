import { describe, it, expect, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom'
import React from 'react'

vi.mock('../../pwa/register', () => ({
  registerSW: () => {},
  applyUpdate: async () => {},
  registerPeriodicSync: async () => {},
  initPWA: () => {},
  applyServiceWorkerUpdate: async () => {},
}))

import { RedirectWithQuery } from '../router'

function LocationProbe() {
  const loc = useLocation()
  return (
    <div data-testid="dest">
      {loc.pathname}
      {loc.search}
      {loc.hash}
    </div>
  )
}

describe('ui/placement redirects preserving query params and hash', () => {
  it('redirects /data preserving query params and hash', () => {
    render(
      <MemoryRouter initialEntries={['/data?section=backup#auto']}>
        <Routes>
          <Route path="/data" element={<RedirectWithQuery to="/settings" tab="data" />} />
          <Route path="/settings" element={<LocationProbe />} />
        </Routes>
      </MemoryRouter>,
    )
    expect(screen.getByTestId('dest').textContent).toBe('/settings?section=backup&tab=data#auto')
  })

  it('redirects /import remapping tab to importTab while keeping other query params', () => {
    render(
      <MemoryRouter initialEntries={['/import?tab=iou&source=share#top']}>
        <Routes>
          <Route
            path="/import"
            element={
              <RedirectWithQuery to="/settings" tab="data" panel="import" remapTabParam="importTab" />
            }
          />
          <Route path="/settings" element={<LocationProbe />} />
        </Routes>
      </MemoryRouter>,
    )
    const dest = screen.getByTestId('dest').textContent ?? ''
    const [pathAndQuery, hash] = dest.split('#')
    const [pathname, search] = pathAndQuery!.split('?')
    const params = new URLSearchParams(search)
    expect(pathname).toBe('/settings')
    expect(params.get('tab')).toBe('data')
    expect(params.get('panel')).toBe('import')
    expect(params.get('importTab')).toBe('iou')
    expect(params.get('source')).toBe('share')
    expect(hash).toBe('top')
  })

  it('redirects /export preserving filter query params and hash', () => {
    render(
      <MemoryRouter initialEntries={['/export?range=thisYear&account=acc-1#csv']}>
        <Routes>
          <Route
            path="/export"
            element={
              <RedirectWithQuery to="/settings" tab="data" panel="export" remapTabParam="exportTab" />
            }
          />
          <Route path="/settings" element={<LocationProbe />} />
        </Routes>
      </MemoryRouter>,
    )
    const dest = screen.getByTestId('dest').textContent ?? ''
    const [pathAndQuery, hash] = dest.split('#')
    const [pathname, search] = pathAndQuery!.split('?')
    const params = new URLSearchParams(search)
    expect(pathname).toBe('/settings')
    expect(params.get('tab')).toBe('data')
    expect(params.get('panel')).toBe('export')
    expect(params.get('range')).toBe('thisYear')
    expect(params.get('account')).toBe('acc-1')
    expect(hash).toBe('csv')
  })
})
