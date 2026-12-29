import { buildComplianceIndex } from '@/src/features/activity/compliance';
import { isPlannedNote } from '@/src/features/activity/plannedNote';
import type { ActivityListItem, PlannedListItem } from '@/src/features/activity/types';
import { dateLocale, t } from '@/src/i18n';
import {
  instantDateKey,
  localDateFromYmd,
  localDateKey,
  weekRangeContaining,
} from '@/src/lib/date';

export type WeekDayBar = {
  /** Local YYYY-MM-DD */
  dateKey: string;
  /** Short weekday label (Mon, Tue, …) */
  weekday: string;
  /** 0–1 relative height for the tiny bar chart */
  height: number;
  /** True when any completed activity falls on this local day */
  hasDone: boolean;
  /** True when any planned session falls on this local day */
  hasPlanned: boolean;
};

export type WeekGlance = {
  doneDurationSec: number;
  doneTss: number;
  /** Load of the workouts that have only a TRIMP. It is no progress towards planned TSS. */
  doneTrimp: number;
  plannedTss: number;
  /** e.g. "4h 12m" */
  doneDurationLabel: string;
  summaryLine: string;
  days: WeekDayBar[];
};

function formatHoursMinutes(totalSec: number): string {
  if (totalSec <= 0) return '0m';
  const minutes = Math.round(totalSec / 60);
  if (minutes < 60) return t('{minutes}m', { minutes });
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return m ? t('{h}h {m}m', { h, m }) : t('{h}h', { h });
}

function weekdayShort(dateKey: string): string {
  const date = localDateFromYmd(dateKey);
  return date.toLocaleDateString(dateLocale(), { weekday: 'short' });
}

/**
 * Names for the narrow columns of the week: two letters where that tells the days apart. In
 * Hungarian, Wednesday and Saturday both begin with "Sz".
 */
export function shortWeekdayNames(weekdays: string[]): string[] {
  const names = weekdays.map((name) => name.replace(/\.$/, ''));
  const letters = names.map((name) => name.slice(0, 2));
  return new Set(letters).size === letters.length ? letters : names;
}

/**
 * The load a workout counts with, in the server's order (`shared/training-load.ts` in the coach
 * repo). A TSS of 0 counts as entered; a 0 elsewhere means no usable data. TRIMP counts only
 * without any other load, and keeps its own unit.
 */
function workoutLoad({ tss, trainingLoad, hrLoad, trimp }: ActivityListItem): {
  tss?: number;
  trimp?: number;
} {
  if (tss != null && Number.isFinite(tss)) return { tss };
  const load = [trainingLoad, hrLoad].find((value) => value != null && value > 0);
  if (load != null) return { tss: load };
  return trimp != null && trimp > 0 ? { trimp } : {};
}

/**
 * Thin weekly load glance from recent activities + upcoming/planned already on Today.
 * No CTL/form math — just duration/TSS sums and a 7-day presence bar.
 */
