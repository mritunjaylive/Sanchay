import { db } from '../db/db'
import { PERF_ENABLED, getPerfRegistry } from './perfMarks'

let dbInstrumented = false

/**
 * Installs a lightweight Dexie DBCore middleware that counts `transactions` table
 * scans/queries when `PERF_ENABLED` is true.
 */
export function installPerfDbInstrumentation(): void {
  if (!PERF_ENABLED || dbInstrumented) return
  dbInstrumented = true

  db.use({
    stack: 'dbcore',
    name: 'sanchayPerfMonitor',
    create(downlevelDatabase) {
      return {
        ...downlevelDatabase,
        table(tableName: string) {
          const downlevelTable = downlevelDatabase.table(tableName)
          if (tableName !== 'transactions') return downlevelTable

          const record = (
            type: 'query' | 'openCursor' | 'count',
            query: {
              index: { name?: string | null; isPrimaryKey?: boolean }
              range?: { type?: number; lower?: unknown; upper?: unknown }
            },
            limit?: number,
          ) => {
            const registry = getPerfRegistry()
            if (!registry) return
            const rangeType = query?.range?.type
            // DBCoreRangeType: Equal = 1, Range = 2, Any = 3, Never = 4
            const isAnyRange = !query?.range || rangeType === 3
            const isFullScan = isAnyRange && limit !== 1
            registry.txQueriesCount += 1
            if (isFullScan) {
              registry.txFullTableReads += 1
            }
            registry.txReadEvents.push({
              type,
              index: query?.index?.isPrimaryKey ? 'id(pk)' : String(query?.index?.name ?? 'unknown'),
              isFullScan,
              limit,
              at: typeof performance !== 'undefined' ? Math.round(performance.now()) : Date.now(),
            })
          }

          return {
            ...downlevelTable,
            query(req) {
              record('query', req.query, req.limit)
              return downlevelTable.query(req)
            },
            openCursor(req) {
              record('openCursor', req.query, undefined)
              return downlevelTable.openCursor(req)
            },
            count(req) {
              record('count', req.query)
              return downlevelTable.count(req)
            },
          }
        },
      }
    },
  })
}
