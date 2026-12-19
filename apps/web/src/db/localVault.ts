import Dexie from 'dexie'
import type {
  DBCore,
  DBCoreCursor,
  DBCoreMutateRequest,
  DBCorePutRequest,
  DBCoreTable,
  DBCoreTableSchema,
  Middleware,
  Table,
} from 'dexie'
import {
  BACKUP_MIN_PASSPHRASE_LENGTH,
  BACKUP_PBKDF2_ITERATIONS,
  bytesToHex,
  generateSalt,
  hexToBytes,
} from '../lib/crypto'

const VAULT_CONFIG_KEY = 'sanchay_local_vault_v1'
const ENCRYPTED_FIELD = '__sanchayVault'
const VAULT_MARKER = 'sanchay-local-vault-v1'
const encoder = new TextEncoder()
const decoder = new TextDecoder()

interface Ciphertext {
  v: 1
  iv: string
  ciphertext: string
}

interface WrappedKey extends Ciphertext {
  salt: string
  iterations: number
}

export interface LocalVaultConfig {
  v: 1
  passphraseWrappedKey: WrappedKey
  recoveryWrappedKey: Ciphertext
  migrationComplete: boolean
}

export interface CreatedVault {
  config: LocalVaultConfig
  recoveryKey: string
}

let vaultKey: CryptoKey | null = null
let vaultRawKey: Uint8Array | null = null

function bytesToBase64(bytes: Uint8Array): string {
  let binary = ''
  for (let i = 0; i < bytes.length; i += 0x8000) {
    binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000))
  }
  return btoa(binary)
}

function base64ToBytes(value: string): Uint8Array {
  const binary = atob(value)
  return Uint8Array.from(binary, (char) => char.charCodeAt(0))
}

function bytesToArrayBuffer(bytes: Uint8Array): ArrayBuffer {
  const buffer = new ArrayBuffer(bytes.byteLength)
  new Uint8Array(buffer).set(bytes)
  return buffer
}

function blobToBytes(blob: Blob): Promise<Uint8Array> {
  if (typeof blob.arrayBuffer === 'function') {
    return blob.arrayBuffer().then((buffer) => new Uint8Array(buffer))
  }
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => {
      if (reader.result instanceof ArrayBuffer) resolve(new Uint8Array(reader.result))
      else reject(new Error('Unable to read local attachment data.'))
    }
    reader.onerror = () => reject(reader.error ?? new Error('Unable to read local attachment data.'))
    reader.readAsArrayBuffer(blob)
  })
}

function randomBytes(length: number): Uint8Array {
  const bytes = new Uint8Array(length)
  crypto.getRandomValues(bytes)
  return bytes
}

function readConfig(): LocalVaultConfig | null {
  const raw = localStorage.getItem(VAULT_CONFIG_KEY)
  if (!raw) return null
  const config = JSON.parse(raw) as LocalVaultConfig
  if (
    config.v !== 1 ||
    !config.passphraseWrappedKey?.salt ||
    !config.passphraseWrappedKey.ciphertext ||
    !config.recoveryWrappedKey?.ciphertext
  ) {
    throw new Error('Local vault configuration is invalid.')
  }
  return config
}

function writeConfig(config: LocalVaultConfig): void {
  localStorage.setItem(VAULT_CONFIG_KEY, JSON.stringify(config))
}

async function deriveWrappingKey(passphrase: string, salt: Uint8Array): Promise<CryptoKey> {
  const material = await crypto.subtle.importKey(
    'raw',
    encoder.encode(passphrase),
    { name: 'PBKDF2' },
    false,
    ['deriveKey'],
  )
  return crypto.subtle.deriveKey(
    {
      name: 'PBKDF2',
      salt: salt as unknown as BufferSource,
      iterations: BACKUP_PBKDF2_ITERATIONS,
      hash: 'SHA-256',
    },
    material,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt'],
  )
}

async function importAesKey(rawKey: Uint8Array): Promise<CryptoKey> {
  return crypto.subtle.importKey(
    'raw',
    rawKey as unknown as BufferSource,
    { name: 'AES-GCM' },
    false,
    ['encrypt', 'decrypt'],
  )
}

async function seal(key: CryptoKey, plaintext: Uint8Array): Promise<Ciphertext> {
  const iv = randomBytes(12)
  const ciphertext = await crypto.subtle.encrypt(
    { name: 'AES-GCM', iv: iv as unknown as BufferSource },
    key,
    plaintext as unknown as BufferSource,
  )
  return { v: 1, iv: bytesToBase64(iv), ciphertext: bytesToBase64(new Uint8Array(ciphertext)) }
}

