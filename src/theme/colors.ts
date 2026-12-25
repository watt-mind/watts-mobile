import tokens from './tokens.json';

/**
 * Every colour of the app. The values come from `tokens.json`, a copy of
 * `shared/colors/tokens.json` in the web app (coach), so change them there first.
 * `pnpm colors` writes the variables in `global.css` from this file. docs/DESIGN.md explains the names.
 */
type Scheme = 'light' | 'dark';

/** `top` painted over `base` at the given opacity. */
function mix(top: string, base: string, opacity: number): string {
  const part = (hex: string, at: number) => parseInt(hex.slice(at, at + 2), 16);
  return `#${[1, 3, 5]
    .map((at) => Math.round(part(top, at) * opacity + part(base, at) * (1 - opacity)))
    .map((value) => value.toString(16).padStart(2, '0'))
    .join('')}`;
}

function palette(scheme: Scheme) {
  const { surface, border, text, status, data, line, sportGlyph } = tokens[scheme];
  const tint = scheme === 'dark' ? 0.2 : 0.1;

  return {
    surface: surface.canvas,
    card: surface.card,
    border: border.default,
    borderStrong: border.accented,
    /** Outline of a text field (3:1) */
    borderControl: border.control,
    textPrimary: text.highlighted,
    textBody: text.default,
    textMuted: text.muted,
    tintError: mix(data.red, surface.card, tint),
    tintSuccess: mix(data.green, surface.card, tint),

    /** Marks and tints: dots, underlines, selected outlines. As text use `brandOnSurface`. */
    brand: status.primary,
    /** Fill of a button or a selected control, always under `onBrand` text. */
    brandAction: tokens.green['700'],
    onBrand: '#ffffff',
    /** Only for "Watts" in the `Wordmark`. */
    logoGreen: scheme === 'dark' ? tokens.logo : '#00743e',

    /** Fills: dots, bars, areas and tints. Not for text or icons, see below. */
    recovery: data.blue,
    modify: data.amber,
    danger: data.red,
    success: data.green,
    hydration: data.cyan,
    macroCalories: data.orange,
    macroCarbs: data.amber,
    macroProtein: data.blue,
    macroFat: data.purple,

    /** Text, icons and spinners on the page or a card, 4.5:1 or more (brandContrast.test.ts). */
    brandOnSurface: status.primary,
    modifyOnSurface: status.warning,
    recoveryOnSurface: status.info,
    hydrationOnSurface: sportGlyph.outdoor,
    dangerOnSurface: status.error,
    successOnSurface: status.success,
    macroCaloriesOnSurface: sportGlyph.run,
    macroCarbsOnSurface: status.warning,
    macroProteinOnSurface: status.info,
    macroFatOnSurface: sportGlyph.strength,

    /** The first series of a chart */
    chartGreen: data.green,
    /** A thin line in amber: the fill is too pale for one on a white card. */
    lineAmber: line.amber,
    /** One hue per wellness metric, so stacked graphs scan apart (CW-301) */
    wellnessSleep: data.purple,
    wellnessHrv: data.blue,
    wellnessRestingHr: data.pink,
    wellnessRecovery: data.green,
    /** Z1 to Z7; prefer `zoneColor()` */
    zones: tokens.zones.map((name) => data[name as keyof typeof data]),
    /** Structure-profile blocks with unknown intensity */
    zoneNeutral: data.gray,
    /** Season blocks on the Plan tab; prefer `blockTypeColor()` */
    planBlocks: {
      PREP: data.gray,
      BASE: data.blue,
      BUILD: data.amber,
      PEAK: data.red,
      RACE: data.purple,
      TRANSITION: data.green,
    },
    /** Tiles of `SportIcon`, always under a white figure (3:1). */
    sports: tokens.sport,
  };
}

export type ThemeColors = ReturnType<typeof palette>;

export const Themes: Record<Scheme, ThemeColors> = {
  dark: palette('dark'),
  light: palette('light'),
};

/** Colours a chart series can have. The chart looks the value up in the current theme. */
export type SeriesColor = 'chartGreen' | 'lineAmber' | 'recovery' | 'textMuted';

/** The palette for call sites outside React (widget sync and the like). */
export function themeColors(scheme: string | null | undefined): ThemeColors {
  return scheme === 'light' ? Themes.light : Themes.dark;
}

export const ZONE_COUNT = tokens.zones.length;

/** 0-based zone index; clamps to the last ramp entry for overflow zones. */
export function zoneColor(theme: ThemeColors, index: number | null | undefined): string {
  if (index == null) return theme.zoneNeutral;
  const at = Number.isFinite(index) ? Math.min(Math.max(index, 0), theme.zones.length - 1) : 0;
  return theme.zones[at] ?? theme.zoneNeutral;
}

/** Plan block / phase type to its colour. */
export function blockTypeColor(theme: ThemeColors, type: string | null | undefined): string {
  const key = (type ?? '').trim().toUpperCase() as keyof ThemeColors['planBlocks'];
  return theme.planBlocks[key] ?? theme.chartGreen;
}
