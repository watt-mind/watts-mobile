import { readFileSync } from 'node:fs';

import { describe, expect, it } from 'vitest';

import { Themes, type ThemeColors } from '../colors';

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
      for (const base of [theme.card, theme.surface]) {
        expect(
          contrastRatio(theme.brandOnSurface, mix(theme.brand, base, 0.15)),
        ).toBeGreaterThanOrEqual(AA_NORMAL);
      }
      expect(
        contrastRatio(theme.modifyOnSurface, mix(theme.modify, theme.card, 0.1)),
      ).toBeGreaterThanOrEqual(AA_NORMAL);
      expect(
        contrastRatio(theme.recoveryOnSurface, mix(theme.recovery, theme.card, 0.1)),
      ).toBeGreaterThanOrEqual(AA_NORMAL);
    }
  });
});

describe('marks and outlines', () => {
  it.each(['light', 'dark'] as const)('stand out from the page and from cards, %s', (scheme) => {
    const theme = Themes[scheme];
    const { zones, card, surface } = theme;
    const amber = theme.modify;
    for (const mark of [...zones, theme.zoneNeutral, theme.hydration, theme.lineAmber]) {
      // Amber areas stay bright: at 3:1 on white the colour is brown. Lines use `lineAmber`.
      if (scheme === 'light' && mark === amber) continue;
      expect(contrastRatio(mark, card), mark).toBeGreaterThanOrEqual(AA_LARGE);
    }
    expect(contrastRatio(theme.borderControl, card)).toBeGreaterThanOrEqual(AA_LARGE);
    expect(contrastRatio(theme.borderControl, surface)).toBeGreaterThanOrEqual(AA_LARGE);
  });
});

describe('text and icons on a filled color', () => {
  it('keeps the number on a selected score readable, in any of its colours', () => {
    for (const theme of [Themes.light, Themes.dark]) {
      for (const token of FOREGROUND_TOKENS) {
        expect(contrastRatio(theme.card, theme[token]), token).toBeGreaterThanOrEqual(AA_NORMAL);
      }
    }
  });

  const { brandAction, onBrand, sports } = Themes.light;

  it('keeps button labels readable, and the fill the same in both themes', () => {
    expect(contrastRatio(onBrand, brandAction)).toBeGreaterThanOrEqual(AA_NORMAL);
    expect(Themes.dark.brandAction).toBe(brandAction);
    expect(Themes.dark.onBrand).toBe(onBrand);
  });

  it('keeps the icon on the recording button visible', () => {
    for (const theme of [Themes.light, Themes.dark]) {
      expect(contrastRatio(onBrand, theme.danger)).toBeGreaterThanOrEqual(AA_LARGE);
    }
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
  /** `macroCarbsOnSurface` → `macro-carbs-on-surface` */
  const kebab = (token: string) => token.replace(/([a-z])([A-Z])/g, '$1-$2').toLowerCase();
  /** Space-separated, so that Tailwind can add an opacity (`bg-card/80`). */
  const rgb = (hex: string) => [1, 3, 5].map((at) => parseInt(hex.slice(at, at + 2), 16)).join(' ');

  function variables(theme: ThemeColors, indent: string): string {
    const { zones, zoneNeutral, planBlocks: _blocks, sports: _sports, ...rest } = theme;
    const values = Object.entries(rest).map(([token, hex]) => [kebab(token), hex] as const);
    zones.forEach((hex, index) => values.push([`zone-${index + 1}`, hex]));
    values.push(['zone-neutral', zoneNeutral]);
    return values
      .map(([name, hex]) => `${indent}--color-${name}: ${rgb(hex)}; /* ${hex} */`)
      .join('\n');
  }

  it('global.css has the colours of colors.ts (write it with `pnpm colors`)', async () => {
    const generated = `
:root {
${variables(Themes.light, '  ')}
}

@media (prefers-color-scheme: dark) {
  :root {
${variables(Themes.dark, '    ')}
  }
}
`;
    const file = readFileSync('global.css', 'utf8');
    const marked = /(\/\* colors:start.*\*\/)[^]*(\/\* colors:end \*\/)/;
    expect(file).toMatch(marked);
    const css = file.replace(marked, (_, start, end) => `${start}${generated}${end}`);
    await expect(css).toMatchFileSnapshot('../../../global.css');
  });

  it('tailwind only names variables that global.css has', () => {
    const css = readFileSync('global.css', 'utf8');
    const tailwind = readFileSync('tailwind.config.js', 'utf8');
    const names = [...tailwind.matchAll(/var\((--color-[a-z0-9-]+)\)/g)].map((match) => match[1]);
    expect(names.length).toBeGreaterThan(30);
    for (const name of names) expect(css).toContain(`  ${name}: `);
    expect(tailwind).not.toMatch(/#[0-9a-f]{6}/i);
  });

  it('files that cannot import the theme repeat its colours', () => {
    const { light, dark } = Themes;
    const html = readFileSync('app/+html.tsx', 'utf8');
    const app = readFileSync('app.json', 'utf8');
    const widget = readFileSync('widgets/TodaySessionWidget.tsx', 'utf8');
    for (const file of [html, app]) {
      expect(file).toContain(light.surface);
      expect(file).toContain(dark.surface);
    }
    expect(app).toContain(`"color": "${light.brandAction}"`);
    for (const token of ['textMuted', 'textPrimary', 'brandOnSurface'] as const) {
      expect(widget).toContain(`dark ? '${dark[token]}' : '${light[token]}'`);
    }
  });
});