export function computeWeekGlance(
  recent: ActivityListItem[] | undefined,
  planned: PlannedListItem[] | undefined,
  now = new Date(),
  timeZone?: string | null,
): WeekGlance {
  const { keys } = weekRangeContaining(localDateFromYmd(instantDateKey(now, timeZone)!));
  const keySet = new Set(keys);

  let doneDurationSec = 0;
  let doneTss = 0;
  let doneTrimp = 0;
  const doneByDay = new Map<string, number>();
  const plannedByDay = new Map<string, number>();
  const plannedDays = new Set<string>();
  const doneDays = new Set<string>();

  for (const item of recent ?? []) {
    const key = instantDateKey(item.date, timeZone);
    if (!key || !keySet.has(key)) continue;
    const dur =
      item.durationSec != null && Number.isFinite(item.durationSec) ? item.durationSec : 0;
    const { tss, trimp } = workoutLoad(item);
    doneDurationSec += dur;
    doneTss += tss ?? 0;
    doneTrimp += trimp ?? 0;
    doneDays.add(key);
    // The bars have no unit. Without a load, durationSec/36 is close to the TSS of planned ones.
    doneByDay.set(key, (doneByDay.get(key) ?? 0) + (tss ?? trimp ?? dur / 36));
  }

  const linked = new Set(recent?.map((item) => item.plannedWorkoutId));
  const { forPlanned } = buildComplianceIndex(recent, planned, now, timeZone);
  let plannedTss = 0;
  for (const item of planned ?? []) {
    if (item.completionStatus === 'SKIPPED' || item.type === 'Rest' || isPlannedNote(item))
      continue;
    const key = localDateKey(item.date);
    if (!key || !keySet.has(key)) continue;
    const tss = item.tss != null && Number.isFinite(item.tss) ? item.tss : 0;
    plannedTss += tss;
    plannedDays.add(key);
    if (linked.has(item.id) || item.isDoneElsewhere) continue;
    if (item.completionStatus === 'COMPLETED') {
      const duration = item.durationSec ?? 0;
      doneDurationSec += duration;
      doneTss += tss;
      doneDays.add(key);
      doneByDay.set(key, (doneByDay.get(key) ?? 0) + (item.tss ?? duration / 36));
      continue;
    }
    const mark = forPlanned.get(item.id);
    if (mark === 'done' || mark === 'modified' || mark === 'skipped') continue;
    plannedByDay.set(key, (plannedByDay.get(key) ?? 0) + Math.max(tss, 0));
  }

  const loads = keys.map((key) => (doneByDay.get(key) ?? 0) + (plannedByDay.get(key) ?? 0));
  const maxLoad = Math.max(...loads, 1);

  const days: WeekDayBar[] = keys.map((dateKey, i) => ({
    dateKey,
    weekday: weekdayShort(dateKey),
    height: loads[i]! / maxLoad,
    hasDone: doneDays.has(dateKey),
    hasPlanned: plannedDays.has(dateKey),
  }));

  const doneDurationLabel = formatHoursMinutes(doneDurationSec);
  const doneTssRounded = Math.round(doneTss);
  const plannedTssRounded = Math.round(plannedTss);

  let summaryLine: string;
  if (plannedTssRounded > 0) {
    summaryLine = t(
      'This week: {doneDurationLabel} · {doneTssRounded} TSS of ~{plannedTssRounded} planned',
      { doneDurationLabel, doneTssRounded, plannedTssRounded },
    );
  } else if (doneDurationSec > 0 || doneTssRounded > 0 || doneTrimp > 0) {
    summaryLine = t('This week: {doneDurationLabel} · {doneTssRounded} TSS', {
      doneDurationLabel,
      doneTssRounded,
    });
  } else {
    summaryLine = t('This week: no load logged yet');
  }
  if (doneTrimp > 0) summaryLine += ` · ${Math.round(doneTrimp)} TRIMP`;

  return {
    doneDurationSec,
    doneTss,
    doneTrimp,
    plannedTss,
    doneDurationLabel,
    summaryLine,
    days,
  };
}

export type WeekGlanceStripState =
  { status: 'error' } | { status: 'loading' } | { status: 'ready'; glance: WeekGlance };

/**
 * Decide what the Today "This week" strip renders. Kept pure (and out of the .tsx)
 * so the loading/ready decision is testable — the completed side is fed by the
 * date-ranged glance query, which is pending on first paint (CW-489).
 */
export function resolveWeekGlanceStripState(input: {
  workouts: ActivityListItem[] | undefined;
  planned: PlannedListItem[] | undefined;
  /** True while the week-ranged workouts query has no data yet. */
  workoutsPending: boolean;
  plannedFailed?: boolean;
  now?: Date;
  timeZone?: string | null;
}): WeekGlanceStripState {
  if (input.workouts == null)
    return input.workoutsPending ? { status: 'loading' } : { status: 'error' };
  if (input.plannedFailed && input.planned == null) return { status: 'error' };
  return {
    status: 'ready',
    glance: computeWeekGlance(
      input.workouts,
      input.planned,
      input.now ?? new Date(),
      input.timeZone,
    ),
  };
}
