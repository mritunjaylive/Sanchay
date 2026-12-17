import fs from 'node:fs'
import path from 'node:path'
import { describe, expect, it } from 'vitest'

const SRC_ROOT = path.resolve(__dirname, '../..')

/**
 * Documented strict allowlist for sub-12px classes (`text-[9px]`, `text-[10px]`, `text-[11px]`).
 * Only genuine tiny circular micro-indicators / badges are permitted here.
 */
const SMALL_FONT_ALLOWLIST: Record<string, number> = {
  // 24x24px circular avatar initials (`xs` size)
  'src/ui/Avatar.tsx': 1,
  // 16px circular unread notification count badge dot
  'src/features/notifications/components/NotificationCenter.tsx': 1,
}

/**
 * Documented allowlist for non-tracked uppercase ISO currency codes and import source identifiers.
 * Note: `uppercase` combined with `tracking-*` is completely banned (0 allowed).
 */
const UPPERCASE_ALLOWLIST: Record<string, number> = {
  'src/features/accounts/screens/AccountDetailScreen.tsx': 1,
  'src/features/import/screens/ImportScreen.tsx': 1,
}

/**
 * Documented allowlist for heavy weights (`font-extrabold`, `font-black`):
 * restricted strictly to the `display` amount token, auth splash headline,
 * and single hero KPI figures.
 */
const HEAVY_FONT_ALLOWLIST: Record<string, number> = {
  'src/ui/Amount.tsx': 1,
  'src/app/AuthShell.tsx': 1,
  'src/features/accounts/screens/AccountsScreen.tsx': 1,
  'src/features/bills/screens/BillsScreen.tsx': 1,
  'src/features/goals/screens/GoalsScreen.tsx': 1,
}

function collectSourceFiles(dir: string): string[] {
  const results: string[] = []
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name)
    if (entry.isDirectory()) {
      if (entry.name === '__tests__' || entry.name === 'test') continue
      results.push(...collectSourceFiles(full))
    } else if (
      entry.isFile() &&
      (entry.name.endsWith('.ts') || entry.name.endsWith('.tsx')) &&
      !entry.name.includes('.test.') &&
      !entry.name.includes('.spec.')
    ) {
      results.push(full)
    }
  }
  return results
}

function checkAllowlist(
  regex: RegExp,
  allowlist: Record<string, number>,
  perLine = false,
): string[] {
  const webRoot = path.resolve(SRC_ROOT, '..')
  const files = collectSourceFiles(SRC_ROOT)
  const violations: string[] = []

  for (const filePath of files) {
    const content = fs.readFileSync(filePath, 'utf8')
    const rel = path.relative(webRoot, filePath).replace(/\\/g, '/')

    if (perLine) {
      const lines = content.split(/\r?\n/)
      lines.forEach((line, idx) => {
        if (regex.test(line)) {
          violations.push(`${rel}:${idx + 1}`)
        }
      })
      continue
    }

    const matches = content.match(regex)
    if (!matches || matches.length === 0) continue

    const allowedMax = allowlist[rel]
    if (allowedMax === undefined) {
      violations.push(`${rel}: found ${matches.length} (not in allowlist)`)
    } else if (matches.length > allowedMax) {
      violations.push(`${rel}: found ${matches.length} > allowed ${allowedMax}`)
    }
  }

  return violations
}

describe('Typography & Phone Legibility Static Guard', () => {
  it('contains zero shrinking clamp(<13px, ...) font-size declarations in UI code', () => {
    const webRoot = path.resolve(SRC_ROOT, '..')
    const files = collectSourceFiles(SRC_ROOT)
    const clampViolations: string[] = []
    const clampRegex = /clamp\(\s*(\d+(?:\.\d+)?)px\b/g

    for (const filePath of files) {
      const content = fs.readFileSync(filePath, 'utf8')
      const rel = path.relative(webRoot, filePath).replace(/\\/g, '/')
      let match: RegExpExecArray | null
      while ((match = clampRegex.exec(content)) !== null) {
        const minPx = Number(match[1])
        if (minPx < 13) {
          clampViolations.push(`${rel}: ${match[0]}`)
        }
      }
    }

    expect(clampViolations).toEqual([])
  })

  it('prevents sub-12px classes outside strict micro-badge allowlist', () => {
    expect(checkAllowlist(/text-\[(?:9|10|11)px\]/g, SMALL_FONT_ALLOWLIST)).toEqual([])
  })

  it('bans uppercase + wide letter-spacing on labels (hurts Devanagari & hierarchy)', () => {
    expect(
      checkAllowlist(/(?=.*\buppercase\b)(?=.*\btracking-)/, {}, true),
    ).toEqual([])
    expect(checkAllowlist(/\buppercase\b/g, UPPERCASE_ALLOWLIST)).toEqual([])
  })

  it('restricts font-extrabold and font-black strictly to single-hero figures', () => {
    expect(checkAllowlist(/\bfont-(?:extrabold|black)\b/g, HEAVY_FONT_ALLOWLIST)).toEqual([])
  })
})
