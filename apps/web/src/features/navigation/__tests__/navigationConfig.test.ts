import { describe, expect, it } from 'vitest'
import { MOBILE_BOTTOM_TABS, PRIMARY_NAV, TOOLS_NAV } from '../config/navigationConfig'

describe('navigationConfig', () => {
  it('contains no duplicate `to` paths across PRIMARY_NAV and TOOLS_NAV', () => {
    const allItems = [...PRIMARY_NAV, ...TOOLS_NAV]
    const paths = allItems.map((item) => item.to)
    const uniquePaths = new Set(paths)

    expect(paths.length).toBeGreaterThan(0)
    expect(uniquePaths.size).toBe(paths.length)
  })

  it('provides valid route metadata and mobile tabs sourced from PRIMARY_NAV', () => {
    for (const item of [...PRIMARY_NAV, ...TOOLS_NAV]) {
      expect(item.to.startsWith('/')).toBe(true)
      expect(item.titleKey.length).toBeGreaterThan(0)
      expect(item.defaultLabel.length).toBeGreaterThan(0)
      expect(item.icon).toBeDefined()
    }

    const primaryPaths = new Set(PRIMARY_NAV.map((item) => item.to))
    expect(MOBILE_BOTTOM_TABS).toHaveLength(4)
    for (const tab of MOBILE_BOTTOM_TABS) {
      expect(primaryPaths.has(tab.to)).toBe(true)
    }
  })
})
