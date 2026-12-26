import { localDateKey, localDateYmd } from '@/src/lib/date';

import { formatFullDayLabel, formatSeasonRangeLabel, humanizeBlockType } from './formatPlanCopy';
import type { AvailabilityDay } from './api';
import type { PlanInitializeResult, PlanStrategy, StartingPhase, VolumePreference } from './types';
import { t, tc, tTerm } from '@/src/i18n';

/** Web PlanWizard mapping: ≤5 LOW, ≥10 HIGH, else MID. */
export function volumePreferenceFromHours(hours: number): VolumePreference {
  if (hours <= 5) return 'LOW';
  if (hours >= 10) return 'HIGH';
  return 'MID';
}

export function clampVolumeHours(hours: number): number {
  if (!Number.isFinite(hours)) return 6;
  return Math.min(20, Math.max(3, Math.round(hours * 2) / 2));
}

export type PlanEndMode = 'goal' | 'duration';

export type PhaseGlance = {
  id: string;
  title: string;
  weeksLabel: string;
  rangeLabel: string | null;
  /** Plan block type for `blockTypeColor` accents (BASE, BUILD, …). */
  type: string | null;
};

export function addWeeksToYmd(ymd: string, weeks: number): string {
  return addDaysToYmd(ymd, Math.round(weeks) * 7);
}

function addDaysToYmd(ymd: string, days: number): string {
  const [y, m, d] = ymd.split('-').map(Number);
  if (!y || !m || !d) return ymd;
  const date = new Date(y, m - 1, d);
  date.setDate(date.getDate() + days);
  return localDateYmd(date);
}

export function clampDurationWeeks(weeks: number): number {
  if (!Number.isFinite(weeks)) return 12;
  return Math.min(52, Math.max(4, Math.round(weeks)));
}

/**
 * Whole weeks from start→end (calendar days / 7, floored).
 *
 * CW-485: measured on the UTC timeline built from the Y/M/D triples, never
 * from local-time millis — two local midnights either side of a DST spring
 * forward are only 6 days 23h apart, which used to drop an exact 4-week span
 * to 3 and block a legitimate plan.
 */
export function weeksBetweenYmd(startYmd: string, endYmd: string): number {
  return Math.floor(daysBetweenYmd(startYmd, endYmd) / 7);
}

/** Whole calendar days from start→end (0 when either side is unparseable or end < start). */
export function daysBetweenYmd(startYmd: string, endYmd: string): number {
  const [sy, sm, sd] = startYmd.split('-').map(Number);
  const [ey, em, ed] = endYmd.split('-').map(Number);
  if (!sy || !sm || !sd || !ey || !em || !ed) return 0;
  const start = Date.UTC(sy, sm - 1, sd);
  const end = Date.UTC(ey, em - 1, ed);
  if (end < start) return 0;
  return Math.round((end - start) / 86400000);
}

export function resolvePlanEndDateYmd(input: {
  mode: PlanEndMode;
  startYmd: string;
  goalEndYmd: string | null | undefined;
  durationWeeks: number;
}): string | null {
  if (input.mode === 'duration') {
    return addWeeksToYmd(input.startYmd, clampDurationWeeks(input.durationWeeks));
  }
  const goalEnd = input.goalEndYmd?.trim() || null;
  return goalEnd && /^\d{4}-\d{2}-\d{2}$/.test(goalEnd) ? goalEnd : null;
}

/**
 * Weeks of a plan that ends on `endYmd`, that day included. The last week may be a short one:
 * the server plans the race week in full.
 */
export function planWeeksThrough(startYmd: string, endYmd: string): number {
  if (endYmd < startYmd) return 0;
  return Math.ceil((daysBetweenYmd(startYmd, endYmd) + 1) / 7);
}

/** Server initialize requires at least 4 weeks. */
export function isPlanSpanValid(startYmd: string, endYmd: string, mode: PlanEndMode): boolean {
  const weeks =
    mode === 'goal' ? planWeeksThrough(startYmd, endYmd) : weeksBetweenYmd(startYmd, endYmd);
  return weeks >= 4;
}

export function defaultSelectedGoalId(
  goalIds: string[],
  preferredId?: string | null,
  primaryId?: string | null,
): string | null {
  if (goalIds.length === 0) return null;
  if (goalIds.length === 1) return goalIds[0] ?? null;
  if (preferredId && goalIds.includes(preferredId)) return preferredId;
  if (primaryId && goalIds.includes(primaryId)) return primaryId;
  return goalIds[0] ?? null;
}

