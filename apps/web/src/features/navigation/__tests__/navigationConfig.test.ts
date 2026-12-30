import { describe, expect, it } from 'vitest'
import {
  getMobileSwipePaths,
  isDataBackupActive,
  isSettingsActive,
  MOBILE_BOTTOM_TABS,
  MOBILE_DRAWER_EXTRA_TOOLS,
  MOBILE_MORE_PRIMARY_NAV,
  MOBILE_MORE_TOOLS_NAV,
  PRIMARY_NAV,
  TOOLS_NAV,
} from '../config/navigationConfig'

describe('navigationConfig', () => {
  it('contains no duplicate `to` paths across PRIMARY_NAV, TOOLS_NAV, and MOBILE_DRAWER_EXTRA_TOOLS', () => {
    const allItems = [...PRIMARY_NAV, ...TOOLS_NAV, ...MOBILE_DRAWER_EXTRA_TOOLS]
    const paths = allItems.map((item) => item.to)
    const uniquePaths = new Set(paths)

    expect(paths.length).toBeGreaterThan(0)
    expect(uniquePaths.size).toBe(paths.length)
  })

  it('points Data & Backup to /settings?tab=data and keeps Settings and Data mutually exclusive', () => {
    expect(TOOLS_NAV.some((item) => item.to === '/settings?tab=data')).toBe(true)
    expect(TOOLS_NAV.some((item) => item.to === '/export')).toBe(false)
    expect(MOBILE_DRAWER_EXTRA_TOOLS.some((item) => item.to === '/import')).toBe(false)

    expect(isDataBackupActive('/settings', 'daily', '?tab=data')).toBe(true)
    expect(isSettingsActive('/settings', 'daily', '?tab=data')).toBe(false)
    expect(isDataBackupActive('/settings', 'daily', '?tab=data&panel=import')).toBe(true)
    expect(isSettingsActive('/settings', 'daily', '?tab=data&panel=import')).toBe(false)
    expect(isDataBackupActive('/settings', 'daily', '?tab=basic')).toBe(false)
    expect(isSettingsActive('/settings', 'daily', '?tab=basic')).toBe(true)
    expect(isSettingsActive('/settings', 'daily', '')).toBe(true)
  })

  it('provides valid route metadata and mobile tabs sourced from PRIMARY_NAV', () => {
    for (const item of [...PRIMARY_NAV, ...TOOLS_NAV]) {
      expect(item.to.startsWith('/')).toBe(true)
      expect(item.titleKey.length).toBeGreaterThan(0)
      expect(item.defaultLabel.length).toBeGreaterThan(0)
      expect(item.icon).toBeDefined()
    }

    const primaryPaths = new Set(PRIMARY_NAV.map((item) => item.to))
    expect(MOBILE_BOTTOM_TABS.map((t) => t.to)).toEqual(['/home', '/reports/summary', '/accounts'])
    for (const tab of MOBILE_BOTTOM_TABS) {
      expect(primaryPaths.has(tab.to)).toBe(true)
    }

    expect(MOBILE_MORE_PRIMARY_NAV.map((i) => i.to)).toEqual(['/budgets', '/people', '/settings'])
    expect(MOBILE_MORE_TOOLS_NAV.map((i) => i.to)).toEqual([
      '/transactions',
      '/settings?tab=data',
      '/categories',
      '/transactions/trash',
      '/help',
    ])

    expect(getMobileSwipePaths('daily')).toEqual(['/home', '/reports/summary', '/accounts'])
    expect(getMobileSwipePaths('home')).toEqual(['/', '/reports/summary', '/accounts'])
    expect(getMobileSwipePaths('calendar')).toEqual(['/home', '/reports/summary', '/accounts'])
  })
})