async function unseal(key: CryptoKey, envelope: Ciphertext): Promise<Uint8Array> {
  if (envelope.v !== 1) throw new Error('Unsupported local vault format.')
  const plaintext = await crypto.subtle.decrypt(
    { name: 'AES-GCM', iv: base64ToBytes(envelope.iv) as unknown as BufferSource },
    key,
    base64ToBytes(envelope.ciphertext) as unknown as BufferSource,
  )
  return new Uint8Array(plaintext)
}

async function wrapKey(
  wrappingKey: CryptoKey,
  dataKey: Uint8Array,
): Promise<Ciphertext> {
  return seal(wrappingKey, dataKey)
}

export function getLocalVaultConfig(): LocalVaultConfig | null {
  return readConfig()
}

export function isLocalVaultUnlocked(): boolean {
  return vaultKey !== null
}

export function lockLocalVault(): void {
  vaultRawKey?.fill(0)
  vaultRawKey = null
  vaultKey = null
}

export async function createLocalVault(passphrase: string): Promise<CreatedVault> {
  if (passphrase.length < BACKUP_MIN_PASSPHRASE_LENGTH) {
    throw new Error(`Passphrase must be at least ${BACKUP_MIN_PASSPHRASE_LENGTH} characters.`)
  }
  const dataKey = randomBytes(32)
  const recoveryBytes = randomBytes(32)
  const salt = hexToBytes(generateSalt())
  const passphraseKey = await deriveWrappingKey(passphrase, salt)
  const recoveryWrappingKey = await importAesKey(recoveryBytes)
  const [passphraseWrappedKey, recoveryWrappedKey] = await Promise.all([
    wrapKey(passphraseKey, dataKey),
    wrapKey(recoveryWrappingKey, dataKey),
  ])
  vaultRawKey = dataKey
  vaultKey = await importAesKey(dataKey)
  return {
    config: {
      v: 1,
      passphraseWrappedKey: {
        ...passphraseWrappedKey,
        salt: bytesToHex(salt),
        iterations: BACKUP_PBKDF2_ITERATIONS,
      },
      recoveryWrappedKey,
      migrationComplete: false,
    },
    recoveryKey: bytesToBase64(recoveryBytes),
  }
}

export async function unlockLocalVault(passphrase: string): Promise<LocalVaultConfig> {
  lockLocalVault()
  const config = readConfig()
  if (!config) throw new Error('Local vault has not been configured.')
  const wrapped = config.passphraseWrappedKey
  if (wrapped.iterations !== BACKUP_PBKDF2_ITERATIONS) {
    throw new Error('Unsupported local vault key derivation settings.')
  }
  const wrappingKey = await deriveWrappingKey(passphrase, hexToBytes(wrapped.salt))
  const dataKey = await unseal(wrappingKey, wrapped)
  vaultRawKey = dataKey
  vaultKey = await importAesKey(dataKey)
  return config
}

export async function recoverLocalVault(recoveryKey: string): Promise<LocalVaultConfig> {
  lockLocalVault()
  const config = readConfig()
  if (!config) throw new Error('Local vault has not been configured.')
  const rawKey = base64ToBytes(recoveryKey.trim())
  if (rawKey.byteLength !== 32) throw new Error('Recovery key is invalid.')
  const wrappingKey = await importAesKey(rawKey)
  const dataKey = await unseal(wrappingKey, config.recoveryWrappedKey)
  vaultRawKey = dataKey
  vaultKey = await importAesKey(dataKey)
  return config
}

