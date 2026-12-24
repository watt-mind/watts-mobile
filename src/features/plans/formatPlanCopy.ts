import { dateLocale, t, tTerm, tc } from '@/src/i18n';

function titleCaseWords(value: string): string {
  return value
    .replace(/_/g, ' ')
    .toLowerCase()
    .replace(/\b\w/g, (c) => c.toUpperCase());
}

/** Human labels for plan strategy enums from coach-wattz. */
export function humanizePlanStrategy(strategy: string | null | undefined): string | null {
  if (!strategy) return null;
  const key = strategy.trim().toUpperCase();
  const map: Record<string, string> = {
    LINEAR: t('Linear'),
    UNDULATING: t('Undulating'),
    BLOCK: t('Block'),
    POLARIZED: t('Polarized'),
    REVERSE: t('Reverse'),
    MAINTENANCE: t('Maintenance'),
  };
  return map[key] ?? tTerm(titleCaseWords(strategy.trim()));
}

/** Training block type enums → athlete-facing label. */
export function humanizeBlockType(type: string | null | undefined): string | null {
  if (!type) return null;
  const key = type.trim().toUpperCase();
  const map: Record<string, string> = {
    BASE: t('Base'),
    BUILD: t('Build'),
    PEAK: t('Peak'),
    RACE: t('Race'),
    TRANSITION: t('Transition'),
  };
  return map[key] ?? tTerm(titleCaseWords(type.trim()));
}

/** Nutrition meal status enums. */
export function humanizeMealStatus(status: string | null | undefined): string | null {
  if (!status) return null;
  const key = status.trim().toUpperCase();
  const map: Record<string, string> = {
    PLANNED: t('Planned'),
    DONE: tc('status', 'Done'),
    COMPLETED: tc('status', 'Done'),
    SKIPPED: t('Skipped'),
    LOCKED: t('Locked'),
  };
  return map[key] ?? tTerm(titleCaseWords(status.trim()));
}

/** Fueling window type → short label. */
export function humanizeWindowType(windowType: string | null | undefined): string | null {
  if (!windowType) return null;
  return tTerm(titleCaseWords(windowType.trim()));
}

/** Volume target minutes → compact "7h" / "45m". */
export function formatVolumeHours(minutes: number | null | undefined): string | null {
  if (minutes == null || !Number.isFinite(minutes) || minutes <= 0) return null;
  if (minutes < 60) return t('{minutes}m', { minutes: Math.round(minutes) });
  const hours = minutes / 60;
  const rounded = Math.round(hours * 10) / 10;
  return t('{hours}h', { hours: rounded });
}

/** Block type accent — delegates to theme `blockTypeColor`. */
export { blockTypeColor as blockTypeAccent } from '@/src/theme/colors';

/** First token of a block name for dense timeline labels. */
export function shortBlockLabel(name: string): string {
  const trimmed = name.trim();
  if (!trimmed) return t('Phase');
  return trimmed.split(/\s+/)[0] ?? trimmed;
}

/** Disambiguate colliding short labels (e.g. two “Base” → “Base 1”, “Base 2”). */
export function timelineBlockLabels(blocks: { id: string; name: string }[]): Map<string, string> {
  const shorts = blocks.map((b) => ({ id: b.id, short: shortBlockLabel(b.name) }));
  const counts = new Map<string, number>();
  for (const row of shorts) {
    counts.set(row.short, (counts.get(row.short) ?? 0) + 1);
  }
  const seen = new Map<string, number>();
  const labels = new Map<string, string>();
  for (const row of shorts) {
    const total = counts.get(row.short) ?? 1;
    if (total <= 1) {
      labels.set(row.id, row.short);
      continue;
    }
    const n = (seen.get(row.short) ?? 0) + 1;
    seen.set(row.short, n);
    labels.set(row.id, `${row.short} ${n}`);
  }
  return labels;
}

/** "Jul 22–28" or "Jul 28 – Aug 3" from YYYY-MM-DD keys. */
export function formatWeekRangeLabel(
  startKey: string | null | undefined,
  endKey: string | null | undefined,
): string | null {
  if (!startKey) return null;
  const start = parseLocal(startKey);
  const end = parseLocal(endKey ?? startKey);
  if (!start || !end) return null;
  const startMonth = start.toLocaleDateString(dateLocale(), { month: 'short' });
  const endMonth = end.toLocaleDateString(dateLocale(), { month: 'short' });
  const startDay = start.getDate();
  const endDay = end.getDate();
  if (startMonth === endMonth) {
    return t('{month} {startDay}–{endDay}', { month: startMonth, startDay, endDay });
  }
  return t('{startMonth} {startDay} – {endMonth} {endDay}', {
    startMonth,
    startDay,
    endMonth,
    endDay,
  });
}

/** Short chip label: "Wed 23". */
export function formatDayChipLabel(dateKey: string): string {
  const d = parseLocal(dateKey);
  if (!d) return dateKey;
  return d.toLocaleDateString(dateLocale(), { weekday: 'short', day: 'numeric' });
}

/** Next N local calendar days as YYYY-MM-DD, starting today. */
export function upcomingLocalDateKeys(count: number, from: Date = new Date()): string[] {
  const keys: string[] = [];
  for (let i = 0; i < count; i++) {
    const d = new Date(from.getFullYear(), from.getMonth(), from.getDate() + i);
    keys.push(localYmd(d));
  }
  return keys;
}

function parseLocal(ymd: string): Date | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(ymd.trim());
  if (!m) return null;
  const d = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  return Number.isNaN(d.getTime()) ? null : d;
}

function localYmd(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}
