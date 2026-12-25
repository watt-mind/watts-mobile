import { localDateKey, shiftYmd } from '@/src/lib/date';

/**
 * Window for the wellness trend baseline: the 7 days before the latest wellness day (CW-492).
 *
 * Wellness days are stored at midnight UTC, so the range is cut at UTC midnights of the
 * calendar days. Local boundaries lose or add a day at the edges.
 */
export function wellnessTrendWindow(latestDateKey: string): {
  latestDateKey: string;
  startDateStr: string;
  endDateStr: string;
} {
  return {
    latestDateKey,
    startDateStr: `${shiftYmd(latestDateKey, -7)}T00:00:00.000Z`,
    endDateStr: `${latestDateKey}T23:59:59.999Z`,
  };
}

/**
 * `fetchWellnessTrend` returns unvalidated JSON: `date` is a `YYYY-MM-DD`
 * day marker today, but a full timestamp would otherwise never match the day
 * key and would leave the latest day inside its own baseline forever.
 */
function wellnessRowDateKey(value: unknown): string {
  if (typeof value === 'string') return value.slice(0, 10);
  if (value instanceof Date) return localDateKey(value) ?? '';
  return '';
}

/** Trend rows excluding the latest day, i.e. the prior-day baseline. */
export function priorWellnessHistory<T extends { date?: unknown }>(
  rows: readonly T[],
  latestDateKey: string,
): T[] {
  return rows.filter((row) => wellnessRowDateKey(row?.date) !== latestDateKey);
}
