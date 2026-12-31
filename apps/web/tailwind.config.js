/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{js,ts,jsx,tsx}'],
  darkMode: 'class',
  theme: {
    extend: {
      colors: {
        // CSS variable-driven tokens — actual values set in CSS
        surface: 'hsl(var(--color-surface) / <alpha-value>)',
        'surface-elevated': 'hsl(var(--color-surface-elevated) / <alpha-value>)',
        'surface-overlay': 'hsl(var(--color-surface-overlay) / <alpha-value>)',
        'day-header': 'hsl(var(--color-day-header) / <alpha-value>)',
        'balance-panel': 'hsl(var(--color-balance-panel) / <alpha-value>)',
        'balance-panel-foreground': 'hsl(var(--color-balance-panel-foreground) / <alpha-value>)',
        'sidebar-bg': 'hsl(var(--color-sidebar-bg) / <alpha-value>)',
        'sidebar-foreground': 'hsl(var(--color-sidebar-foreground) / <alpha-value>)',
        text: 'hsl(var(--color-text) / <alpha-value>)',
        'text-muted': 'hsl(var(--color-text-muted) / <alpha-value>)',
        'text-subtle': 'hsl(var(--color-text-subtle) / <alpha-value>)',
        border: 'hsl(var(--color-border) / <alpha-value>)',
        'border-subtle': 'hsl(var(--color-border-subtle) / <alpha-value>)',
        primary: 'hsl(var(--color-primary) / <alpha-value>)',
        'primary-text': 'hsl(var(--color-primary-text) / <alpha-value>)',
        'primary-foreground': 'hsl(var(--color-primary-foreground) / <alpha-value>)',
        accent: 'hsl(var(--color-accent) / <alpha-value>)',
        'accent-foreground': 'hsl(var(--color-primary-foreground) / <alpha-value>)',
        highlight: 'hsl(var(--color-highlight) / <alpha-value>)',
        'highlight-foreground': 'hsl(var(--color-highlight-foreground) / <alpha-value>)',
        gold: 'hsl(var(--color-gold) / <alpha-value>)',
        'gold-foreground': 'hsl(var(--color-gold-foreground) / <alpha-value>)',
        success: 'hsl(var(--color-success) / <alpha-value>)',
        warning: 'hsl(var(--color-warning) / <alpha-value>)',
        danger: 'hsl(var(--color-danger) / <alpha-value>)',
        'danger-foreground': 'hsl(var(--color-danger-foreground) / <alpha-value>)',
        income: 'hsl(var(--color-income) / <alpha-value>)',
        'income-on-day': 'hsl(var(--color-income-on-day) / <alpha-value>)',
        expense: 'hsl(var(--color-expense) / <alpha-value>)',
        'expense-on-panel': 'hsl(var(--color-expense-on-panel) / <alpha-value>)',
        'settings-profile': 'hsl(var(--color-settings-profile) / <alpha-value>)',
        'settings-preferences': 'hsl(var(--color-settings-preferences) / <alpha-value>)',
        'settings-transactions': 'hsl(var(--color-settings-transactions) / <alpha-value>)',
        'settings-privacy': 'hsl(var(--color-settings-privacy) / <alpha-value>)',
        'settings-notifications': 'hsl(var(--color-settings-notifications) / <alpha-value>)',
        'settings-data': 'hsl(var(--color-settings-data) / <alpha-value>)',
        'settings-about': 'hsl(var(--color-settings-about) / <alpha-value>)',
      },
      textColor: {
        primary: 'hsl(var(--color-primary-text) / <alpha-value>)',
      },
      borderColor: {
        primary: 'hsl(var(--color-primary-text) / <alpha-value>)',
      },
      ringColor: {
        primary: 'hsl(var(--color-primary-text) / <alpha-value>)',
      },
      stroke: {
        primary: 'hsl(var(--color-primary-text))',
      },
      boxShadow: {
        xs: '0 1px 2px 0 rgb(0 0 0 / 0.05)',
        glow: '0 4px 16px -4px hsl(var(--color-primary) / 0.22)',
        'glow-lg': '0 6px 22px -6px hsl(var(--color-primary) / 0.28)',
      },
      backdropBlur: {
        xs: '2px',
      },
      fontFamily: {
        sans: [
          'Inter',
          '-apple-system',
          'BlinkMacSystemFont',
          'Segoe UI',
          'Roboto',
          'Noto Sans Devanagari',
          'sans-serif',
        ],
        cinzel: ['Cinzel', 'Khand', 'Noto Sans Devanagari', 'Georgia', 'Times New Roman', 'serif'],
        khand: ['Khand', 'Noto Sans Devanagari', 'system-ui', 'sans-serif'],
      },
      borderRadius: {
        xs: '0.25rem',
        sm: '0.375rem',
        md: '0.5rem',
        lg: '0.75rem',
        xl: '1rem',
        '2xl': '1.25rem',
        '3xl': '1.5rem',
      },
      spacing: {
        'safe-bottom': 'env(safe-area-inset-bottom)',
        'safe-top': 'env(safe-area-inset-top)',
      },
      minHeight: {
        touch: '44px',
      },
      minWidth: {
        touch: '44px',
      },
      animation: {
        'fade-in': 'fadeIn 150ms cubic-bezier(0.22, 1, 0.36, 1)',
        'fade-out': 'fadeOut 150ms cubic-bezier(0.22, 1, 0.36, 1)',
        'slide-up': 'slideUp 200ms cubic-bezier(0.22, 1, 0.36, 1)',
        'slide-down': 'slideDown 200ms cubic-bezier(0.22, 1, 0.36, 1)',
        'scale-in': 'scaleIn 150ms cubic-bezier(0.22, 1, 0.36, 1)',
        'sheet-up': 'sheetUp 250ms cubic-bezier(0.22, 1, 0.36, 1)',
        shimmer: 'shimmer 2s infinite linear',
        'fade-up': 'fadeUp 480ms cubic-bezier(0.22, 1, 0.36, 1) backwards',
        'page-in': 'pageIn 260ms cubic-bezier(0.22, 1, 0.36, 1)',
        pop: 'pop 320ms cubic-bezier(0.34, 1.56, 0.64, 1)',
        float: 'float 4s ease-in-out infinite',
      },
      keyframes: {
        fadeIn: {
          '0%': { opacity: '0' },
          '100%': { opacity: '1' },
        },
        fadeOut: {
          '0%': { opacity: '1' },
          '100%': { opacity: '0' },
        },
        slideUp: {
          '0%': { transform: 'translateY(100%)', opacity: '0' },
          '100%': { transform: 'translateY(0)', opacity: '1' },
        },
        slideDown: {
          '0%': { transform: 'translateY(-100%)', opacity: '0' },
          '100%': { transform: 'translateY(0)', opacity: '1' },
        },
        scaleIn: {
          '0%': { transform: 'scale(0.95)', opacity: '0' },
          '100%': { transform: 'scale(1)', opacity: '1' },
        },
        sheetUp: {
          '0%': { transform: 'translateY(100%)' },
          '100%': { transform: 'translateY(0)' },
        },
        shimmer: {
          '0%': { transform: 'translateX(-100%)' },
          '100%': { transform: 'translateX(100%)' },
        },
        fadeUp: {
          '0%': { opacity: '0', transform: 'translateY(14px)' },
          '100%': { opacity: '1', transform: 'translateY(0)' },
        },
        pageIn: {
          '0%': { opacity: '0' },
          '100%': { opacity: '1' },
        },
        pop: {
          '0%': { transform: 'scale(0.6)', opacity: '0' },
          '100%': { transform: 'scale(1)', opacity: '1' },
        },
        float: {
          '0%, 100%': { transform: 'translateY(0)' },
          '50%': { transform: 'translateY(-6px)' },
        },
      },
    },
  },
  plugins: [
    // Built-in animation utility classes (animate-in, fade-in, zoom-in-95, slide-in-from-bottom)
    function ({ addUtilities }) {
      addUtilities({
        '.animate-in': {
          'animation-duration': '150ms',
          'animation-timing-function': 'cubic-bezier(0.22, 1, 0.36, 1)',
          'animation-fill-mode': 'both',
        },
        '.animate-out': {
          'animation-duration': '150ms',
          'animation-timing-function': 'cubic-bezier(0.22, 1, 0.36, 1)',
          'animation-fill-mode': 'both',
        },
        '.fade-in': {
          animation: 'fadeIn 150ms cubic-bezier(0.22, 1, 0.36, 1)',
        },
        '.fade-out': {
          animation: 'fadeOut 150ms cubic-bezier(0.22, 1, 0.36, 1)',
        },
        '.zoom-in-95': {
          animation: 'scaleIn 150ms cubic-bezier(0.22, 1, 0.36, 1)',
        },
        '.slide-in-from-bottom': {
          animation: 'sheetUp 250ms cubic-bezier(0.22, 1, 0.36, 1)',
        },
        '.slide-in-from-top': {
          animation: 'slideDown 200ms cubic-bezier(0.22, 1, 0.36, 1)',
        },
        '.no-scrollbar': {
          '-ms-overflow-style': 'none',
          'scrollbar-width': 'none',
          '&::-webkit-scrollbar': {
            display: 'none',
          },
        },
      })
    },
  ],
}
