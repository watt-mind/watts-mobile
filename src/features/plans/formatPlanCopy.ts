import { parseDecimal } from '@/src/lib/parseDecimal';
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

const FOCUS_LABELS: Record<string, string> = {
  AEROBIC_ENDURANCE: t('Aerobic endurance'),
  TEMPO: t('Tempo'),
  SWEET_SPOT: t('Sweet spot'),
  THRESHOLD: t('Threshold'),
  VO2_MAX: t('VO2 max'),
  ANAEROBIC_CAPACITY: t('Anaerobic capacity'),
  NEUROMUSCULAR: t('Neuromuscular power'),
  MUSCULAR_ENDURANCE: t('Muscular endurance'),
  SPRINT: t('Sprints'),
  TECHNIQUE: t('Technique & skills'),
  RACE_SPECIFIC: t('Race specific'),
  TAPER: t('Taper'),
  RECOVERY: t('Recovery'),
  MIXED: t('Mixed intensity'),
};

/** Training focus of a block or week: one of the server's keys, or a text as the athlete wrote it. */
export function humanizeFocus(focus: string | null | undefined): string | null {
  const text = focus?.trim();
  if (!text) return null;
  return FOCUS_LABELS[text] ?? tTerm(/^[A-Z0-9_]+$/.test(text) ? titleCaseWords(text) : text);
}

/** The focus of a block that the athlete adds, as the server plans that phase. */
export function defaultFocusOf(blockType: string): string {
  const focuses: Record<string, string> = {
    BASE: 'SWEET_SPOT',
    BUILD: 'THRESHOLD',
    TRANSITION: 'RECOVERY',
  };
  return focuses[blockType] ?? 'RACE_SPECIFIC';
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

/** Width that a phase of the season bar needs for its label at normal text size, padding included. */
export function phaseMinWidth(label: string): number {
  const text = [...label].reduce((sum, char) => sum + (char > '\u2e7f' ? 12.5 : 7.2), 0);
  return Math.max(48, Math.ceil(text) + 18);
}

/** The length of a block that the server accepts. */
export const BLOCK_WEEKS = { min: 1, max: 12 };

/** The typed length of a block, or null when it is not a whole number in range. */
export function parseBlockWeeks(text: string): number | null {
  const weeks = parseDecimal(text);
  if (weeks == null || !Number.isInteger(weeks)) return null;
  return weeks >= BLOCK_WEEKS.min && weeks <= BLOCK_WEEKS.max ? weeks : null;
}

/** Width of a phase of the season bar that shows only its weeks, at normal text size. */
export const PHASE_COMPACT_WIDTH = 26;

/**
 * How the season bar fits: with a name in every phase, or with all phases in view and names where
 * there is room, or wider than the screen.
 */
export function seasonBarLayout(
  labelWidths: number[],
  barWidth: number,
  fontScale: number,
): 'names' | 'compact' | 'scroll' {
  if (labelWidths.reduce((sum, width) => sum + width, 0) <= barWidth) return 'names';
  return labelWidths.length * PHASE_COMPACT_WIDTH * fontScale <= barWidth ? 'compact' : 'scroll';
}

/** The block at `percent` of the season, and how much of that block lies before it. */
export function positionInBlocks(
  blocks: { durationWeeks: number }[],
  percent: number,
): { index: number; fraction: number } | null {
  const weeks = blocks.map((block) => Math.max(1, block.durationWeeks));
  let left = (percent / 100) * weeks.reduce((sum, count) => sum + count, 0);
  for (const [index, count] of weeks.entries()) {
    if (left <= count) return { index, fraction: left / count };
    left -= count;
  }
  return null;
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

/** "Sat, Dec 26, 2026", for a day that can be months away. */
export function formatFullDayLabel(dateKey: string): string {
  const d = parseLocal(dateKey);
  if (!d) return dateKey;
  return d.toLocaleDateString(dateLocale(), {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  });
}

/** "Dec 26, 2026 – Feb 5, 2027". */
export function formatSeasonRangeLabel(startKey: string, endKey: string): string {
  return [startKey, endKey]
    .map(
      (key) =>
        parseLocal(key)?.toLocaleDateString(dateLocale(), {
          month: 'short',
          day: 'numeric',
          year: 'numeric',
        }) ?? key,
    )
    .join(' – ');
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
