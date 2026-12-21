import type { Config } from 'tailwindcss'

export default {
  content: ['./index.html', './src/**/*.{ts,tsx,vue}'],
  darkMode: ['class', '.p-dark'],
  important: true,
  corePlugins: {
    preflight: false,
  },
  theme: {
    extend: {
      fontFamily: {
        sans: ['var(--type)'],
      },
    },
  },
  plugins: [],
} satisfies Config
