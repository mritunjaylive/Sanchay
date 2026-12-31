import fs from 'node:fs'
import path from 'node:path'
import { describe, expect, it } from 'vitest'

// Exact token table from docs/redesign/PLAN.md (with light income #16803C).
const EXPECTED_TOKENS = {
  light: {
    '--color-surface': '#F1F5F4',
    '--color-surface-elevated': '#FFFFFF',
    '--color-border': '#D5DFDC',
    '--color-day-header': '#E7F0EE',
    '--color-text': '#10201D',
    '--color-text-muted': '#53635F',
    '--color-balance-panel': '#0B3B36',
    '--color-primary': '#0F766E',
    '--color-highlight': '#E9A23B',
    '--color-income': '#16803C',
    '--color-income-on-day': '#147036',
    '--color-expense': '#B93630',
    '--color-expense-on-panel': '#FF9D96',
    '--color-settings-profile': '#0F766E',
    '--color-settings-preferences': '#B45309',
    '--color-settings-transactions': '#1D4ED8',
    '--color-settings-privacy': '#BE185D',
    '--color-settings-notifications': '#6D28D9',
    '--color-settings-data': '#147036',
    '--color-settings-about': '#53635F',
  },
  dark: {
    '--color-surface': '#000000',
    '--color-surface-elevated': '#101112',
    '--color-border': '#26282A',
    '--color-day-header': '#1A1C1D',
    '--color-text': '#F2F4F4',
    '--color-text-muted': '#A1A7A6',
    '--color-balance-panel': '#0F4A43',
    '--color-primary': '#0F766E',
    '--color-highlight': '#E9A23B',
    '--color-income': '#4ADE80',
    '--color-income-on-day': '#4ADE80',
    '--color-expense': '#FF7B72',
    '--color-expense-on-panel': '#FF9D96',
    '--color-settings-profile': '#2DD4BF',
    '--color-settings-preferences': '#E9A23B',
    '--color-settings-transactions': '#60A5FA',
    '--color-settings-privacy': '#F472B6',
    '--color-settings-notifications': '#A78BFA',
    '--color-settings-data': '#4ADE80',
    '--color-settings-about': '#A1A7A6',
  },
} as const

function hslTripletToHex(triplet: string): string {
  const parts = triplet.trim().replace(/%/g, '').split(/\s+/).map(Number)
  if (parts.length !== 3 || parts.some((n) => !Number.isFinite(n))) {
    throw new Error(`Invalid HSL triplet: "${triplet}"`)
  }
  const h = parts[0]!
  const s = parts[1]! / 100
  const l = parts[2]! / 100
  const c = (1 - Math.abs(2 * l - 1)) * s
  const x = c * (1 - Math.abs(((h / 60) % 2) - 1))
  const m = l - c / 2
  let r = 0
  let g = 0
  let b = 0
  if (h < 60) { r = c; g = x }
  else if (h < 120) { r = x; g = c }
  else if (h < 180) { g = c; b = x }
  else if (h < 240) { g = x; b = c }
  else if (h < 300) { r = x; b = c }
  else { r = c; b = x }
  return (
    '#' +
    [r, g, b]
      .map((ch) => Math.round((ch + m) * 255).toString(16).padStart(2, '0'))
      .join('')
      .toUpperCase()
  )
}

function parseBlockVars(css: string, selector: string): Record<string, string> {
  const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  const match = new RegExp(`${escaped}\\s*\\{([^}]+)\\}`).exec(css)
  if (!match?.[1]) throw new Error(`Block not found for selector: ${selector}`)
  const vars: Record<string, string> = {}
  for (const line of match[1].split('\n')) {
    const varMatch = /^\s*(--[\w-]+)\s*:\s*([^;]+);/.exec(line)
    if (varMatch?.[1] && varMatch[2]) {
      vars[varMatch[1]] = varMatch[2].trim()
    }
  }
  return vars
}

describe('Design tokens match exact PLAN.md hex values', () => {
  const cssPath = path.resolve(__dirname, '../../index.css')
  const css = fs.readFileSync(cssPath, 'utf8')

  it('resolves every light token in :root to the exact hex', () => {
    const vars = parseBlockVars(css, ':root')
    for (const [token, expectedHex] of Object.entries(EXPECTED_TOKENS.light)) {
      expect(vars[token], `missing ${token} in :root`).toBeDefined()
      expect(hslTripletToHex(vars[token]!), `${token} light`).toBe(expectedHex)
    }
  })

  it('resolves every dark token in .dark to the exact hex', () => {
    const vars = parseBlockVars(css, '.dark')
    for (const [token, expectedHex] of Object.entries(EXPECTED_TOKENS.dark)) {
      expect(vars[token], `missing ${token} in .dark`).toBeDefined()
      expect(hslTripletToHex(vars[token]!), `${token} dark`).toBe(expectedHex)
    }
  })

  it('resolves [data-accent=teal] primary button fill to exact #0F766E in both themes', () => {
    const lightTeal = parseBlockVars(css, "[data-accent='teal']")
    const darkTeal = parseBlockVars(css, ".dark [data-accent='teal']")
    expect(hslTripletToHex(lightTeal['--color-primary']!)).toBe('#0F766E')
    expect(hslTripletToHex(darkTeal['--color-primary']!)).toBe('#0F766E')
  })
})
