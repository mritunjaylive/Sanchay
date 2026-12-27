#!/usr/bin/env node
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const __filename = fileURLToPath(import.meta.url)
const __dirname = path.dirname(__filename)
const webRoot = path.resolve(__dirname, '..')
const srcDir = path.resolve(webRoot, 'src')

const enDir = path.resolve(srcDir, 'i18n/locales/en')
const hiDir = path.resolve(srcDir, 'i18n/locales/hi')

function loadJson(filePath) {
  return JSON.parse(fs.readFileSync(filePath, 'utf-8'))
}

function flattenKeys(obj, prefix = '') {
  let keys = []
  for (const [k, v] of Object.entries(obj)) {
    const fullKey = prefix ? `${prefix}.${k}` : k
    if (v && typeof v === 'object' && !Array.isArray(v)) {
      keys = keys.concat(flattenKeys(v, fullKey))
    } else {
      keys.push(fullKey)
    }
  }
  return keys
}

function loadSplitLocale(dir, label) {
  if (!fs.existsSync(dir)) {
    console.error(`❌ Missing locale directory: ${dir}`)
    process.exit(1)
  }
  const files = fs.readdirSync(dir).filter((f) => f.endsWith('.json')).sort()
  const keyToChunk = new Map()
  const duplicates = []
  for (const file of files) {
    const data = loadJson(path.join(dir, file))
    for (const key of flattenKeys(data)) {
      if (keyToChunk.has(key)) {
        duplicates.push(`${key} (in ${keyToChunk.get(key)} and ${file})`)
      } else {
        keyToChunk.set(key, file)
      }
    }
  }
  if (duplicates.length > 0) {
    console.error(`❌ Duplicate keys across ${label} locale chunks (${duplicates.length}):`)
    for (const d of duplicates) console.error(`  - ${d}`)
    process.exit(1)
  }
  return { files, keyToChunk, keys: new Set(keyToChunk.keys()) }
}

const en = loadSplitLocale(enDir, 'en')
const hi = loadSplitLocale(hiDir, 'hi')

const enKeys = en.keys
const hiKeys = hi.keys

let hasError = false

if (JSON.stringify(en.files) !== JSON.stringify(hi.files)) {
  hasError = true
  console.error(`❌ Locale chunk file mismatch: en=[${en.files.join(', ')}] vs hi=[${hi.files.join(', ')}]`)
}

// Ensure every key lives in the exact same chunk in en and hi
const chunkMismatches = []
for (const [key, enChunk] of en.keyToChunk.entries()) {
  const hiChunk = hi.keyToChunk.get(key)
  if (hiChunk && hiChunk !== enChunk) {
    chunkMismatches.push(`${key}: en/${enChunk} vs hi/${hiChunk}`)
  }
}
if (chunkMismatches.length > 0) {
  hasError = true
  console.error(`❌ Keys placed in different chunks between en and hi (${chunkMismatches.length}):`)
  for (const m of chunkMismatches) console.error(`  - ${m}`)
}

// Extract keys from source files
const usedKeys = new Set()
const usedKeyLocations = new Map() // key -> [file:line]

function scanDir(dir) {
  const entries = fs.readdirSync(dir, { withFileTypes: true })
  for (const entry of entries) {
    const fullPath = path.join(dir, entry.name)
    if (entry.isDirectory()) {
      if (entry.name !== '__tests__' && entry.name !== 'node_modules') {
        scanDir(fullPath)
      }
    } else if (/\.(tsx?|jsx?)$/.test(entry.name) && !entry.name.endsWith('.d.ts')) {
      scanFile(fullPath)
    }
  }
}

function scanFile(filePath) {
  const content = fs.readFileSync(filePath, 'utf-8')
  const lines = content.split('\n')

  const tRegex = /\bt\(\s*['"]([a-zA-Z0-9_.-]+)['"]/g
  const titleKeyRegex = /\btitleKey:\s*['"]([a-zA-Z0-9_.-]+)['"]/g
  const labelKeyRegex = /\blabelKey:\s*['"]([a-zA-Z0-9_.-]+)['"]/g
  const matchPatterns = [tRegex, titleKeyRegex, labelKeyRegex]

  for (let lineNum = 0; lineNum < lines.length; lineNum++) {
    const line = lines[lineNum]
    for (const pat of matchPatterns) {
      pat.lastIndex = 0
      let match
      while ((match = pat.exec(line)) !== null) {
        const key = match[1]
        if (key && !key.includes('${') && key.includes('.')) {
          usedKeys.add(key)
          if (!usedKeyLocations.has(key)) {
            usedKeyLocations.set(key, [])
          }
          const relPath = path.relative(webRoot, filePath)
          usedKeyLocations.get(key).push(`${relPath}:${lineNum + 1}`)
        }
      }
    }
  }
}

scanDir(srcDir)

console.log(`Auditing split i18n keys across codebase...`)
console.log(`Chunks (${en.files.length}): ${en.files.join(', ')}`)
console.log(`Total keys in en/*: ${enKeys.size}`)
console.log(`Total keys in hi/*: ${hiKeys.size}`)
console.log(`Total keys used in code: ${usedKeys.size}`)

const missingInEn = []
const missingInHi = []

for (const key of usedKeys) {
  if (!enKeys.has(key)) missingInEn.push(key)
  if (!hiKeys.has(key)) missingInHi.push(key)
}

const enKeysNotInHi = []
for (const key of enKeys) {
  if (!hiKeys.has(key)) enKeysNotInHi.push(key)
}

const hiKeysNotInEn = []
for (const key of hiKeys) {
  if (!enKeys.has(key)) hiKeysNotInEn.push(key)
}

if (missingInEn.length > 0) {
  hasError = true
  console.error(`\n❌ Keys used in code but missing from en/* (${missingInEn.length}):`)
  for (const k of missingInEn.sort()) {
    console.error(`  - ${k} (used at ${usedKeyLocations.get(k)?.[0]})`)
  }
}

if (missingInHi.length > 0) {
  hasError = true
  console.error(`\n❌ Keys used in code but missing from hi/* (${missingInHi.length}):`)
  for (const k of missingInHi.sort()) {
    console.error(`  - ${k} (used at ${usedKeyLocations.get(k)?.[0]})`)
  }
}

if (enKeysNotInHi.length > 0) {
  hasError = true
  console.error(`\n❌ Keys defined in en/* but missing from hi/* (${enKeysNotInHi.length}):`)
  for (const k of enKeysNotInHi.sort()) console.error(`  - ${k}`)
}

if (hiKeysNotInEn.length > 0) {
  hasError = true
  console.error(`\n❌ Keys defined in hi/* but missing from en/* (${hiKeysNotInEn.length}):`)
  for (const k of hiKeysNotInEn.sort()) console.error(`  - ${k}`)
}

const unusedEnKeys = []
for (const key of enKeys) {
  if (!usedKeys.has(key)) unusedEnKeys.push(key)
}

if (unusedEnKeys.length > 0) {
  console.warn(`\n⚠️  Keys in en/* not statically detected in code (warning only, ${unusedEnKeys.length}):`)
  for (const k of unusedEnKeys.slice(0, 10)) console.warn(`  - ${k}`)
  if (unusedEnKeys.length > 10) console.warn(`  ... and ${unusedEnKeys.length - 10} more`)
}

if (hasError) {
  console.error(`\n❌ i18n check failed. Please sync all keys between code, en/*, and hi/*.`)
  process.exit(1)
} else {
  console.log(`\n✅ All split locale chunks match and every used key exists in both en and hi!`)
}