/** What the form needs to generate a saved draft again: the settings that the draft was made with. */
export function settingsOfDraft(plan: PlanInitializeResult['plan']) {
  const blocks = plan?.blocks ?? [];
  const weeks = blocks.flatMap((block) => block.weeks ?? []);
  // The server keeps the volume only in the weeks: loading weeks have all of it, others a part.
  const loading = weeks.filter((week) => !week.isRecovery);
  const minutes = Math.max(0, ...loading.map((week) => week.volumeTargetMinutes ?? 0));
  const sports = Array.isArray(plan?.activityTypes)
    ? plan.activityTypes.filter((sport): sport is string => typeof sport === 'string')
    : [];
  return {
    goalId: plan?.goalId ?? null,
    endYmd: localDateKey(plan?.targetDate),
    durationWeeks: weeks.length > 0 ? clampDurationWeeks(weeks.length) : null,
    volumeHours: minutes > 0 ? clampVolumeHours(minutes / 60) : null,
    sports: sports.length > 0 ? sports : null,
    strategy: PLAN_STRATEGY_OPTIONS.find(({ id }) => id === plan?.strategy)?.id ?? null,
    recoveryRhythm: plan?.recoveryRhythm ?? null,
    startingPhase: STARTING_PHASE_OPTIONS.find(({ id }) => id === blocks[0]?.type)?.id ?? null,
    customInstructions: plan?.customInstructions ?? '',
  };
}

export function mapPhaseGlance(
  blocks: NonNullable<PlanInitializeResult['plan']>['blocks'] | undefined,
): PhaseGlance[] {
  if (!Array.isArray(blocks)) return [];
  return blocks
    .map((block, index) => {
      const id = typeof block.id === 'string' ? block.id : `block-${index}`;
      const name =
        (typeof block.name === 'string' && tTerm(block.name.trim())) ||
        humanizeBlockType(typeof block.type === 'string' ? block.type : null) ||
        t('Phase {index}', { index: index + 1 });
      const weeks =
        typeof block.durationWeeks === 'number' && block.durationWeeks > 0
          ? block.durationWeeks
          : Array.isArray(block.weeks)
            ? block.weeks.length
            : 0;
      const startKey = localDateKey(block.startDate);
      let rangeLabel: string | null = null;
      if (startKey && weeks > 0) {
        rangeLabel = formatSeasonRangeLabel(startKey, addDaysToYmd(startKey, weeks * 7 - 1));
      } else if (startKey) {
        rangeLabel = formatFullDayLabel(startKey);
      }
      const type = typeof block.type === 'string' && block.type.trim() ? block.type.trim() : null;
      return {
        id,
        title: name,
        weeksLabel: weeks > 0 ? t('{weeks} wk', { weeks }) : '—',
        rangeLabel,
        type,
      };
    })
    .filter((b) => Boolean(b.title));
}

export const DURATION_WEEK_CHIPS = [8, 12, 16, 20, 24] as const;

const DAY_PERIODS = [
  { key: 'morning', name: 'Morning', startTime: '07:00' },
  { key: 'afternoon', name: 'Afternoon', startTime: '14:00' },
  { key: 'evening', name: 'Evening', startTime: '18:00' },
] as const;

/** Training slots so week gen does not treat the day as rest: in the afternoon, unless told otherwise. */
export function buildAvailabilityDays(
  dayOfWeeks: number[],
  sports: string[],
  periods: readonly (typeof DAY_PERIODS)[number][] = [DAY_PERIODS[1]],
): AvailabilityDay[] {
  const activityTypes = sports.length > 0 ? sports : ['Ride'];
  const gymAccess = activityTypes.some((s) => /gym|weight/i.test(s));
  const bikeAccess = activityTypes.some((s) => /ride|bike/i.test(s));

  return dayOfWeeks.map((dayOfWeek) => ({
    dayOfWeek,
    morning: periods.some(({ key }) => key === 'morning'),
    afternoon: periods.some(({ key }) => key === 'afternoon'),
    evening: periods.some(({ key }) => key === 'evening'),
    slots: periods.map(({ name, startTime }) => ({
      name,
      startTime,
      duration: 90,
      activityTypes,
      gymAccess,
      bikeAccess,
      indoorOnly: gymAccess && !bikeAccess,
    })),
  }));
}

/** Days with room for training in a saved schedule. */
export function trainingDaysOf(schedule: AvailabilityDay[]): number[] {
  return schedule
    .filter((day) => day.slots?.length || day.morning || day.afternoon || day.evening)
    .map((day) => day.dayOfWeek)
    .sort((a, b) => a - b);
}

