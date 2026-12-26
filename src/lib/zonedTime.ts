import { dateLocale } from '@/src/i18n';

/**
 * The time of day of an instant in `timeZone`, or in the phone's without one. Null when the
 * instant can't be read.
 */
export function formatTimeInZone(
  value: string | number | Date,
  timeZone?: string | null,
): string | null {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return null;
  const style = { hour: 'numeric', minute: '2-digit' } as const;
  try {
    return date.toLocaleTimeString(dateLocale(), { ...style, timeZone: timeZone || undefined });
  } catch {
    // A zone that this phone doesn't know.
    return date.toLocaleTimeString(dateLocale(), style);
  }
}
