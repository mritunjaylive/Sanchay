import fs from 'node:fs'
import path from 'node:path'
import { describe, expect, it } from 'vitest'

const SRC_ROOT = path.resolve(__dirname, '../..')

/**
 * Documented allowlist of pre-existing sub-12px classes (`text-[9px]`, `text-[10px]`, `text-[11px]`)
 * for compact micro-indicators (`<kbd>`, desktop sidebar section eyebrows, unread count dots,
 * internal admin/diagnostics log views, dense picker metadata).
 *
 * Counts are strict upper bounds: adding a new sub-12px font size or using sub-12px text
 * in any primary phone UI fails this test immediately.
 */
const SMALL_FONT_ALLOWLIST: Record<string, number> = {
  'src/app/RouteErrorBoundary.tsx': 1,
  'src/features/accounts/components/AccountFormModal.tsx': 2,
  'src/features/admin/components/AdminTicketsPanel.tsx': 3,
  'src/features/admin/screens/AdminDashboardScreen.tsx': 7,
  'src/features/admin/screens/AdminTicketDetailScreen.tsx': 4,
  'src/features/auth/components/EditProfileModal.tsx': 2,
  'src/features/auth/components/UserProfileMenu.tsx': 3,
  'src/features/help/components/SupportTickets.tsx': 3,
  'src/features/help/screens/HelpScreen.tsx': 1,
  'src/features/import/components/CsvPreviewPanel.tsx': 7,
  'src/features/import/components/MmbakPreviewPanel.tsx': 1,
  'src/features/navigation/components/AppHeader.tsx': 1,
  'src/features/navigation/components/DesktopSidebar.tsx': 4,
  'src/features/notifications/components/NotificationCenter.tsx': 2,
  'src/features/onboarding/screens/OnboardingScreen.tsx': 2,
  'src/features/reports/screens/CalendarScreen.tsx': 1,
  'src/features/reports/screens/DescriptionReportScreen.tsx': 3,
  'src/features/settings/components/CategorizationRulesModal.tsx': 4,
  'src/features/sync/components/SyncDiagnosticsModal.tsx': 5,
  'src/features/transactions/components/AccountGridPicker.tsx': 6,
  'src/features/transactions/components/AmountSection.tsx': 4,
  'src/features/transactions/components/BulkEditModal.tsx': 1,
  'src/features/transactions/components/CategoryGridPicker.tsx': 3,
  'src/features/transactions/components/DailyHeader.tsx': 1,
  'src/features/transactions/components/DuplicateScannerModal.tsx': 5,
  'src/features/transactions/components/MoreOptionsPanel.tsx': 7,
  'src/features/transactions/components/QuickAddModal.tsx': 5,
  'src/features/transactions/screens/TransactionEditorScreen.tsx': 5,
  'src/ui/Avatar.tsx': 1,
  'src/ui/Chip.tsx': 1,
  'src/ui/CommandPalette.tsx': 3,
  'src/ui/SearchableSelect.tsx': 3,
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

  it('prevents any new or expanded sub-12px classes beyond the strict documented allowlist', () => {
    const webRoot = path.resolve(SRC_ROOT, '..')
    const files = collectSourceFiles(SRC_ROOT)
    const sub12Regex = /text-\[(?:9|10|11)px\]/g
    const unallowlistedOrExceeded: string[] = []

    for (const filePath of files) {
      const content = fs.readFileSync(filePath, 'utf8')
      const matches = content.match(sub12Regex)
      if (!matches || matches.length === 0) continue

      const rel = path.relative(webRoot, filePath).replace(/\\/g, '/')
      const allowedMax = SMALL_FONT_ALLOWLIST[rel]
      if (allowedMax === undefined) {
        unallowlistedOrExceeded.push(`${rel}: found ${matches.length} (not in allowlist)`)
      } else if (matches.length > allowedMax) {
        unallowlistedOrExceeded.push(`${rel}: found ${matches.length} > allowed ${allowedMax}`)
      }
    }

    expect(unallowlistedOrExceeded).toEqual([])
  })
})
