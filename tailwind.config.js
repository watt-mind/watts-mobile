/** @type {import('tailwindcss').Config} */
module.exports = {
  content: [
    './app/**/*.{js,jsx,ts,tsx}',
    './src/**/*.{js,jsx,ts,tsx}',
    './components/**/*.{js,jsx,ts,tsx}',
  ],
  presets: [require('nativewind/preset')],
  theme: {
    extend: {
      colors: {
        /**
         * `brand` marks and tints (dots, underlines, outlines), one shade per theme.
         * `brand-action` fills buttons and selected controls, always under `text-on-brand`.
         */
        brand: {
          DEFAULT: 'rgb(var(--color-brand-on-surface) / <alpha-value>)',
          action: '#006b39',
        },
        'on-brand': '#ffffff',
        recovery: '#1f6feb',
        modify: '#f2a20c',
        danger: '#e0362c',
        success: '#0a9150',
        /** Nutrition macros — keep in sync with Colors.macro* / NutritionAccents */
        macro: {
          calories: '#f0641e',
          carbs: '#f2a20c',
          protein: '#1f6feb',
          fat: '#7c4ddb',
        },
        hydration: '#0c9db0',
        /** Semantic neutrals — CSS variables resolve per OS appearance */
        surface: 'rgb(var(--color-surface) / <alpha-value>)',
        card: 'rgb(var(--color-card) / <alpha-value>)',
        border: {
          DEFAULT: 'rgb(var(--color-border) / <alpha-value>)',
          strong: 'rgb(var(--color-border-strong) / <alpha-value>)',
        },
        text: {
          primary: 'rgb(var(--color-text-primary) / <alpha-value>)',
          body: 'rgb(var(--color-text-body) / <alpha-value>)',
          muted: 'rgb(var(--color-text-muted) / <alpha-value>)',
        },
        tint: {
          error: 'rgb(var(--color-tint-error) / <alpha-value>)',
          success: 'rgb(var(--color-tint-success) / <alpha-value>)',
        },
        // Z1→Z7 — keep in sync with Colors.zones in src/theme/colors.ts
        zone: {
          1: '#0a9150',
          2: '#1f6feb',
          3: '#f2a20c',
          4: '#f0641e',
          5: '#e0362c',
          6: '#7c4ddb',
          7: '#d63a8a',
          neutral: '#8b938e',
        },
      },
      /**
       * Accents resolve per theme as TEXT; as fills (`bg-*` / `border-*`) they
       * stay the vivid invariant value. Tailwind's `textColor` scale only feeds
       * text utilities, so the two diverge without touching a single call site.
       *
       * No accent reaches 4.5:1 as text on both the light and the dark surface, so text takes a
       * darker or lighter shade. Values are in global.css; docs/DESIGN.md explains the rule.
       */
      textColor: {
        brand: 'rgb(var(--color-brand-on-surface) / <alpha-value>)',
        modify: 'rgb(var(--color-modify-on-surface) / <alpha-value>)',
        recovery: 'rgb(var(--color-recovery-on-surface) / <alpha-value>)',
        hydration: 'rgb(var(--color-hydration-on-surface) / <alpha-value>)',
        danger: 'rgb(var(--color-danger-on-surface) / <alpha-value>)',
        success: 'rgb(var(--color-success-on-surface) / <alpha-value>)',
        macro: {
          calories: 'rgb(var(--color-macro-calories-on-surface) / <alpha-value>)',
          carbs: 'rgb(var(--color-macro-carbs-on-surface) / <alpha-value>)',
          protein: 'rgb(var(--color-macro-protein-on-surface) / <alpha-value>)',
          fat: 'rgb(var(--color-macro-fat-on-surface) / <alpha-value>)',
        },
      },
    },
  },
  plugins: [],
};
