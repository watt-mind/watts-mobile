/** Classes of the nutrition colours. In styles use `macro*` and `hydration` of `useThemeColors()`. */
export const NutritionAccentClasses = {
  calories: { text: 'text-macro-calories', bg: 'bg-macro-calories' },
  carbs: { text: 'text-macro-carbs', bg: 'bg-macro-carbs' },
  protein: { text: 'text-macro-protein', bg: 'bg-macro-protein' },
  fat: { text: 'text-macro-fat', bg: 'bg-macro-fat' },
  hydration: { text: 'text-hydration', bg: 'bg-hydration' },
} as const;
