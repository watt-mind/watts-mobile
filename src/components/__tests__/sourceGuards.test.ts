import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, sep } from 'node:path';

import { Platform } from 'react-native';
import { describe, expect, it } from 'vitest';

import { PAGE_SHEET_EDGES } from '@/src/lib/pageSheetEdges';

/** Source scans for mistakes that no other test can see; same approach as `spinnerUsage`. */
function sourceFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((entry) => {
    const full = join(dir, entry);
    if (entry === '__tests__') return [];
    if (statSync(full).isDirectory()) return sourceFiles(full);
    return /\.tsx?$/.test(entry) ? [full] : [];
  });
}

function withoutComments(source: string): string {
  return source.replace(/\/\*[\s\S]*?\*\/|\/\/.*$/gm, '');
}

const files = ['app', 'src'].flatMap(sourceFiles).map((file) => ({
  name: file.split(sep).join('/'),
  source: readFileSync(file, 'utf8'),
}));

/**
 * `Number('27,5')` is NaN, and a decimal pad types a comma in many languages. Typed text goes
 * through `parseDecimal`. Matches a bare variable in a component, where form state lives, and
 * a field of a form object anywhere.
 */
function rawNumberCalls(name: string, source: string): string[] {
  const code = withoutComments(source);
  const formField = /\bNumber\(\s*(?:form|values|draft|input|state)\.\w+\s*\)/g;
  const bareVariable = /\bNumber\(\s*[a-zA-Z_]\w*\s*\)/g;
  return [
    ...(code.match(formField) ?? []),
    ...(name.endsWith('.tsx') ? (code.match(bareVariable) ?? []) : []),
  ];
}

const NUMBER_ALLOWLIST = new Map([
  ['src/components/ScoreChip.tsx', 'Reads a score from the server, not typed text.'],
]);

describe('typed numbers', () => {
  it('are read with parseDecimal', () => {
    const offenders = files
      .filter(({ name, source }) => rawNumberCalls(name, source).length > 0)
      .map(({ name }) => name);
    expect(files.length).toBeGreaterThan(100);
    expect(offenders).toEqual([...NUMBER_ALLOWLIST.keys()]);
  });

  it('are recognised by the scan', () => {
    expect(rawNumberCalls('a.tsx', 'const n = Number(weeks) || 1;')).toHaveLength(1);
    expect(rawNumberCalls('a.ts', 'protein: Number(form.protein)')).toHaveLength(1);
    expect(rawNumberCalls('a.ts', 'Number(raw.distance)')).toHaveLength(0);
  });
});

/** The package part of a module name: `@scope/name/sub` is installed as `@scope/name`. */
function packageOf(specifier: string): string {
  return specifier
    .split('/')
    .slice(0, specifier.startsWith('@') ? 2 : 1)
    .join('/');
}

describe('modules loaded with require()', () => {
  it('are all installed, because their catch hides a missing one at runtime', () => {
    const { dependencies } = JSON.parse(readFileSync('package.json', 'utf8')) as {
      dependencies: Record<string, string>;
    };
    const required = files
      .flatMap(({ source }) => [
        ...withoutComments(source).matchAll(/\brequire\(\s*'([^'./][^']*)'\s*\)/g),
      ])
      .map(([, specifier = '']) => specifier)
      .filter((specifier) => !specifier.startsWith('@/'))
      .map(packageOf);
    expect(required).toContain('expo-camera');
    expect([...new Set(required)].filter((name) => !(name in dependencies))).toEqual([]);
  });
});

describe('sheets with presentationStyle="pageSheet"', () => {
  it('leave the top safe area to iOS', () => {
    const sheets = files.filter(({ source }) =>
      withoutComments(source).includes('presentationStyle="pageSheet"'),
    );
    expect(sheets.length).toBeGreaterThan(5);
    expect(
      sheets
        .filter(({ source }) => !source.includes('edges={PAGE_SHEET_EDGES}'))
        .map(({ name }) => name),
    ).toEqual([]);
    expect(PAGE_SHEET_EDGES).toEqual(
      Platform.OS === 'ios' ? ['bottom', 'left', 'right'] : ['top', 'bottom', 'left', 'right'],
    );
  });
});

describe('left and right safe area (iPhone Duo)', () => {
  it('is applied by every stack that shows screens of its own', () => {
    const stacks = files.filter(
      ({ name, source }) => name.endsWith('_layout.tsx') && /<Stack\s/.test(source),
    );
    expect(stacks.length).toBeGreaterThan(5);
    expect(
      stacks.filter(({ source }) => !source.includes('screenLayout=')).map(({ name }) => name),
      // The root stack holds only other stacks. The sign-in screens apply every edge themselves.
    ).toEqual(['app/(auth)/_layout.tsx', 'app/_layout.tsx']);
  });

  it('is applied by every bottom sheet in a transparent Modal', () => {
    const sheets = files.filter(({ source }) => /<Modal\b[^;]*?\btransparent\b/.test(source));
    expect(sheets.length).toBeGreaterThan(5);
    expect(
      sheets.filter(({ source }) => !source.includes('<SheetBody')).map(({ name }) => name),
      // Android only: iOS shows its own action sheet.
    ).toEqual(['src/components/ActionSheet.tsx']);
  });
});

describe('content width (unfolded iPhone Duo)', () => {
  it('is limited in every screen that scrolls', () => {
    const screens = files.filter(
      ({ name, source }) =>
        name.startsWith('app/') && /<(ScrollView|FlatList|SectionList)\s/.test(source),
    );
    expect(screens.length).toBeGreaterThan(30);
    expect(
      screens.filter(({ source }) => !source.includes('content-column')).map(({ name }) => name),
    ).toEqual([]);
  });

  it('is limited in every page sheet that scrolls', () => {
    const sheets = files.filter(
      ({ source }) =>
        source.includes('presentationStyle="pageSheet"') && /<(ScrollView|FlatList)\s/.test(source),
    );
    expect(sheets.length).toBeGreaterThan(5);
    expect(
      sheets.filter(({ source }) => !source.includes('content-column')).map(({ name }) => name),
    ).toEqual([]);
  });
});
