/** @type {import('tailwindcss').Config} */
const config = {
  content: ['./app/**/*.{js,ts,jsx,tsx}', './src/**/*.{js,ts,jsx,tsx}'],
  theme: {
    extend: {
      colors: {
        brand: {
          DEFAULT: 'rgb(var(--brand-rgb) / <alpha-value>)',
          50: 'rgb(var(--brand-50-rgb) / <alpha-value>)',
          100: 'rgb(var(--brand-100-rgb) / <alpha-value>)',
          200: 'rgb(var(--brand-200-rgb) / <alpha-value>)',
          300: 'rgb(var(--brand-300-rgb) / <alpha-value>)',
          400: 'rgb(var(--brand-400-rgb) / <alpha-value>)',
          500: 'rgb(var(--brand-500-rgb) / <alpha-value>)',
          600: 'rgb(var(--brand-600-rgb) / <alpha-value>)',
          700: 'rgb(var(--brand-700-rgb) / <alpha-value>)',
          800: 'rgb(var(--brand-800-rgb) / <alpha-value>)',
          900: 'rgb(var(--brand-900-rgb) / <alpha-value>)',
        },
        ink: {
          DEFAULT: 'rgb(var(--text-primary-rgb) / <alpha-value>)',
          50: 'rgb(var(--background-rgb) / <alpha-value>)',
          100: 'rgb(var(--surface-rgb) / <alpha-value>)',
          200: 'rgb(var(--border-rgb) / <alpha-value>)',
          300: 'rgb(var(--text-muted-rgb) / <alpha-value>)',
          400: 'rgb(var(--text-secondary-rgb) / <alpha-value>)',
          500: 'rgb(var(--text-tertiary-rgb) / <alpha-value>)',
          600: 'rgb(var(--text-primary-soft-rgb) / <alpha-value>)',
          700: 'rgb(var(--text-primary-rgb) / <alpha-value>)',
          800: 'rgb(var(--surface-elevated-rgb) / <alpha-value>)',
          900: 'rgb(var(--surface-deep-rgb) / <alpha-value>)',
        },
      },
      fontFamily: {
        sans: ['var(--font-body)'],
        heading: ['var(--font-heading)'],
      },
      fontSize: {
        display: ['clamp(2.5rem, 6vw, 4.5rem)', { lineHeight: '1.08', letterSpacing: '-0.03em' }],
        'page-title': ['clamp(1.875rem, 4vw, 2.5rem)', { lineHeight: '1.15', letterSpacing: '-0.02em' }],
        'section-title': ['clamp(1.5rem, 3vw, 2rem)', { lineHeight: '1.2', letterSpacing: '-0.015em' }],
        'card-title': ['1.125rem', { lineHeight: '1.4' }],
        body: ['1rem', { lineHeight: '1.6' }],
        supporting: ['0.875rem', { lineHeight: '1.5' }],
        label: ['0.75rem', { lineHeight: '1.4', letterSpacing: '0.04em' }],
        caption: ['0.75rem', { lineHeight: '1.4' }],
        statistic: ['1.875rem', { lineHeight: '1.2', fontWeight: '700' }],
      },
      boxShadow: {
        card: '0 12px 28px rgba(0, 0, 0, 0.22)',
        'card-hover': '0 18px 42px rgba(0, 0, 0, 0.34)',
      },
    },
  },
  plugins: [],
};

export default config;
