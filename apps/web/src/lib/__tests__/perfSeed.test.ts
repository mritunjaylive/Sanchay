import { describe, expect, it } from 'vitest'
import { buildPerfDataset } from '../perfSeed'

describe('perfSeed', () => {
  it('generates ~6,500 transactions over 3 years across 8 accounts and 25 categories with realistic spread', () => {
    const dataset = buildPerfDataset({ endDate: '2026-12-16' })

    expect(dataset.accounts).toHaveLength(8)
    expect(dataset.categories).toHaveLength(25)
    expect(dataset.transactions).toHaveLength(6500)

    const { types, withPayeeOrNote, earliestDate, latestDate } = dataset.summary
    expect(types.expense).toBeGreaterThan(types.income)
    expect(types.income).toBeGreaterThan(0)
    expect(types.transfer).toBeGreaterThan(0)
    expect(types.expense + types.income + types.transfer).toBe(6500)

    const metadataRatio = withPayeeOrNote / 6500
    expect(metadataRatio).toBeGreaterThanOrEqual(0.2)
    expect(metadataRatio).toBeLessThanOrEqual(0.32)

    expect(earliestDate).toBe('2023-12-18')
    expect(latestDate).toBe('2026-12-16')
  })
})
