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

/** Project the athlete's clock onto UTC fields so that phone offsets never enter the math. */
export function wallClock(date: Date, timeZone?: string | null): Date {
  if (timeZone) {
    try {
      const parts = new Intl.DateTimeFormat('en-US', {
        timeZone,
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
        hour: '2-digit',
        minute: '2-digit',
        hourCycle: 'h23',
      }).formatToParts(date);
      const value = (type: string) => Number(parts.find((p) => p.type === type)?.value);
      return new Date(
        Date.UTC(value('year'), value('month') - 1, value('day'), value('hour'), value('minute')),
      );
    } catch {
      // Unknown profile zones fall back to the phone, as for display.
    }
  }
  return new Date(
    Date.UTC(
      date.getFullYear(),
      date.getMonth(),
      date.getDate(),
      date.getHours(),
      date.getMinutes(),
    ),
  );
}

export function timeOnDay(
  day: string,
  timeZone: string | null | undefined,
  time: Date | number,
  minutes = 0,
): Date {
  const clock = time instanceof Date ? wallClock(time, timeZone) : null;
  const target = new Date(day + 'T00:00:00Z');
  target.setUTCHours(clock?.getUTCHours() ?? Number(time), clock?.getUTCMinutes() ?? minutes);
  if (!Number.isFinite(target.getTime())) return target;
  // Recheck the offset at the intended hour in case a DST transition intervened.
  let instant = target;
  for (let i = 0; i < 3; i++) {
    const delta = target.getTime() - wallClock(instant, timeZone).getTime();
    if (!delta) break;
    instant = new Date(instant.getTime() + delta);
  }
  // In autumn an hour comes twice. The later one can still be in the future.
  const earlier = new Date(instant.getTime() - 60 * 60 * 1000);
  return wallClock(earlier, timeZone).getTime() === target.getTime() ? earlier : instant;
}
