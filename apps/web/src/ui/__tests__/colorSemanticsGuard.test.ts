import fs from 'node:fs'
import path from 'node:path'
import { describe, expect, it } from 'vitest'

const SRC_ROOT = path.resolve(__dirname, '../..')

/**
 * Documented non-money allowlist for raw palette text classes (`text-rose-*`, `text-red-*`,
 * `text-blue-500/600`, `text-emerald-*`, `text-green-*`).
 *
 * Every money display, subtotal, gain/loss, or financial tab MUST use semantic
 * `text-income` / `text-expense` / `text-danger` / `text-text` tokens instead.
 */
const NON_MONEY_COLOR_ALLOWLIST: Record<string, number> = {
  // Admin / ban dark alert banners
  'src/features/admin/screens/AdminLoginScreen.tsx': 1,
  'src/features/auth/components/BanAppealModal.tsx': 1,
  // File format icon accents (XLSX, PDF, CSV) — not currency values
  'src/features/export/screens/ExportScreen.tsx': 3,
  // AI payee-category suggestion sparkle icon
  'src/features/transactions/components/QuickAddModal.tsx': 1,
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

describe('Money Color Semantics Guard', () => {
  it('bans raw rose/red/green/emerald/blue money text utilities outside documented non-money allowlist', () => {
    const webRoot = path.resolve(SRC_ROOT, '..')
    const files = collectSourceFiles(SRC_ROOT)
    const rawPaletteRegex =
      /\btext-(?:rose|red|green|emerald)-[0-9]+\b|\btext-blue-(?:400|500|600)\b/g
    const violations: string[] = []

    for (const filePath of files) {
      const content = fs.readFileSync(filePath, 'utf8')
      const matches = content.match(rawPaletteRegex)
      if (!matches || matches.length === 0) continue

      const rel = path.relative(webRoot, filePath).replace(/\\/g, '/')
      const allowedMax = NON_MONEY_COLOR_ALLOWLIST[rel]
      if (allowedMax === undefined) {
        violations.push(`${rel}: found ${matches.join(', ')}`)
      } else if (matches.length > allowedMax) {
        violations.push(`${rel}: found ${matches.length} > allowed ${allowedMax} (${matches.join(', ')})`)
      }
    }

    expect(violations).toEqual([])
  })

  it('contains zero occurrences of the undefined text-text-secondary utility', () => {
    const webRoot = path.resolve(SRC_ROOT, '..')
    const files = collectSourceFiles(SRC_ROOT)
    const hits: string[] = []

    for (const filePath of files) {
      const content = fs.readFileSync(filePath, 'utf8')
      if (content.includes('text-text-secondary')) {
        hits.push(path.relative(webRoot, filePath).replace(/\\/g, '/'))
      }
    }

    expect(hits).toEqual([])
  })
})