/**
 * The schedule to save for a plan, or null when the saved one already fits. The panel only
 * knows days and sports, while saving replaces the whole schedule, so every kept day keeps
 * its slots, equipment and notes from the web. `removed` are days that an earlier plan of the
 * athlete left out: chosen again, they come back as they were.
 */
export function mergeAvailability(
  saved: AvailabilityDay[],
  dayOfWeeks: number[],
  sports: string[],
  removed: AvailabilityDay[] = [],
): AvailabilityDay[] | null {
  const savedDays = trainingDaysOf(saved);
  const sameDays =
    savedDays.length === dayOfWeeks.length && dayOfWeeks.every((day) => savedDays.includes(day));
  // Older schedules only say "morning"; the week generator needs a slot to plan into.
  const allHaveSlots = saved
    .filter((day) => savedDays.includes(day.dayOfWeek))
    .every((day) => day.slots?.length);
  // A slot without sports takes any.
  const known = [
    ...saved.filter((day) => savedDays.includes(day.dayOfWeek)),
    ...removed.filter((day) => !savedDays.includes(day.dayOfWeek)),
  ].filter((day) => dayOfWeeks.includes(day.dayOfWeek));
  const slots = known.flatMap((day) => day.slots ?? []);
  const missingSports = slots.some((slot) => !slot.activityTypes?.length)
    ? []
    : sports.filter((sport) => !slots.some((slot) => slot.activityTypes.includes(sport)));
  if (sameDays && allHaveSlots && missingSports.length === 0) return null;

  const kept = known.map((day) => ({
    ...day,
    slots: day.slots?.length
      ? day.slots.map((slot) =>
          slot.activityTypes?.length
            ? { ...slot, activityTypes: [...slot.activityTypes, ...missingSports] }
            : slot,
        )
      : buildAvailabilityDays(
          [day.dayOfWeek],
          sports,
          DAY_PERIODS.filter(({ key }) => day[key]),
        )[0]?.slots,
  }));
  const added = dayOfWeeks.filter((day) => !known.some(({ dayOfWeek }) => dayOfWeek === day));
  return [...kept, ...buildAvailabilityDays(added, sports)].sort(
    (a, b) => a.dayOfWeek - b.dayOfWeek,
  );
}

/** SVG path `d` for web PlanWizard strategy sparklines (viewBox 0 0 100 20). */
export const STRATEGY_SPARKLINE_PATHS: Record<PlanStrategy, string> = {
  LINEAR: 'M0 18 L20 15 L40 12 L60 8 L80 4 L100 0',
  POLARIZED: 'M0 18 L15 18 L20 2 L25 18 L40 18 L45 2 L50 18 L100 18',
  BLOCK: 'M0 15 L30 15 L30 5 L60 5 L60 15 L90 15 L90 2',
  UNDULATING: 'M0 10 Q25 0 50 10 T100 10',
  REVERSE: 'M0 0 L20 4 L40 8 L60 12 L80 15 L100 18',
  MAINTENANCE: 'M0 10 L100 10',
};

export const PLAN_STRATEGY_OPTIONS: {
  id: PlanStrategy;
  label: string;
  /** Short chip hint (legacy). */
  hint: string;
  /** Web PlanWizard card description. */
  description: string;
  sparklinePath: string;
}[] = [
  {
    id: 'LINEAR',
    label: t('Linear'),
    hint: t('Steady progression'),
    description: t('Steady progression. Classic approach.'),
    sparklinePath: STRATEGY_SPARKLINE_PATHS.LINEAR,
  },
  {
    id: 'POLARIZED',
    label: t('Polarized'),
    hint: t('Mostly easy, some hard'),
    description: t('80% Easy, 20% Hard. Max freshness.'),
    sparklinePath: STRATEGY_SPARKLINE_PATHS.POLARIZED,
  },
  {
    id: 'BLOCK',
    label: t('Block'),
    hint: t('Concentrated intensity'),
    description: t('Concentrated intensity weeks. Advanced.'),
    sparklinePath: STRATEGY_SPARKLINE_PATHS.BLOCK,
  },
  {
    id: 'UNDULATING',
    label: t('Undulating'),
    hint: t('Varied daily focus'),
    description: t('Varied daily focus. Prevents plateaus.'),
    sparklinePath: STRATEGY_SPARKLINE_PATHS.UNDULATING,
  },
  {
    id: 'REVERSE',
    label: t('Reverse'),
    hint: t('Hard early, long later'),
    description: t('Intense first, then long. Ideal for Ironman/Ultras.'),
    sparklinePath: STRATEGY_SPARKLINE_PATHS.REVERSE,
  },
  {
    id: 'MAINTENANCE',
    label: t('Maintenance'),
    hint: t('Stay fit between goals'),
    description: t('Steady load, no peak. Stay fit between goals.'),
    sparklinePath: STRATEGY_SPARKLINE_PATHS.MAINTENANCE,
  },
];

