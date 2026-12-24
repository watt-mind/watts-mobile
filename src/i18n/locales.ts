/** The languages of the web app (`shared/ui-locale.ts` in coach). Add a language in both. */
export const APP_LOCALES = ['en', 'de', 'es', 'fr', 'hu', 'it', 'ja', 'nl', 'ru', 'zh'] as const;

export type AppLocale = (typeof APP_LOCALES)[number];

/** Each language in its own words, so that people find theirs in any language. */
export const LOCALE_NAMES: Record<AppLocale, string> = {
  en: 'English',
  de: 'Deutsch',
  es: 'Español',
  fr: 'Français',
  hu: 'Magyar',
  it: 'Italiano',
  ja: '日本語',
  nl: 'Nederlands',
  ru: 'Русский',
  zh: '中文',
};

export function normalizeLocale(value: string | null | undefined): AppLocale | null {
  const primary = value?.trim().toLowerCase().split(/[-_]/)[0];
  return APP_LOCALES.find((locale) => locale === primary) ?? null;
}

export type PluralForms = { one?: string; few?: string; many?: string; other: string };

/** Hermes has no `Intl.PluralRules`. These are the CLDR rules for whole numbers. */
export function pluralForm(locale: AppLocale, count: number): keyof PluralForms {
  const n = Math.abs(count);
  switch (locale) {
    case 'ja':
    case 'zh':
      return 'other';
    case 'fr':
      return n < 2 ? 'one' : 'other';
    case 'ru': {
      if (!Number.isInteger(n)) return 'other';
      const tens = n % 100;
      const units = n % 10;
      if (units === 1 && tens !== 11) return 'one';
      if (units >= 2 && units <= 4 && (tens < 12 || tens > 14)) return 'few';
      return 'many';
    }
    case 'en':
    case 'de':
    case 'es':
    case 'hu':
    case 'it':
    case 'nl':
      return n === 1 ? 'one' : 'other';
  }
}