export async function replaceLocalVaultCredentials(
  passphrase: string,
): Promise<{ config: LocalVaultConfig; recoveryKey: string }> {
  if (!vaultKey) throw new Error('Unlock the local vault before changing its credentials.')
  if (passphrase.length < BACKUP_MIN_PASSPHRASE_LENGTH) {
    throw new Error(`Passphrase must be at least ${BACKUP_MIN_PASSPHRASE_LENGTH} characters.`)
  }
  const existing = readConfig()
  if (!existing) throw new Error('Local vault has not been configured.')
  if (!vaultRawKey) throw new Error('Vault key material is unavailable.')
  const dataKey = vaultRawKey
  const recoveryBytes = randomBytes(32)
  const salt = hexToBytes(generateSalt())
  const passphraseKey = await deriveWrappingKey(passphrase, salt)
  const recoveryWrappingKey = await importAesKey(recoveryBytes)
  const [passphraseWrappedKey, recoveryWrappedKey] = await Promise.all([
    wrapKey(passphraseKey, dataKey),
    wrapKey(recoveryWrappingKey, dataKey),
  ])
  return {
    config: {
      ...existing,
      passphraseWrappedKey: {
        ...passphraseWrappedKey,
        salt: bytesToHex(salt),
        iterations: BACKUP_PBKDF2_ITERATIONS,
      },
      recoveryWrappedKey,
    },
    recoveryKey: bytesToBase64(recoveryBytes),
  }
}

export function saveLocalVaultConfig(config: LocalVaultConfig): void {
  if (!vaultKey) throw new Error('Unlock the local vault before saving its configuration.')
  writeConfig(config)
}

async function serializeRecord(value: unknown): Promise<string> {
  const serialized = await serializeAsync(value)
  return JSON.stringify(serialized)
}

async function serializeAsync(value: unknown): Promise<unknown> {
  if (value === undefined) return { [VAULT_MARKER]: 'undefined' }
  if (value instanceof Blob) {
    return {
      [VAULT_MARKER]: 'blob',
      type: value.type,
      data: bytesToBase64(await blobToBytes(value)),
    }
  }
  if (value instanceof Date) return { [VAULT_MARKER]: 'date', value: value.toISOString() }
  if (value instanceof Uint8Array) return { [VAULT_MARKER]: 'bytes', value: bytesToBase64(value) }
  if (Array.isArray(value)) return Promise.all(value.map(serializeAsync))
  if (value && typeof value === 'object') {
    const entries = await Promise.all(
      Object.entries(value).map(async ([key, item]) => [key, await serializeAsync(item)] as const),
    )
    return Object.fromEntries(entries)
  }
  return value
}

function deserializeValue(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(deserializeValue)
  if (value && typeof value === 'object') {
    const record = value as Record<string, unknown>
    if (record[VAULT_MARKER] === 'undefined') return undefined
    if (record[VAULT_MARKER] === 'date') return new Date(String(record.value))
    if (record[VAULT_MARKER] === 'bytes') return base64ToBytes(String(record.value))
    if (record[VAULT_MARKER] === 'blob') {
      return new Blob([bytesToArrayBuffer(base64ToBytes(String(record.data)))], {
        type: String(record.type ?? ''),
      })
    }
    return Object.fromEntries(
      Object.entries(record).map(([key, item]) => [key, deserializeValue(item)]),
    )
  }
  return value
}

function indexKeyPaths(schema: DBCoreTableSchema): string[] {
  const keyPaths = new Set<string>()
  for (const index of [schema.primaryKey, ...schema.indexes]) {
    const paths = Array.isArray(index.keyPath) ? index.keyPath : [index.keyPath]
    for (const path of paths) {
      if (typeof path === 'string') keyPaths.add(path)
    }
  }
  return [...keyPaths]
}

function readKeyPath(value: Record<string, unknown>, keyPath: string): unknown {
  return keyPath.split('.').reduce<unknown>((current, part) => {
    if (!current || typeof current !== 'object') return undefined
    return (current as Record<string, unknown>)[part]
  }, value)
}

function preserveIndexFields(
  value: Record<string, unknown>,
  keyPaths: string[],
): Record<string, unknown> {
  const indexed: Record<string, unknown> = {}
  for (const path of keyPaths) {
    const item = readKeyPath(value, path)
    if (item !== undefined) indexed[path] = structuredClone(item)
  }
  return indexed
}

async function encryptRecord(
  tableName: string,
  schema: DBCoreTableSchema,
  value: Record<string, unknown>,
): Promise<Record<string, unknown>> {
  if (!vaultKey) throw new Error('Local vault is locked.')
  if (value[ENCRYPTED_FIELD]) return value
  const plaintext = encoder.encode(await serializeRecord(value))
  const iv = randomBytes(12)
  const ciphertext = await crypto.subtle.encrypt(
    {
      name: 'AES-GCM',
      iv: iv as unknown as BufferSource,
      additionalData: encoder.encode(`sanchay-local-vault:${tableName}`),
    },
    vaultKey,
    plaintext as unknown as BufferSource,
  )
  return {
    ...preserveIndexFields(value, indexKeyPaths(schema)),
    [ENCRYPTED_FIELD]: {
      v: 1,
      iv: bytesToBase64(iv),
      ciphertext: bytesToBase64(new Uint8Array(ciphertext)),
    } satisfies Ciphertext,
  }
}

