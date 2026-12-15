/**
 * Compile-time gated flag for development/benchmark timing and DB scan counters.
 * Always evaluates to `false` in standard production builds so bundler dead-code
 * elimination removes instrumentation from shipped web/APK bundles.
 */
export const PERF_ENABLED: boolean =
  Boolean(import.meta.env?.DEV) ||
  import.meta.env?.VITE_PERF_LOG === '1' ||
  import.meta.env?.VITE_ENABLE_PERF_SEED === '1'

export interface PerfTxReadEvent {
  type: 'query' | 'openCursor' | 'count'
  index: string
  isFullScan: boolean
  limit?: number | undefined
  at: number
}

export interface PerfMetricsRegistry {
  marks: Record<string, number>
  measures: Record<string, number[]>
  txQueriesCount: number
  txFullTableReads: number
  txReadEvents: PerfTxReadEvent[]
  reset: () => void
}

export function getPerfRegistry(): PerfMetricsRegistry | null {
  if (!PERF_ENABLED || typeof window === 'undefined') return null
  const w = window as unknown as { __SANCHAY_PERF_METRICS__?: PerfMetricsRegistry }
  if (!w.__SANCHAY_PERF_METRICS__) {
    const registry: PerfMetricsRegistry = {
      marks: {},
      measures: {},
      txQueriesCount: 0,
      txFullTableReads: 0,
      txReadEvents: [],
      reset() {
        registry.marks = {}
        registry.measures = {}
        registry.txQueriesCount = 0
        registry.txFullTableReads = 0
        registry.txReadEvents = []
        if (typeof performance !== 'undefined') {
          try {
            performance.clearMarks()
            performance.clearMeasures()
          } catch {
            // ignore
          }
        }
      },
    }
    w.__SANCHAY_PERF_METRICS__ = registry
  }
  return w.__SANCHAY_PERF_METRICS__
}

export function perfMark(name: string): void {
  if (!PERF_ENABLED) return
  if (typeof performance !== 'undefined' && typeof performance.mark === 'function') {
    try {
      performance.mark(name)
    } catch {
      // ignore
    }
  }
  const registry = getPerfRegistry()
  if (registry) {
    registry.marks[name] = typeof performance !== 'undefined' ? performance.now() : Date.now()
  }
}

export function perfMeasure(name: string, startMark: string, endMark?: string): number | null {
  if (!PERF_ENABLED) return null
  let duration: number | null = null
  if (typeof performance !== 'undefined' && typeof performance.measure === 'function') {
    try {
      const entry = endMark
        ? performance.measure(name, startMark, endMark)
        : performance.measure(name, startMark)
      duration = entry?.duration ?? null
    } catch {
      // Missing start/end mark in partial navigation; ignore cleanly
    }
  }
  const registry = getPerfRegistry()
  if (registry && duration !== null) {
    if (!registry.measures[name]) registry.measures[name] = []
    registry.measures[name]!.push(Math.round(duration * 100) / 100)
  }
  return duration
}
