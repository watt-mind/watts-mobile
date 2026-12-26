import { currentLocale } from '@/src/i18n';
import type { AppLocale } from '@/src/i18n/locales';

/** Here the family name comes first, so the first word alone would greet the family. */
const FAMILY_NAME_FIRST: ReadonlySet<AppLocale> = new Set(['hu', 'ja', 'zh']);

/** The name to greet with; null when we have nothing friendly. */
export function greetingName(
  name?: string | null,
  email?: string | null,
  locale: AppLocale = currentLocale(),
): string | null {
  const words = name?.trim().split(/\s+/).filter(Boolean) ?? [];
  if (words.length > 0) return FAMILY_NAME_FIRST.has(locale) ? words.join(' ') : words[0]!;
  return email?.split('@')[0]?.trim() || null;
}

/** What stands between the greeting and the name. */
export function greetingComma(locale: AppLocale = currentLocale()): string {
  if (locale === 'ja') return '、';
  return locale === 'zh' ? '，' : ', ';
}
