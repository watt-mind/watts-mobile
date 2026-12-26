/**
 * Texts of the app in the reader's language.
 *
 * The English text is the key: `t('Sign out')`. Translations are in `locales/<language>.json`,
 * and a text without one shows in English. `__tests__/catalog.test.ts` fails when a text in the
 * code has no translation, so add it in every language together. See docs/localization.md.
 *
 * The language is fixed while the app runs, so `t()` also works in constants outside
 * components. A change of language restarts the JavaScript (`changeLanguagePreference`).
 */
import { deviceLanguageTag, readLanguagePreference } from '@/src/i18n/device';
import { normalizeLocale, pluralForm, type AppLocale, type PluralForms } from './locales';

export type MessageParams = Record<string, string | number | null | undefined>;
type Catalog = Record<string, string | PluralForms>;

const LOADERS: Record<Exclude<AppLocale, 'en'>, () => Catalog> = {
  de: () => require('./locales/de.json') as Catalog,
  es: () => require('./locales/es.json') as Catalog,
  fr: () => require('./locales/fr.json') as Catalog,
  hu: () => require('./locales/hu.json') as Catalog,
  it: () => require('./locales/it.json') as Catalog,
  ja: () => require('./locales/ja.json') as Catalog,
  nl: () => require('./locales/nl.json') as Catalog,
  ru: () => require('./locales/ru.json') as Catalog,
  zh: () => require('./locales/zh.json') as Catalog,
};

const DECIMAL_COMMA: ReadonlySet<AppLocale> = new Set(['de', 'es', 'fr', 'hu', 'it', 'nl', 'ru']);

let locale: AppLocale = 'en';
let catalog: Catalog = {};
let formattingTag = 'en-US';

export function activateLocale(next: AppLocale, deviceTag = deviceLanguageTag()): void {
  locale = next;
  catalog = next === 'en' ? {} : LOADERS[next]();
  // The device's own tag keeps the region, such as day-first dates for en-GB.
  formattingTag = normalizeLocale(deviceTag) === next ? deviceTag : next === 'en' ? 'en-US' : next;
}

activateLocale(readLanguagePreference() ?? normalizeLocale(deviceLanguageTag()) ?? 'en');

export function currentLocale(): AppLocale {
  return locale;
}

/** For `Intl` and `toLocale…String`, so that dates match the language of the texts. */
export function dateLocale(): string {
  return formattingTag;
}

/** `7.5` as people write it in the current language. */
export function localizeDecimal(value: string | number): string {
  const text = String(value);
  return DECIMAL_COMMA.has(locale) && /^[-+−]?\d+\.\d+$/.test(text) ? text.replace('.', ',') : text;
}

/**
 * Only numbers get the decimal sign of the language. A text is shown as it is: it is a name, or
 * a number that is formatted already, where "10.000" is ten thousand.
 */
function paramText(value: string | number | null | undefined): string {
  return typeof value === 'number' ? localizeDecimal(value) : (value ?? '');
}

function fill(message: string, params?: MessageParams): string {
  if (!params) return message;
  return message.replace(/\{(\w+)\}/g, (placeholder, name: string) =>
    name in params ? paramText(params[name]) : placeholder,
  );
}

/** `message` must be a literal, so that the catalog test finds it. */
export function t(message: string, params?: MessageParams): string {
  const translated = catalog[message];
  return fill(typeof translated === 'string' ? translated : message, params);
}

/** Same as `t`, for an English text that needs different translations: `tc('verb', 'Log')`. */
export function tc(context: string, message: string, params?: MessageParams): string {
  const translated = catalog[`${message}##${context}`];
  return fill(typeof translated === 'string' ? translated : message, params);
}

/** `tn(3, '{count} week', '{count} weeks')`. The plural is the key in the catalog. */
export function tn(count: number, one: string, other: string, params?: MessageParams): string {
  const forms = catalog[other];
  const form = pluralForm(locale, count);
  const message =
    typeof forms === 'object' ? (forms[form] ?? forms.other) : count === 1 ? one : other;
  return fill(message, { count, ...params });
}

/** For a word that comes from data. `knownTerms.ts` lists the ones with a translation. */
export function tTerm(term: string): string {
  const translated = catalog[term];
  return typeof translated === 'string' ? translated : term;
}
