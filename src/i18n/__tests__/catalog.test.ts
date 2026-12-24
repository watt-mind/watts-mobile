import { readFileSync } from 'node:fs';
import path from 'node:path';

import { describe, expect, it } from 'vitest';

import { APP_LOCALES, pluralForm, type PluralForms } from '@/src/i18n/locales';
import { collectCatalogKeys } from '@/src/test/i18nKeys';

const { keys, unreadable } = collectCatalogKeys();
const readJson = <T>(file: string): T =>
  JSON.parse(readFileSync(path.resolve(__dirname, '..', file), 'utf8')) as T;

/** `{name}` and `<tag>` parts, which a translation has to keep. */
const markers = (text: string) =>
  [...new Set(text.match(/\{\w+\}|<\/?\w+>/g) ?? [])].sort().join(' ');

describe('translations', () => {
  it('get their text as a literal, so that this test finds it', () => {
    expect(unreadable).toEqual([]);
  });

  it.each(APP_LOCALES.filter((locale) => locale !== 'en'))('are complete in %s', (locale) => {
    const catalog = readJson<Record<string, string | PluralForms>>(`locales/${locale}.json`);
    const needed = new Set([0, 1, 2, 5, 11, 21].map((count) => pluralForm(locale, count)));
    const problems: string[] = [];

    for (const [key, { text, plural, where }] of keys) {
      const translated = catalog[key];
      if (translated === undefined) {
        problems.push(`missing: ${JSON.stringify(key)} (${where})`);
      } else if (plural !== (typeof translated === 'object')) {
        problems.push(`${plural ? 'needs' : 'has unused'} plural forms: ${JSON.stringify(key)}`);
      } else {
        const forms = typeof translated === 'string' ? { other: translated } : translated;
        if (plural) {
          for (const form of new Set([...needed, 'other' as const])) {
            if (!forms[form]) problems.push(`missing "${form}": ${JSON.stringify(key)}`);
          }
        }
        for (const [form, value] of Object.entries(forms)) {
          // A form for exactly one may leave the number out, as in "tomorrow".
          const same = markers(value) === markers(text) || (plural && form === 'one' && !!value);
          if (!same || !value.trim()) problems.push(`different {…} or <…>: ${JSON.stringify(key)}`);
        }
      }
    }
    for (const key of Object.keys(catalog)) {
      if (!keys.has(key)) problems.push(`not used: ${JSON.stringify(key)}`);
    }
    expect(problems).toEqual([]);
  });

  it('cover the permission texts of iOS in every language', () => {
    const textNames = (locale: string) =>
      Object.keys(readJson<{ ios: Record<string, string> }>(`native/${locale}.json`).ios).sort();
    const expected = textNames('de');
    expect(expected.length).toBeGreaterThan(0);
    for (const locale of APP_LOCALES.filter((item) => item !== 'en')) {
      expect(textNames(locale)).toEqual(expected);
    }
  });
});
