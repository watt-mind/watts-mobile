import {
  mergeIntervalDurationMs,
  subtractIntervals,
  type TimeInterval,
} from '@/src/features/log/sleepIntervals';

/** HealthKit asleep category values (core/deep/rem/asleepUnspecified). */
export const HK_ASLEEP_UNSPECIFIED = 1;
/** HKCategoryValueSleepAnalysis.awake — in the sleep window but not asleep. */
export const HK_AWAKE = 2;
export const HK_STAGE_VALUES = new Set([3, 4, 5]); // core / deep / rem
export const HK_ALL_ASLEEP = new Set([HK_ASLEEP_UNSPECIFIED, 3, 4, 5]);

export type SleepStageBucket = {
  sleepSecs: number;
  sleepDeepSecs?: number;
  sleepRemSecs?: number;
  sleepLightSecs?: number;
  sleepAwakeSecs?: number;
};

export function sleepSecsFromIntervals(intervals: { start: number; end: number }[]): number {
  const ms = mergeIntervalDurationMs(intervals);
  return ms > 0 ? Math.round(ms / 1000) : 0;
}

// A disputed interval is still sleep, but neither source establishes its stage.
function exclusiveStageSeconds(own: TimeInterval[], others: TimeInterval[]) {
  return sleepSecsFromIntervals(own.flatMap((span) => subtractIntervals(span, others)));
}

type HkSleepSample = { value: number; start: number; end: number };

/** Sleep without stages is less exact at its ends: a shorter rest beside stages isn't counted. */
const MIN_UNSTAGED_REST_MS = 30 * 60 * 1000;

function unstagedRest<T extends TimeInterval>(sleep: T, staged: TimeInterval[]): T[] {
  const rest = subtractIntervals(sleep, staged);
  const isWhole = rest.length === 1 && rest[0] === sleep;
  return isWhole ? rest : rest.filter((r) => r.end - r.start >= MIN_UNSTAGED_REST_MS);
}

/**
 * Asleep samples to count. A phone's plain "asleep" sample next to watch stages covers the
 * same sleep less exactly, awake time included, so stages win where the two overlap. What
 * they leave of a plain sample, for example after the watch stopped, is still sleep.
 */
export function filterHealthKitSleepSamples(samples: HkSleepSample[]): HkSleepSample[] {
  const known = samples.filter((s) => HK_STAGE_VALUES.has(s.value) || s.value === HK_AWAKE);
  return samples
    .filter((s) => HK_ALL_ASLEEP.has(s.value) && s.end > s.start)
    .flatMap((s) => {
      if (HK_STAGE_VALUES.has(s.value)) return [s];
      return unstagedRest(s, known);
    });
}

/** Keep only the part of each sample inside the window; see {@link clipHcSleepSessionToWindow}. */
export function clipHealthKitSleepToWindow(
  samples: HkSleepSample[],
  windowStart: number,
  windowEnd: number,
): HkSleepSample[] {
  return samples
    .map((s) => ({
      ...s,
      start: Math.max(s.start, windowStart),
      end: Math.min(s.end, windowEnd),
    }))
    .filter((s) => s.end > s.start);
}

export function bucketHealthKitSleep(
  samples: { value: number; start: number; end: number }[],
): SleepStageBucket | null {
  const accepted = filterHealthKitSleepSamples(samples);
  if (!accepted.length) return null;

  const sleepSecs = sleepSecsFromIntervals(accepted.map((s) => ({ start: s.start, end: s.end })));
  if (sleepSecs <= 0) return null;

  const stages = accepted.filter((s) => HK_STAGE_VALUES.has(s.value));
  const seconds = (value: number) =>
    exclusiveStageSeconds(
      stages.filter((s) => s.value === value),
      stages.filter((s) => s.value !== value),
    );
  const deep = seconds(4);
  const rem = seconds(5);
  const light = seconds(3);
  // Awake segments are excluded from time asleep but reported alongside it, so
  // the iOS payload carries the same stage set Health Connect already sends.
  const awake = sleepSecsFromIntervals(
    samples.filter((s) => s.value === HK_AWAKE && s.end > s.start),
  );

  return {
    sleepSecs,
    sleepDeepSecs: deep || undefined,
    sleepRemSecs: rem || undefined,
    sleepLightSecs: light || undefined,
    sleepAwakeSecs: awake || undefined,
  };
}

/** Health Connect SleepSessionRecord stage types. */
export const HC_STAGE_AWAKE = 1;
export const HC_STAGE_SLEEPING = 2;
export const HC_STAGE_LIGHT = 4;
export const HC_STAGE_DEEP = 5;
export const HC_STAGE_REM = 6;

/** Detailed stages counting toward time asleep; AWAKE / OUT_OF_BED / AWAKE_IN_BED do not. */
const HC_ASLEEP_STAGES = new Set([HC_STAGE_LIGHT, HC_STAGE_DEEP, HC_STAGE_REM]);

type HcSleepStage = { startTime?: string; endTime?: string; stage?: number };

export type HcSleepSession = {
  start: number;
  end: number;
  stages?: HcSleepStage[];
};

/**
 * Clip a sleep session (and its stages) to a date's attribution window.
 *
 * `sleepWindowForDate` returns abutting noon-to-noon windows, and a session is
 * selected for a date when it *intersects* that window. Without clipping, a
 * session that crosses noon — a shift worker sleeping 08:00–15:00, a long
 * afternoon nap — is counted in full against both adjacent dates (CW-480).
 * Clipping splits it at the boundary instead: the pre-noon part belongs to the
 * earlier date, the post-noon part to the later one.
 *
 * Returns null when nothing of the session falls inside the window.
 */
