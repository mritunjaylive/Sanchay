import initSqlJs, { type SqlJsStatic } from 'sql.js'

let prefetched = false

function isRealBrowser(): boolean {
  const isNodeEnv =
    typeof process !== 'undefined' &&
    typeof process.versions === 'object' &&
    Boolean(process.versions?.node)
  return typeof window !== 'undefined' && !isNodeEnv
}

/**
 * Warms the Service Worker CacheFirst entry for `/sql-wasm.wasm` when opening Import.
 */
export function prefetchSqlWasm(): void {
  if (prefetched || !isRealBrowser() || typeof fetch !== 'function') return
  prefetched = true
  void fetch('/sql-wasm.wasm', { credentials: 'same-origin' }).catch(() => {
    prefetched = false
  })
}

/**
 * Initializes sql.js using streaming WebAssembly compilation when supported by the browser.
 */
export async function loadSqlJs(): Promise<SqlJsStatic> {
  if (!isRealBrowser()) {
    return initSqlJs()
  }

  return initSqlJs({
    locateFile: () => '/sql-wasm.wasm',
    ...(typeof WebAssembly !== 'undefined' &&
    typeof WebAssembly.instantiateStreaming === 'function'
      ? {
          instantiateWasm: (
            imports: WebAssembly.Imports,
            receiveInstance: (instance: WebAssembly.Instance, module: WebAssembly.Module) => void,
          ) => {
            const wasmFetch = fetch('/sql-wasm.wasm', { credentials: 'same-origin' })
            WebAssembly.instantiateStreaming(wasmFetch, imports)
              .then((result) => {
                receiveInstance(result.instance, result.module)
              })
              .catch(async () => {
                const resp = await fetch('/sql-wasm.wasm', { credentials: 'same-origin' })
                const buf = await resp.arrayBuffer()
                const result = await WebAssembly.instantiate(buf, imports)
                receiveInstance(result.instance, result.module)
              })
            return {}
          },
        }
      : {}),
  })
}
