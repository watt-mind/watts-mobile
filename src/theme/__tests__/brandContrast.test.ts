import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';

import { describe, expect, it } from 'vitest';

import { Themes } from '../colors';

/**
 * WCAG 2.1 relative luminance / contrast ratio.
 * https://www.w3.org/TR/WCAG21/#dfn-relative-luminance
 */
function channel(value: number): number {
  const c = value / 255;
  return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
}

function luminance(hex: string): number {
  const h = hex.replace('#', '');
  const [r, g, b] = [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16));
  return 0.2126 * channel(r!) + 0.7152 * channel(g!) + 0.0722 * channel(b!);
}

export function contrastRatio(a: string, b: string): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi! + 0.05) / (lo! + 0.05);
}

/** `top` painted over `base` at the given opacity. */
function mix(top: string, base: string, opacity: number): string {
  const part = (hex: string, i: number) => parseInt(hex.slice(1 + i * 2, 3 + i * 2), 16);
  return (
    '#' +
    [0, 1, 2]
      .map((i) => Math.round(part(top, i) * opacity + part(base, i) * (1 - opacity)))
      .map((v) => v.toString(16).padStart(2, '0'))
      .join('')
  );
}

const AA_NORMAL = 4.5;
const AA_LARGE = 3;

describe('contrastRatio', () => {
  it('matches known WCAG reference pairs', () => {
    expect(contrastRatio('#000000', '#ffffff')).toBeCloseTo(21, 5);
    expect(contrastRatio('#ffffff', '#ffffff')).toBeCloseTo(1, 5);
  });
});

/** Every accent exposed as a per-theme foreground token. */
const FOREGROUND_TOKENS = [
  'brandOnSurface',
  'modifyOnSurface',
  'recoveryOnSurface',
  'hydrationOnSurface',
  'dangerOnSurface',
  'successOnSurface',
  'macroCaloriesOnSurface',
  'macroCarbsOnSurface',
  'macroProteinOnSurface',
  'macroFatOnSurface',
] as const;

describe('every accent foreground', () => {
  it.each(FOREGROUND_TOKENS)('%s clears AA for normal text on both themes', (token) => {
    for (const theme of [Themes.light, Themes.dark]) {
      expect(contrastRatio(theme[token], theme.surface)).toBeGreaterThanOrEqual(AA_NORMAL);
      expect(contrastRatio(theme[token], theme.card)).toBeGreaterThanOrEqual(AA_NORMAL);
    }
  });

  it('keeps error and success text readable on their tinted cards', () => {
    for (const theme of [Themes.light, Themes.dark]) {
      expect(contrastRatio(theme.dangerOnSurface, theme.tintError)).toBeGreaterThanOrEqual(
        AA_NORMAL,
      );
      expect(contrastRatio(theme.successOnSurface, theme.tintSuccess)).toBeGreaterThanOrEqual(
        AA_NORMAL,
      );
    }
  });

  it('keeps accent text readable on a chip tinted with the accent itself', () => {
    // `bg-brand/10` and the like: the tint sits on a card and moves its color toward the text.
    for (const theme of [Themes.light, Themes.dark]) {
      expect(
        contrastRatio(theme.brandOnSurface, mix(theme.brand, theme.card, 0.1)),
      ).toBeGreaterThanOrEqual(AA_NORMAL);
      expect(
        contrastRatio(theme.modifyOnSurface, mix(theme.modify, theme.card, 0.1)),
      ).toBeGreaterThanOrEqual(AA_NORMAL);
      expect(
        contrastRatio(theme.recoveryOnSurface, mix(theme.recovery, theme.card, 0.1)),
      ).toBeGreaterThanOrEqual(AA_NORMAL);
    }
  });
});

describe('text and icons on a filled color', () => {
  const { brandAction, onBrand, danger, sports } = Themes.light;

  it('keeps button labels readable, and the fill the same in both themes', () => {
    expect(contrastRatio(onBrand, brandAction)).toBeGreaterThanOrEqual(AA_NORMAL);
    expect(Themes.dark.brandAction).toBe(brandAction);
    expect(Themes.dark.onBrand).toBe(onBrand);
  });

  it('keeps the icon on the recording button visible', () => {
    expect(contrastRatio(onBrand, danger)).toBeGreaterThanOrEqual(AA_LARGE);
  });

  it.each(Object.entries(sports))('keeps the figure on the %s tile visible', (_tone, color) => {
    expect(contrastRatio(onBrand, color)).toBeGreaterThanOrEqual(AA_LARGE);
  });
});

/**
 * CW-348: components were tinting glyphs with raw accent hex instead of the
 * foreground tokens, so light mode shipped 1.74:1–3.79:1 text. Each row pins
 * the literal that shipped to the token that replaced it, so a revert has to
 * fail here as well as in `scripts/check-theme-tokens.mjs`.
 */
const RAW_ACCENT_SUBSTITUTIONS = [
  { raw: '#22c55e', token: 'successOnSurface', site: 'FirstRunActivationCompanion bolt' },
  { raw: '#ef4444', token: 'dangerOnSurface', site: 'FirstRunActivationCompanion heart' },
  { raw: '#3b82f6', token: 'macroProteinOnSurface', site: 'FirstRunActivationCompanion run' },
  { raw: '#a855f7', token: 'macroFatOnSurface', site: 'FirstRunActivationCompanion chat' },
  { raw: '#34d399', token: 'successOnSurface', site: 'CoachChat nutrition glyph' },
  { raw: '#fb7185', token: 'dangerOnSurface', site: 'CoachChat wellness glyph' },
  { raw: '#a5b4fc', token: 'macroFatOnSurface', site: 'CoachChat planning glyph' },
  { raw: '#38bdf8', token: 'recoveryOnSurface', site: 'CoachChat workouts glyph' },
  { raw: '#f87171', token: 'dangerOnSurface', site: 'CoachChat / recovery-event error' },
  { raw: '#00DC82', token: 'brandOnSurface', site: 'CoachChat dictation spinner' },
] as const;