export function clipHcSleepSessionToWindow(
  session: HcSleepSession,
  windowStart: number,
  windowEnd: number,
): HcSleepSession | null {
  const start = Math.max(session.start, windowStart);
  const end = Math.min(session.end, windowEnd);
  if (!Number.isFinite(start) || !Number.isFinite(end) || end <= start) return null;

  if (!session.stages) return { start, end };

  const stages = session.stages.flatMap((stage) => {
    if (!stage.startTime || !stage.endTime || stage.stage == null) return [];
    const stageStart = new Date(stage.startTime).getTime();
    const stageEnd = new Date(stage.endTime).getTime();
    if (!Number.isFinite(stageStart) || !Number.isFinite(stageEnd)) return [];
    const clippedStart = Math.max(stageStart, windowStart);
    const clippedEnd = Math.min(stageEnd, windowEnd);
    if (clippedEnd <= clippedStart) return [];
    return [
      {
        startTime: new Date(clippedStart).toISOString(),
        endTime: new Date(clippedEnd).toISOString(),
        stage: stage.stage,
      },
    ];
  });

  // A staged session without stages in this window has no known sleep in it.
  if (stages.length === 0 && session.stages.some(isKnownStage)) return null;
  return { start, end, stages };
}

/** True for a well-formed stage; type 0 is "unknown" and says no more than having no stages. */
function isKnownStage(stage: HcSleepStage): boolean {
  if (!stage.startTime || !stage.endTime || !stage.stage) return false;
  return new Date(stage.endTime).getTime() > new Date(stage.startTime).getTime();
}

/**
 * Bucket Health Connect sleep into merged stage durations.
 *
 * Every bucket merges overlapping intervals rather than summing raw durations —
 * two apps writing the same night (watch + phone) would otherwise double-count.
 * A session without stages counts with its whole span, and a generic SLEEPING stage says no
 * more than that: both count less what more detailed stages say about that time.
 */
export function bucketHealthConnectSleep(sessions: HcSleepSession[]): SleepStageBucket | null {
  if (!sessions.length) return null;

  const byStage = new Map<number, TimeInterval[]>();
  const unstaged: TimeInterval[] = [];
  for (const session of sessions) {
    const stages = (session.stages ?? []).filter(isKnownStage);
    if (stages.length === 0) unstaged.push({ start: session.start, end: session.end });
    for (const stage of stages) {
      const interval = {
        start: new Date(stage.startTime!).getTime(),
        end: new Date(stage.endTime!).getTime(),
      };
      if (stage.stage === HC_STAGE_SLEEPING) {
        unstaged.push(interval);
        continue;
      }
      const bucket = byStage.get(stage.stage!) ?? [];
      bucket.push(interval);
      byStage.set(stage.stage!, bucket);
    }
  }

  const stageSecs = (stage: number) =>
    exclusiveStageSeconds(
      byStage.get(stage) ?? [],
      [...HC_ASLEEP_STAGES]
        .filter((other) => other !== stage)
        .flatMap((other) => byStage.get(other) ?? []),
    );
  const staged = [...byStage.values()].flat();
  const asleepIntervals = [...byStage.entries()]
    .filter(([stage]) => HC_ASLEEP_STAGES.has(stage))
    .flatMap(([, intervals]) => intervals)
    .concat(unstaged.flatMap((span) => unstagedRest(span, staged)));

  // Merge across stage types too, so an overlap between two sources is counted once.
  const sleepSecs = sleepSecsFromIntervals(asleepIntervals);
  if (sleepSecs <= 0) return null;

  const deep = stageSecs(HC_STAGE_DEEP);
  const rem = stageSecs(HC_STAGE_REM);
  const light = stageSecs(HC_STAGE_LIGHT);
  const awake = sleepSecsFromIntervals(byStage.get(HC_STAGE_AWAKE) ?? []);

  return {
    sleepSecs,
    sleepDeepSecs: deep || undefined,
    sleepRemSecs: rem || undefined,
    sleepLightSecs: light || undefined,
    sleepAwakeSecs: awake || undefined,
  };
}

export function dayWindowLocal(dateYmd: string): { start: Date; end: Date } {
  const [y = NaN, m = 1, d = 1] = dateYmd.split('-').map(Number);
  const start = new Date(y, m - 1, d, 0, 0, 0, 0);
  const end = new Date(y, m - 1, d, 23, 59, 59, 999);
  return { start, end };
}

/**
 * Sleep for a calendar day uses previous evening → next morning window.
 * The bounds are exactly 24h apart and abut the neighbouring days' windows;
 * combined with clipping at those bounds (see `clipHcSleepSessionToWindow`),
 * sleep crossing the boundary is split between the two dates rather than
 * counted twice.
 */
export function sleepWindowForDate(dateYmd: string): { start: Date; end: Date } {
  const [y = NaN, m = 1, d = 1] = dateYmd.split('-').map(Number);
  // From noon previous day to noon of date (covers overnight sleep attributed to wake day).
  const start = new Date(y, m - 1, d - 1, 12, 0, 0, 0);
  const end = new Date(y, m - 1, d, 12, 0, 0, 0);
  return { start, end };
}
