import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import { VitePWA } from 'vite-plugin-pwa'
import path from 'path'
import fs from 'node:fs'

const webPkg = JSON.parse(
  fs.readFileSync(new URL('./package.json', import.meta.url), 'utf8'),
) as { version: string }

// https://vitejs.dev/config/
export default defineConfig(({ mode }) => {
  const isCapacitor = mode === 'capacitor'

  return {
    define: {
      __APP_VERSION__: JSON.stringify(webPkg.version),
    },
    plugins: [
      react(),
      ...(!isCapacitor
        ? [
            VitePWA({
      strategies: 'injectManifest',
      srcDir: 'src/pwa',
      filename: 'sw.ts',
      registerType: 'prompt', // never auto-update mid-session
      injectManifest: {
        globPatterns: ['**/*.{js,css,html,ico,png,svg,webp,woff2}'],
      },
      manifest: {
        id: '/',
        name: 'Sanchay',
        short_name: 'Sanchay',
        description: 'Android personal finance app with a web companion',
        display: 'standalone',
        start_url: '/?source=pwa',
        scope: '/',
        theme_color: '#09090b',
        background_color: '#09090b',
        lang: 'en',
        categories: ['finance'],
        icons: [
          {
            src: '/icons/icon-192.png',
            sizes: '192x192',
            type: 'image/png',
          },
          {
            src: '/icons/icon-512.png',
            sizes: '512x512',
            type: 'image/png',
          },
          {
            src: '/icons/icon-512-maskable.png',
            sizes: '512x512',
            type: 'image/png',
            purpose: 'maskable',
          },
        ],
        shortcuts: [
          {
            name: 'Add Expense',
            short_name: 'Expense',
            url: '/transactions/new?type=expense',
            icons: [{ src: '/icons/shortcut-expense.png', sizes: '96x96' }],
          },
          {
            name: 'Add Income',
            short_name: 'Income',
            url: '/transactions/new?type=income',
            icons: [{ src: '/icons/shortcut-income.png', sizes: '96x96' }],
          },
          {
            name: 'Reports',
            short_name: 'Reports',
            url: '/reports/summary',
            icons: [{ src: '/icons/shortcut-reports.png', sizes: '96x96' }],
          },
        ],
        share_target: {
          action: '/share-target',
          method: 'POST',
          enctype: 'multipart/form-data',
          params: {
            title: 'title',
            text: 'text',
            url: 'url',
            files: [
              {
                name: 'files',
                accept: [
                  '.csv',
                  'text/csv',
                  '.mmbak',
                  '.sqlite',
                  '.db',
                  '.enc',
                  '.sanchay.enc',
                  'image/*',
                ],
              },
            ],
          },
        },
      },
      devOptions: {
        enabled: false,
        type: 'module',
      },
    }),
          ]
        : [
            {
              name: 'sanchay-capacitor-pwa-stub',
              resolveId(id: string) {
                if (id === 'virtual:pwa-register') return '\0virtual:pwa-register'
                return undefined
              },
              load(id: string) {
                if (id === '\0virtual:pwa-register') {
                  return 'export function registerSW() { return async () => {}; }'
                }
                return undefined
              },
            },
            {
              name: 'sanchay-capacitor-html',
              apply: 'build',
              transformIndexHtml(html: string) {
                return html.replace(/^\s*<link rel="manifest" href="\/manifest\.webmanifest" \/>\r?\n?/m, '')
              },
            },
            {
              name: 'sanchay-capacitor-prune',
              apply: 'build',
              closeBundle() {
                const headersPath = path.resolve(__dirname, 'dist/_headers')
                if (fs.existsSync(headersPath)) {
                  fs.unlinkSync(headersPath)
                }
              },
            },
          ]),
    {
      name: 'sanchay-csp-meta',
      apply: 'build',
      transformIndexHtml() {
        return [
          {
            tag: 'meta',
            attrs: {
              'http-equiv': 'Content-Security-Policy',
              content:
                "default-src 'self' capacitor://localhost https://localhost; script-src 'self' capacitor://localhost https://localhost 'wasm-unsafe-eval' 'sha256-jZWeIDIqwAFS68C0/fPc9XBwL7Rez5ERtSQSQbkDejQ='; style-src 'self' capacitor://localhost https://localhost 'unsafe-inline'; img-src 'self' capacitor://localhost https://localhost data: blob: https://fxcjmngnmagiqlzrwaqc.supabase.co; connect-src 'self' capacitor://localhost https://localhost https://fxcjmngnmagiqlzrwaqc.supabase.co wss://fxcjmngnmagiqlzrwaqc.supabase.co; font-src 'self' capacitor://localhost https://localhost data:; object-src 'none'; base-uri 'self'; form-action 'self';",
            },
            injectTo: 'head-prepend',
          },
        ]
      },
    },
  ],
  resolve: {
    alias: [
      { find: '@', replacement: path.resolve(__dirname, './src') },
      { find: '@sanchay/shared/tables', replacement: path.resolve(__dirname, '../../packages/shared/src/tables.ts') },
      { find: '@sanchay/shared/currency', replacement: path.resolve(__dirname, '../../packages/shared/src/currency.ts') },
      { find: '@sanchay/shared', replacement: path.resolve(__dirname, '../../packages/shared/src/index.ts') },
    ],
  },
  build: {
    rollupOptions: {
      output: {
        manualChunks: {
          vendor: ['react', 'react-dom', 'react-router-dom'],
          db: ['dexie', 'dexie-react-hooks'],
        },
      },
    },
  },
  }
})
