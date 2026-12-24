/**
 * The same palette as the web app (coach `app/assets/css/main.css` and
 * `app/utils/chart-colors.ts`). Values here are the ones that don't change with the theme.
 */
const accents = {
  /** Fill of a button or a selected control, always under `onBrand` text. */
  brandAction: '#006b39',
  onBrand: '#ffffff',
  /** Rest and recovery */
  recovery: '#1f6feb',
  modify: '#f2a20c',
  danger: '#e0362c',
  success: '#0a9150',
  /** The first series of a chart */
  chartGreen: '#0a9150',
  /** Nutrition — keep in sync with `macro.*` / `hydration` in `tailwind.config.js` */
  macroCalories: '#f0641e',
  macroCarbs: '#f2a20c',
  macroProtein: '#1f6feb',
  macroFat: '#7c4ddb',
  hydration: '#0c9db0',
  /** One hue per wellness metric, so stacked graphs scan apart (CW-301) */
  wellnessSleep: '#7c4ddb',
  wellnessHrv: '#1f6feb',
  wellnessRestingHr: '#d63a8a',
  wellnessRecovery: '#0a9150',
  /** Z1 to Z7, as on the web */
  zones: [
    '#0a9150', // Z1 green
    '#1f6feb', // Z2 blue
    '#f2a20c', // Z3 amber
    '#f0641e', // Z4 orange
    '#e0362c', // Z5 red
    '#7c4ddb', // Z6 purple
    '#d63a8a', // Z7 pink
  ] as const,
  /** Structure-profile blocks with unknown intensity */
  zoneNeutral: '#8b938e',
  /** Season blocks on the Plan tab; prefer `blockTypeColor()` */
  planBlocks: {
    PREP: '#8b938e',
    BASE: '#1f6feb',
    BUILD: '#f2a20c',
    PEAK: '#e0362c',
    RACE: '#7c4ddb',
    TRANSITION: '#0a9150',
  } as const,
  /** Tiles of `SportIcon`. White on each of these reaches 3:1, the minimum for icons. */
  sports: {
    ride: '#0a9150',
    run: '#e2570f',
    water: '#1f6feb',
    strength: '#7c4ddb',
    outdoor: '#0f8a8a',
    mind: '#c93a7a',
    neutral: '#71717a',
  } as const,
} as const;

type SemanticNeutrals = {
  /** Marks and tints: dots, underlines, selected outlines. As text use `brandOnSurface`. */
  brand: string;
  /** Only for "Watts" in the `Wordmark`. */
  logoGreen: string;
  /**
   * Accents as a FOREGROUND (text / icon tint) on the theme's own surface.
   *
   * The fills are the same in both themes. As text they need a darker shade on light surfaces and
   * a lighter one on dark surfaces to reach 4.5:1, see brandContrast.test.ts.
   * Mirror `--color-*-on-surface` in global.css / `textColor.*` in tailwind.
   */
  brandOnSurface: string;
  modifyOnSurface: string;
  recoveryOnSurface: string;
  hydrationOnSurface: string;
  dangerOnSurface: string;
  successOnSurface: string;
  macroCaloriesOnSurface: string;
  macroCarbsOnSurface: string;
  macroProteinOnSurface: string;
  macroFatOnSurface: string;
  surface: string;
  card: string;
  border: string;
  borderStrong: string;
  textPrimary: string;
  textBody: string;
  textMuted: string;
  tintError: string;
  tintSuccess: string;
  /** @deprecated Prefer `surface` — kept for call sites during migration */
  background: string;
  /** @deprecated Prefer `textPrimary` */
  text: string;
  /** Splash / adaptive-icon light fallback */
  backgroundLight: string;
};

const darkNeutrals: SemanticNeutrals = {
  brand: '#4fcf94',
  logoGreen: '#00dc82',
  brandOnSurface: '#4fcf94',
  modifyOnSurface: '#fbbf24',
  recoveryOnSurface: '#60a5fa',
  hydrationOnSurface: '#22d3ee',
  dangerOnSurface: '#f87171',
  successOnSurface: '#4fcf94',
  macroCaloriesOnSurface: '#fb923c',
  macroCarbsOnSurface: '#fbbf24',
  macroProteinOnSurface: '#60a5fa',
  macroFatOnSurface: '#a98bff',
  surface: '#0b1210',
  card: '#141e1a',
  border: '#2a3932',
  borderStrong: '#41554b',
  textPrimary: '#f4f9f6',
  textBody: '#dce6e0',
  textMuted: '#a9bab1',
  tintError: '#3a1513',
  tintSuccess: '#12301f',
  background: '#0b1210',
  text: '#f4f9f6',
  backgroundLight: '#ffffff',
};

const lightNeutrals: SemanticNeutrals = {
  brand: '#006b39',
  logoGreen: '#00743e',
  brandOnSurface: '#006b39',
  modifyOnSurface: '#9e3f00',
  recoveryOnSurface: '#1d4ed8',
  hydrationOnSurface: '#0e6e80',
  dangerOnSurface: '#b91c1c',
  successOnSurface: '#006b39',
  macroCaloriesOnSurface: '#b03a08',
  macroCarbsOnSurface: '#855000',
  macroProteinOnSurface: '#1d4ed8',
  macroFatOnSurface: '#6032c4',
  surface: '#e7efea',
  card: '#ffffff',
  border: '#cdd5cf',
  borderStrong: '#aab5ad',
  textPrimary: '#09090b',
  textBody: '#27272a',
  textMuted: '#52525b',
  tintError: '#fdeceb',
  tintSuccess: '#e0f3e8',
  background: '#e7efea',
  text: '#09090b',
  backgroundLight: '#ffffff',
};

export const Themes = {
  dark: { ...accents, ...darkNeutrals },
  light: { ...accents, ...lightNeutrals },
} as const;

export type ThemeColors = (typeof Themes)['dark'];

/**
 * Dark theme map (legacy export). Prefer `useThemeColors()` / `Themes` for
 * theme-aware surfaces. Fills are identical on both maps,
 * but `brand` and the `*OnSurface` colours are not: read off this export they are pinned
 * to the dark value and fail contrast in light mode.
 */
export const Colors: ThemeColors = Themes.dark;

/** Resolve the active palette for non-React call sites (widget sync, etc.). */
export function themeColors(scheme: string | null | undefined): ThemeColors {
  return scheme === 'light' ? Themes.light : Themes.dark;
}

/** 0-based zone index; clamps to the last ramp entry for overflow zones. */
export function zoneColor(index: number): string {
  const zones: readonly string[] = Colors.zones;
  if (!Number.isFinite(index) || index < 0) return zones[0] ?? Colors.zoneNeutral;
  if (index >= zones.length) return zones[zones.length - 1] ?? Colors.zoneNeutral;
  return zones[index] ?? Colors.zoneNeutral;
}

/** Plan block / phase type → accent hex from `Colors.planBlocks`. */
export function blockTypeColor(type: string | null | undefined): string {
  const key = (type ?? '').trim().toUpperCase() as keyof typeof Colors.planBlocks;
  return Colors.planBlocks[key] ?? Colors.chartGreen;
}
