import { readFileSync } from 'node:fs'
import path from 'node:path'
import { describe, expect, it } from 'vitest'
import { TABLES } from '@sanchay/shared/tables'

describe('export-data Edge Function table list', () => {
  it('includes every synced table from packages/shared/src/tables.ts', () => {
    const fnPath = path.resolve(
      __dirname,
      '../../../../../../supabase/functions/export-data/index.ts',
    )
    const source = readFileSync(fnPath, 'utf8')
    const match = /const\s+tables\s*=\s*\[([\s\S]*?)\]/.exec(source)
    expect(match, 'Could not locate `const tables = [...]` in export-data/index.ts').not.toBeNull()

    const exportedTables = new Set(
      [...match![1]!.matchAll(/'([a-z_]+)'/g)].map((m) => m[1]!),
    )

    const missing = TABLES.filter((t) => !exportedTables.has(t))
    expect(
      missing,
      `export-data/index.ts is missing synced table(s): ${missing.join(', ')}`,
    ).toEqual([])
  })
})