export const RECOVERY_RHYTHM_OPTIONS: {
  id: number;
  /** Ratio chip, e.g. 3:1 */
  label: string;
  /** Short chip hint (legacy). */
  hint: string;
  /** Web card title (Return to Play, High Recovery, …). */
  title: string;
  /** Web long description (Masters / Pro copy). */
  description: string;
}[] = [
  {
    id: 2,
    label: '1:1',
    hint: t('Work · recover'),
    title: t('Return to Play'),
    description: t(
      '1 week build, 1 week recovery. Best for injury recovery or extreme intensity blocks.',
    ),
  },
  {
    id: 3,
    label: '2:1',
    hint: t('Two on · one off'),
    title: t('High Recovery'),
    description: t(
      '2 weeks build, 1 week rest. Ideal for Masters (45+) and high-stress lifestyles.',
    ),
  },
  {
    id: 4,
    label: '3:1',
    hint: t('Classic load cycle'),
    title: t('Standard Build'),
    description: t('3 weeks build, 1 week rest. The classic standard for most healthy athletes.'),
  },
  {
    id: 5,
    label: '4:1',
    hint: t('Longer load block'),
    title: t('Professional'),
    description: t(
      '4 weeks build, 1 week rest. Advanced pattern for high-volume, full-time athletes.',
    ),
  },
];

/** Web PlanWizard `recommendStrategy()` heuristics. */
export function recommendStrategy(input: {
  volumeHours: number;
  eventBased: boolean;
  weeksToGoal: number | null;
}): { strategy: PlanStrategy; rationale: string } {
  if (input.volumeHours > 10) {
    return {
      strategy: 'POLARIZED',
      rationale: t(
        'With high volume (>10h), Polarized is excellent for avoiding burnout while building huge aerobic capacity.',
      ),
    };
  }
  if (input.eventBased && input.weeksToGoal != null) {
    if (input.weeksToGoal < 8) {
      return {
        strategy: 'BLOCK',
        rationale: t(
          'With limited time (<8 weeks), Block periodization can provide a rapid fitness boost.',
        ),
      };
    }
    return {
      strategy: 'LINEAR',
      rationale: t(
        'Linear periodization is the safest and most reliable way to peak for your event.',
      ),
    };
  }
  return {
    strategy: 'LINEAR',
    rationale: t('Linear periodization is the best starting point for most athletes.'),
  };
}

export const STARTING_PHASE_OPTIONS: {
  id: StartingPhase;
  label: string;
  hint: string;
}[] = [
  { id: 'BASE', label: t('Fresh'), hint: t('Start in Base') },
  { id: 'BUILD', label: tc('athlete', 'Ready'), hint: t('Skip into Build') },
  { id: 'PEAK', label: t('Race-ready'), hint: t('Short Peak path') },
];

export const VOLUME_HOUR_CHIPS = [4, 5, 6, 8, 10, 12, 14, 16] as const;

/** Upper bound the first-week preview poller waits before giving up (see api.ts). */
export const PLAN_GENERATE_TIMEOUT_MS = 180_000;

/**
 * Progress copy for the plan "working" phase. Generation can legitimately take
 * minutes, so the panel must show that time is passing rather than a frozen
 * line of text.
 */
export function formatGenerateProgress(
  elapsedMs: number,
  timeoutMs: number = PLAN_GENERATE_TIMEOUT_MS,
): { elapsedLabel: string; hint: string } {
  const elapsedSeconds = Math.max(0, Math.floor(elapsedMs / 1000));
  const minutes = Math.floor(elapsedSeconds / 60);
  const seconds = elapsedSeconds % 60;
  const elapsedLabel = `${minutes}:${String(seconds).padStart(2, '0')}`;
  const remainingMs = Math.max(0, timeoutMs - elapsedMs);
  const hint =
    remainingMs === 0
      ? t('This is taking longer than expected — you can cancel and try again.')
      : elapsedMs >= 30_000
        ? t('Still working. Building a season can take a couple of minutes.')
        : t('This usually takes under a minute.');
  return { elapsedLabel, hint };
}