export const encryptLocalRecord = encryptRecord

async function decryptRecord(
  tableName: string,
  schema: DBCoreTableSchema,
  value: Record<string, unknown> | undefined,
): Promise<Record<string, unknown> | undefined> {
  if (!value) return undefined
  if (!vaultKey) throw new Error('Local vault is locked.')
  const envelope = value[ENCRYPTED_FIELD] as Ciphertext | undefined
  if (!envelope) return value
  const plaintext = await crypto.subtle.decrypt(
    {
      name: 'AES-GCM',
      iv: base64ToBytes(envelope.iv) as unknown as BufferSource,
      additionalData: encoder.encode(`sanchay-local-vault:${tableName}`),
    },
    vaultKey,
    base64ToBytes(envelope.ciphertext) as unknown as BufferSource,
  )
  const decoded = deserializeValue(JSON.parse(decoder.decode(plaintext))) as Record<string, unknown>
  if (schema.primaryKey.autoIncrement && typeof schema.primaryKey.keyPath === 'string') {
    const keyPath = schema.primaryKey.keyPath
    if (decoded[keyPath] === undefined) decoded[keyPath] = value[keyPath]
  }
  const keyPaths = indexKeyPaths(schema)
  for (const path of keyPaths) {
    if (JSON.stringify(readKeyPath(decoded, path)) !== JSON.stringify(readKeyPath(value, path))) {
      throw new Error('Local vault record integrity check failed.')
    }
  }
  return decoded
}

export const decryptLocalRecord = decryptRecord

function setKeyPath(target: Record<string, unknown>, keyPath: string, value: unknown): void {
  const path = keyPath.split('.')
  let current = target
  for (const segment of path.slice(0, -1)) {
    const next = current[segment]
    if (!next || typeof next !== 'object') current[segment] = {}
    current = current[segment] as Record<string, unknown>
  }
  if (value === undefined) delete current[path[path.length - 1]!]
  else current[path[path.length - 1]!] = value
}

function applyChanges(value: Record<string, unknown>, changes: Record<string, unknown>): void {
  for (const [path, next] of Object.entries(changes)) setKeyPath(value, path, next)
}

