import fs from 'node:fs'
import path from 'node:path'

const publicDir = path.resolve('android/app/src/main/assets/public')
const DEAD_FILES = [
  'cordova.js',
  'cordova_plugins.js',
  '_headers',
  'sw.js',
  'manifest.webmanifest',
]

if (fs.existsSync(publicDir)) {
  for (const rel of DEAD_FILES) {
    const target = path.join(publicDir, rel)
    if (fs.existsSync(target)) {
      fs.unlinkSync(target)
      console.log(`[prune-android-assets] Removed ${rel}`)
    }
  }
}
