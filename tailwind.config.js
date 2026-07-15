/** @type {import('tailwindcss').Config} */
export default {
  content: [
    "./index.html",
    "./src/**/*.{js,ts,jsx,tsx}",
  ],
  darkMode: 'class',
  theme: {
    extend: {
      colors: {
        primary: {
          // These resolve to CSS variables so we can theme at runtime.
          50: 'rgb(var(--color-primary-50) / <alpha-value>)',
          100: 'rgb(var(--color-primary-100) / <alpha-value>)',
          500: 'rgb(var(--color-primary-500) / <alpha-value>)',
          600: 'rgb(var(--color-primary-600) / <alpha-value>)',
          700: 'rgb(var(--color-primary-700) / <alpha-value>)',
        },
        // Semantic surface + ink tokens (defined in index.css, flipped by html.dark).
        canvas: 'rgb(var(--bg) / <alpha-value>)',
        surface: 'rgb(var(--surface) / <alpha-value>)',
        elevated: 'rgb(var(--surface-2) / <alpha-value>)',
        line: {
          DEFAULT: 'rgb(var(--border) / <alpha-value>)',
          strong: 'rgb(var(--border-strong) / <alpha-value>)',
        },
        ink: {
          DEFAULT: 'rgb(var(--ink) / <alpha-value>)',
          muted: 'rgb(var(--ink-muted) / <alpha-value>)',
          subtle: 'rgb(var(--ink-subtle) / <alpha-value>)',
        },
        success: { DEFAULT: 'rgb(var(--success) / <alpha-value>)', bg: 'rgb(var(--success-bg) / <alpha-value>)' },
        warning: { DEFAULT: 'rgb(var(--warning) / <alpha-value>)', bg: 'rgb(var(--warning-bg) / <alpha-value>)' },
        danger: { DEFAULT: 'rgb(var(--danger) / <alpha-value>)', bg: 'rgb(var(--danger-bg) / <alpha-value>)' },
        info: { DEFAULT: 'rgb(var(--info) / <alpha-value>)', bg: 'rgb(var(--info-bg) / <alpha-value>)' },
      },
      fontFamily: {
        mono: 'var(--font-mono)',
      },
      // Additive only — new named tokens the redesign opts into. We deliberately
      // do NOT remap Tailwind's default `rounded` / `shadow` scale so untouched
      // components keep their current look until migrated.
      borderRadius: {
        card: 'var(--radius-lg)',
      },
      boxShadow: {
        panel: 'var(--shadow-md)',
        pop: 'var(--shadow-lg)',
      },
      transitionTimingFunction: {
        'out-quint': 'var(--ease-out)',
      },
    },
  },
  plugins: [],
}