function createVaultTable(down: DBCoreTable, tableName: string): DBCoreTable {
  const schema = down.schema
  const ensureUnlocked = () => {
    if (!vaultKey) throw new Error('Local vault is locked.')
  }

  const decryptMany = async (rows: unknown[]) =>
    Promise.all(
      rows.map((row) =>
        decryptRecord(tableName, schema, row as Record<string, unknown> | undefined),
      ),
    )

  const updateRequest = async (request: DBCoreMutateRequest): Promise<DBCoreMutateRequest> => {
    if (request.type !== 'put' || !request.updates) return request
    const updates = request.updates
    let rows: unknown[]
    let keys: unknown[]
    if (updates.keys) {
      keys = updates.keys
      rows = await down.getMany({ trans: request.trans, keys })
    } else if (request.criteria) {
      const index =
        request.criteria.index === null
          ? schema.primaryKey
          : schema.indexes.find((candidate) => candidate.name === request.criteria?.index)
      if (!index) throw new Error(`Unknown update index on ${tableName}.`)
      const result = await down.query({
        trans: request.trans,
        query: { index, range: request.criteria.range },
        values: true,
      })
      rows = result.result
      keys = rows.map((row) => schema.primaryKey.extractKey?.(row) ?? undefined)
    } else {
      return request
    }
    const plainRows = await decryptMany(rows)
    const filteredRows: Record<string, unknown>[] = []
    const filteredKeys: unknown[] = []
    for (let i = 0; i < plainRows.length; i++) {
      const row = plainRows[i]
      if (!row) continue
      applyChanges(row, updates.changeSpecs[i] ?? request.changeSpec ?? {})
      filteredRows.push(row)
      filteredKeys.push(keys[i])
    }
    const expanded: DBCorePutRequest = { ...request, values: filteredRows, keys: filteredKeys }
    delete expanded.updates
    delete expanded.criteria
    delete expanded.changeSpec
    return expanded
  }

  return {
    ...down,
    get(request) {
      ensureUnlocked()
      return Dexie.Promise.resolve(down.get(request)).then((value) =>
        Dexie.waitFor(decryptRecord(tableName, schema, value)),
      )
    },
    getMany(request) {
      ensureUnlocked()
      return Dexie.Promise.resolve(down.getMany(request)).then((values) =>
        Dexie.waitFor(decryptMany(values)),
      )
    },
    query(request) {
      ensureUnlocked()
      return Dexie.Promise.resolve(down.query(request)).then((result) =>
        request.values === false
          ? result
          : Dexie.waitFor(
              decryptMany(result.result).then((decoded) => ({ ...result, result: decoded })),
            ),
      )
    },
    openCursor(request) {
      ensureUnlocked()
      return Dexie.Promise.resolve(down.openCursor(request)).then((cursor) => {
        if (!cursor || request.values === false) return cursor
        let value: unknown
        const wrapped = Object.create(cursor) as DBCoreCursor
        Object.defineProperty(wrapped, 'key', { get: () => cursor.key })
        Object.defineProperty(wrapped, 'primaryKey', { get: () => cursor.primaryKey })
        Object.defineProperty(wrapped, 'value', { get: () => value })
        Object.defineProperty(wrapped, 'done', { get: () => cursor.done })
        wrapped.start = (callback) =>
          cursor.start(() => {
            Dexie.waitFor(
              decryptRecord(tableName, schema, cursor.value as Record<string, unknown>),
            )
              .then((decoded) => {
                value = decoded
                try {
                  callback()
                } catch (error) {
                  cursor.fail(error instanceof Error ? error : new Error(String(error)))
                }
              })
              .catch((error: unknown) =>
                cursor.fail(error instanceof Error ? error : new Error(String(error))),
              )
          })
        return wrapped
      })
    },
    async count(request) {
      ensureUnlocked()
      return down.count(request)
    },
    mutate(request) {
      ensureUnlocked()
      return Dexie.Promise.resolve(updateRequest(request)).then((expanded) => {
        if (expanded.type !== 'add' && expanded.type !== 'put') return down.mutate(expanded)
        if (!expanded.values) return down.mutate(expanded)
        return Dexie.waitFor(
          Promise.all(
            expanded.values.map((value) =>
              encryptRecord(tableName, schema, value as Record<string, unknown>),
            ),
          ).then((values) =>
            down.mutate({ ...expanded, values } as DBCoreMutateRequest),
          ),
        )
      })
    },
  }
}

export function createLocalVaultMiddleware(): Middleware<DBCore> {
  return {
    stack: 'dbcore',
    name: 'localVault',
    create(down) {
      return {
        ...down,
        table(tableName) {
          return createVaultTable(down.table(tableName), tableName)
        },
      }
    },
  }
}

const passthroughVaultMiddleware: Middleware<DBCore> = {
  stack: 'dbcore',
  name: 'localVaultTestBypass',
  create: (down) => down,
}

export const localVaultMiddleware =
  import.meta.env.MODE === 'test' ||
  (import.meta.env.DEV && import.meta.env.VITE_EXPOSE_E2E_DB === '1')
    ? passthroughVaultMiddleware
    : createLocalVaultMiddleware()

export async function migrateLegacyRecords(
  tables: Array<{ table: Table; schema: DBCoreTableSchema }>,
): Promise<void> {
  if (!vaultKey) throw new Error('Unlock the local vault before migrating local data.')
  for (const { table, schema } of tables) {
    const primaryKeyPath = schema.primaryKey.keyPath
    if (primaryKeyPath === null) {
      throw new Error(`Cannot migrate unsupported primary key schema for ${table.name}.`)
    }
    const primaryIndex = primaryKeyPath
    let lastKey: IDBValidKey | undefined
    while (true) {
      const page =
        lastKey === undefined
          ? table.orderBy(primaryIndex).limit(250)
          : table.where(primaryIndex).above(lastKey).limit(250)
      const rows = await page.toArray() as Record<string, unknown>[]
      if (rows.length === 0) break
      await table.bulkPut(rows)
      lastKey = schema.primaryKey.extractKey?.(rows[rows.length - 1]) as IDBValidKey
      if (rows.length < 250) break
    }
  }
}

export function markLocalVaultMigrationComplete(): void {
  const config = readConfig()
  if (!config) throw new Error('Local vault has not been configured.')
  writeConfig({ ...config, migrationComplete: true })
}