describe('raw accents replaced by foreground tokens (CW-348)', () => {
  it.each(RAW_ACCENT_SUBSTITUTIONS)(
    '$site: $raw failed light mode, $token clears AA',
    ({ raw, token }) => {
      expect(contrastRatio(raw, Themes.light.surface)).toBeLessThan(AA_NORMAL);
      expect(contrastRatio(Themes.light[token], Themes.light.surface)).toBeGreaterThanOrEqual(
        AA_NORMAL,
      );
      expect(contrastRatio(Themes.dark[token], Themes.dark.surface)).toBeGreaterThanOrEqual(
        AA_NORMAL,
      );
    },
  );

  it('keeps muted text readable on the page and on cards', () => {
    for (const theme of [Themes.light, Themes.dark]) {
      expect(contrastRatio(theme.textMuted, theme.surface)).toBeGreaterThanOrEqual(AA_NORMAL);
      expect(contrastRatio(theme.textMuted, theme.card)).toBeGreaterThanOrEqual(AA_NORMAL);
    }
  });
});

describe('the guardrail script covers what these tokens protect', () => {
  const script = readFileSync('scripts/check-theme-tokens.mjs', 'utf8');

  it('matches any hex literal, not an enumerated handful', () => {
    // Read the script's own regex back rather than restating it here, so the
    // two cannot drift apart.
    const hexRule = /const hexPattern =\s*\/(.+)\/[a-z]*;/.exec(script);
    expect(hexRule, 'hexPattern not found in check-theme-tokens.mjs').not.toBeNull();
    const pattern = new RegExp(hexRule![1]!);

    for (const { raw } of RAW_ACCENT_SUBSTITUTIONS) {
      expect(pattern.test(`color: '${raw}'`), raw).toBe(true);
    }
    for (const shorthand of ['#fff', '#0af', '#00DC8280']) {
      expect(pattern.test(`color: '${shorthand}'`), shorthand).toBe(true);
    }
    // Not a colour — an id-like token must not trip the rule.
    expect(pattern.test('#0123456789abcdef')).toBe(false);
  });

  it('keeps every allowlisted exception documented with a reason', () => {
    const allowlist = script.split('const allowlist')[1]?.split('const violations')[0] ?? '';
    for (const file of [
      'app/+html.tsx',
      'app/(app)/invite.tsx',
      'src/features/nutrition/BarcodeScannerModal.tsx',
    ]) {
      expect(allowlist).toContain(file);
    }
    // One `reason:` per allowlisted file — no silent entries.
    expect(allowlist.match(/reason:/g)?.length).toBe(3);
    expect(allowlist.match(/literals:/g)?.length).toBe(3);
  });
});

describe('token sources agree', () => {
  const css = readFileSync('global.css', 'utf8');

  /** `macroCarbsOnSurface` → `macro-carbs-on-surface` */
  const kebab = (token: string) => token.replace(/([a-z])([A-Z])/g, '$1-$2').toLowerCase();

  const NEUTRALS = [
    'surface',
    'card',
    'border',
    'borderStrong',
    'textPrimary',
    'textBody',
    'textMuted',
    'tintError',
    'tintSuccess',
  ] as const;

  /** `--color-<name>: R G B;` → `#rrggbb`, within one theme block. */
  function cssVar(block: string, token: string): string {
    const scope = css.split(block)[1] ?? '';
    const m = new RegExp(`--color-${kebab(token)}:\\s*(\\d+)\\s+(\\d+)\\s+(\\d+)`).exec(scope);
    if (!m) throw new Error(`no --color-${kebab(token)} after "${block}"`);
    return '#' + [m[1], m[2], m[3]].map((v) => Number(v).toString(16).padStart(2, '0')).join('');
  }

  it.each([...NEUTRALS, ...FOREGROUND_TOKENS])('keeps global.css in sync for %s', (token) => {
    expect(cssVar(':root {', token)).toBe(Themes.light[token]);
    expect(cssVar('prefers-color-scheme: dark', token)).toBe(Themes.dark[token]);
  });

  it('points every tailwind text accent at its variable, not a literal', () => {
    const textColor = readFileSync('tailwind.config.js', 'utf8').split('textColor:')[1] ?? '';
    for (const token of FOREGROUND_TOKENS) {
      expect(textColor).toContain(`var(--color-${kebab(token)})`);
    }
  });

  it('gives tailwind fills the same values as the TS map', () => {
    const { theme } = createRequire(import.meta.url)('../../../tailwind.config.js') as {
      theme: { extend: { colors: Record<string, string & Record<string, string>> } };
    };
    const { colors } = theme.extend;
    const t = Themes.light;
    expect(colors.brand!.action).toBe(t.brandAction);
    expect(colors['on-brand']).toBe(t.onBrand);
    for (const name of ['recovery', 'modify', 'danger', 'success', 'hydration'] as const) {
      expect(colors[name], name).toBe(t[name]);
    }
    expect(colors.macro).toEqual({
      calories: t.macroCalories,
      carbs: t.macroCarbs,
      protein: t.macroProtein,
      fat: t.macroFat,
    });
    expect(Object.values(colors.zone!)).toEqual([...t.zones, t.zoneNeutral]);
  });
});
