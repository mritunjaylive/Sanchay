import js from '@eslint/js'
import tsParser from '@typescript-eslint/parser'
import tsPlugin from '@typescript-eslint/eslint-plugin'
import reactHooksPlugin from 'eslint-plugin-react-hooks'
import jsxA11yPlugin from 'eslint-plugin-jsx-a11y'

/** Custom lightweight i18n guard flagging hardcoded English JSX text nodes. */
const localI18nPlugin = {
  rules: {
    'no-literal-jsx-text': {
      meta: {
        type: 'suggestion',
        docs: { description: 'Disallow untranslated literal words in JSX text nodes' },
        schema: [],
      },
      create(context) {
        return {
          JSXText(node) {
            const trimmed = node.value.replace(/\s+/g, ' ').trim()
            if (!trimmed) return
            // Ignore punctuation, numbers, currency signs, emojis, and standalone symbols
            if (!/[a-zA-Z]{2,}/.test(trimmed)) return
            // Ignore brand/technical constants like Sanchay, CSV, PDF, Ctrl+Enter, ⌘K
            if (/^(Sanchay|CSV|TSV|PDF|JSON|SQLite|Ctrl\+|\.\w+|OK|ON|OFF|ROI)$/i.test(trimmed)) return
            context.report({
              node,
              message: `Untranslated JSX text "${trimmed.slice(0, 40)}" — wrap with t(...)`,
            })
          },
        }
      },
    },
  },
}

export default [
  {
    ignores: ['dist/**', 'node_modules/**', 'coverage/**', 'playwright-report/**', 'test-results/**', '*.config.*', '*.config.js', '*.config.ts'],
  },
  js.configs.recommended,
  {
    files: ['scripts/**/*.{js,mjs,cjs}'],
    languageOptions: {
      ecmaVersion: 'latest',
      sourceType: 'module',
      globals: { console: 'readonly', process: 'readonly', URL: 'readonly', Buffer: 'readonly' },
    },
  },
  {
    files: ['**/*.{ts,tsx}'],
    languageOptions: {
      parser: tsParser,
      parserOptions: {
        ecmaVersion: 'latest',
        sourceType: 'module',
        ecmaFeatures: { jsx: true },
      },
    },
    plugins: {
      '@typescript-eslint': tsPlugin,
      'react-hooks': reactHooksPlugin,
      'jsx-a11y': jsxA11yPlugin,
      'local-i18n': localI18nPlugin,
    },
    rules: {
      ...tsPlugin.configs.recommended?.rules,
      ...reactHooksPlugin.configs.recommended.rules,
      ...jsxA11yPlugin.configs.recommended.rules,
      // TypeScript handles undef and overload checks natively
      'no-undef': 'off',
      'no-redeclare': 'off',
      'no-useless-assignment': 'off',
      '@typescript-eslint/no-explicit-any': 'warn',
      '@typescript-eslint/no-unused-vars': 'off',
      'no-console': ['warn', { allow: ['warn', 'error'] }],
      'jsx-a11y/click-events-have-key-events': 'error',
      'jsx-a11y/no-static-element-interactions': 'error',
      'jsx-a11y/no-noninteractive-element-interactions': 'error',
      'jsx-a11y/no-autofocus': 'error',
    },
  },
  {
    files: [
      'src/features/auth/components/AppLockModal.tsx',
      'src/features/auth/components/ChangePasswordModal.tsx',
      'src/features/auth/screens/UpdatePasswordScreen.tsx',
      'src/features/auth/screens/SignUpScreen.tsx',
    ],
    rules: {
      'local-i18n/no-literal-jsx-text': 'error',
    },
  },
]
