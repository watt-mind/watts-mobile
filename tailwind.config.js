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
         * `brand` marks and tints (dots, underlines, outlines).
         * `brand-action` fills buttons and selected controls, always under `text-on-brand`.
         */
        brand: {
          DEFAULT: 'rgb(var(--color-brand) / <alpha-value>)',
          action: 'rgb(var(--color-brand-action) / <alpha-value>)',
        },
        'on-brand': 'rgb(var(--color-on-brand) / <alpha-value>)',
        recovery: 'rgb(var(--color-recovery) / <alpha-value>)',
        modify: 'rgb(var(--color-modify) / <alpha-value>)',
        danger: 'rgb(var(--color-danger) / <alpha-value>)',
        success: 'rgb(var(--color-success) / <alpha-value>)',
        macro: {
          calories: 'rgb(var(--color-macro-calories) / <alpha-value>)',
          carbs: 'rgb(var(--color-macro-carbs) / <alpha-value>)',
          protein: 'rgb(var(--color-macro-protein) / <alpha-value>)',
          fat: 'rgb(var(--color-macro-fat) / <alpha-value>)',
        },
        hydration: 'rgb(var(--color-hydration) / <alpha-value>)',
        /** Neutrals */
        surface: 'rgb(var(--color-surface) / <alpha-value>)',
        card: 'rgb(var(--color-card) / <alpha-value>)',
        border: {
          DEFAULT: 'rgb(var(--color-border) / <alpha-value>)',
          strong: 'rgb(var(--color-border-strong) / <alpha-value>)',
          control: 'rgb(var(--color-border-control) / <alpha-value>)',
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
        zone: {
          1: 'rgb(var(--color-zone-1) / <alpha-value>)',
          2: 'rgb(var(--color-zone-2) / <alpha-value>)',
          3: 'rgb(var(--color-zone-3) / <alpha-value>)',
          4: 'rgb(var(--color-zone-4) / <alpha-value>)',
          5: 'rgb(var(--color-zone-5) / <alpha-value>)',
          6: 'rgb(var(--color-zone-6) / <alpha-value>)',
          7: 'rgb(var(--color-zone-7) / <alpha-value>)',
          neutral: 'rgb(var(--color-zone-neutral) / <alpha-value>)',
        },
      },
      /**
       * As text an accent takes a darker shade on light and a lighter one on dark than as a fill,
       * to reach 4.5:1. Tailwind's `textColor` only feeds text utilities, so `text-modify` and
       * `bg-modify` can differ. docs/DESIGN.md explains the rule.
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
