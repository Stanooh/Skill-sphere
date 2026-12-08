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
        sans: ['Inter', 'system-ui', '-apple-system', 'sans-serif'],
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
