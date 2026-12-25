import type {
  WorkoutCadenceSample,
  WorkoutHeartRateSample,
  WorkoutPowerSample,
  WorkoutRoutePoint,
  WorkoutSpeedSample,
} from '../types';
import { MAX_ROUTE_SAMPLES, MAX_STREAM_SAMPLES } from '../types';

/** @deprecated Use MAX_STREAM_SAMPLES — kept for existing tests/imports. */
export const MAX_HR_SAMPLES = MAX_STREAM_SAMPLES;

export type HeartRateSummary = {
  avg?: number;
  max?: number;
  samples?: WorkoutHeartRateSample[];
};

export type PowerSummary = {
  avg?: number;
  samples?: WorkoutPowerSample[];
};

export type CadenceSummary = {
  samples?: WorkoutCadenceSample[];
};

export type SpeedSummary = {
  samples?: WorkoutSpeedSample[];
};

export type RouteSummary = {
  samples?: WorkoutRoutePoint[];
};

/** Combined FIT record point after merging streams onto one timeline. */
export type MergedStreamPoint = {
  t: number;
  bpm?: number;
  watts?: number;
  rpm?: number;
  mps?: number;
  lat?: number;
  lon?: number;
  altitudeMeters?: number;
  distanceMeters?: number;
};

function downsampleKeepLast<T>(items: T[], max: number): T[] {
  if (items.length <= max) return items;
  const stride = Math.ceil(items.length / max);
  const picked = items.filter((_, i) => i % stride === 0);
  const last = items[items.length - 1]!;
  if (picked[picked.length - 1] !== last) picked.push(last);
  return picked;
}

/**
 * Clean, summarize, and evenly downsample a raw heart-rate stream.
 * Drops physiologically impossible values and keeps the series time-ordered.
 */
export function summarizeHeartRate(raw: { t: number; bpm: number }[]): HeartRateSummary {
  const clean = raw
    .filter((s) => Number.isFinite(s.t) && Number.isFinite(s.bpm) && s.bpm > 0 && s.bpm < 300)
    .sort((a, b) => a.t - b.t);
  if (!clean.length) return {};

  let sum = 0;
  let max = 0;
  for (const s of clean) {
    sum += s.bpm;
    if (s.bpm > max) max = s.bpm;
  }

  return {
    avg: Math.round(sum / clean.length),
    max: Math.round(max),
    samples: downsampleKeepLast(clean, MAX_STREAM_SAMPLES).map((s) => ({
      t: new Date(s.t).toISOString(),
      bpm: Math.round(s.bpm),
    })),
  };
}

export function summarizePower(raw: { t: number; watts: number }[]): PowerSummary {
  const clean = raw
    .filter(
      (s) => Number.isFinite(s.t) && Number.isFinite(s.watts) && s.watts >= 0 && s.watts < 3000,
    )
    .sort((a, b) => a.t - b.t);
  if (!clean.length) return {};
  const sum = clean.reduce((a, s) => a + s.watts, 0);
  return {
    avg: Math.round(sum / clean.length),
    samples: downsampleKeepLast(clean, MAX_STREAM_SAMPLES).map((s) => ({
      t: new Date(s.t).toISOString(),
      watts: Math.round(s.watts),
    })),
  };
}

export function summarizeCadence(raw: { t: number; rpm: number }[]): CadenceSummary {
  const clean = raw
    .filter((s) => Number.isFinite(s.t) && Number.isFinite(s.rpm) && s.rpm >= 0 && s.rpm < 300)
    .sort((a, b) => a.t - b.t);
  if (!clean.length) return {};
  return {
    samples: downsampleKeepLast(clean, MAX_STREAM_SAMPLES).map((s) => ({
      t: new Date(s.t).toISOString(),
      rpm: Math.round(s.rpm),
    })),
  };
}

export function summarizeSpeed(raw: { t: number; mps: number }[]): SpeedSummary {
  const clean = raw
    .filter((s) => Number.isFinite(s.t) && Number.isFinite(s.mps) && s.mps >= 0 && s.mps < 50)
    .sort((a, b) => a.t - b.t);
  if (!clean.length) return {};
  return {
    samples: downsampleKeepLast(clean, MAX_STREAM_SAMPLES).map((s) => ({
      t: new Date(s.t).toISOString(),
      mps: Math.round(s.mps * 1000) / 1000,
    })),
  };
}

export function summarizeRoute(
  raw: { t: number; lat: number; lon: number; altitudeMeters?: number }[],
): RouteSummary {
  const clean = raw
    .filter(
      (s) =>
        Number.isFinite(s.t) &&
        Number.isFinite(s.lat) &&
        Number.isFinite(s.lon) &&
        Math.abs(s.lat) <= 90 &&
        Math.abs(s.lon) <= 180,
    )
    .sort((a, b) => a.t - b.t);
  if (!clean.length) return {};
  return {
    samples: downsampleKeepLast(clean, MAX_ROUTE_SAMPLES).map((s) => ({
      t: new Date(s.t).toISOString(),
      lat: s.lat,
      lon: s.lon,
      altitudeMeters: s.altitudeMeters,
    })),
  };
}

function haversineMeters(from: MergedStreamPoint, to: MergedStreamPoint): number {
  if (from.lat == null || from.lon == null || to.lat == null || to.lon == null) return 0;
  const toRad = Math.PI / 180;
  const dLat = (to.lat - from.lat) * toRad;
  const dLon = (to.lon - from.lon) * toRad;
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(from.lat * toRad) * Math.cos(to.lat * toRad) * Math.sin(dLon / 2) ** 2;
  const clampedA = Math.min(1, Math.max(0, a));
  return 6_371_000 * 2 * Math.atan2(Math.sqrt(clampedA), Math.sqrt(1 - clampedA));
}

/** Sensors report at least this often while moving, so a pause can only be in a longer gap. */
const PAUSE_GAP_MS = 60_000;
/** A longer gap that is not a known pause says nothing about how far the athlete got. */
const MAX_SPEED_GAP_MS = 5 * 60_000;

/** Speed for less of the workout than this gives no distance: it would pass for the whole one. */
const MIN_SPEED_COVERAGE = 0.8;

/**
 * Distance covered at any time of the workout, from its speed samples. Paused time is taken
 * out of the longest gaps between samples, since nothing is recorded during a pause.
 * Ask for times in ascending order. Null when the samples cover too little of the workout.
 */
function distanceFromSpeed(
  speed: { t: number; mps: number }[],
  pausedMs: number,
  durationMs: number,
): ((t: number) => number) | null {
  const movingMs = speed.map((sample, i) => (i === 0 ? 0 : sample.t - speed[i - 1]!.t));
  let left = pausedMs;
  const longestFirst = movingMs.map((_, i) => i).sort((a, b) => movingMs[b]! - movingMs[a]!);
  for (const i of longestFirst) {
    if (left <= 0 || movingMs[i]! <= PAUSE_GAP_MS) break;
    const paused = Math.min(left, movingMs[i]!);
    movingMs[i]! -= paused;
    left -= paused;
  }
  movingMs.forEach((ms, i) => {
    if (ms > MAX_SPEED_GAP_MS) movingMs[i] = 0;
  });
  const coveredMs = movingMs.reduce((sum, ms) => sum + ms, 0);
  if (coveredMs === 0 || coveredMs < durationMs * MIN_SPEED_COVERAGE) return null;

  let total = 0;
  const cumulative = speed.map((sample, i) => (total += (sample.mps * movingMs[i]!) / 1000));

  let next = 0;
  return (t) => {
    while (next < speed.length && speed[next]!.t < t) next++;
    if (next === speed.length) return total;
    if (next === 0) return 0;
    const from = speed[next - 1]!;
    const share = (t - from.t) / (speed[next]!.t - from.t);
    return cumulative[next - 1]! + share * (cumulative[next]! - cumulative[next - 1]!);
  };
}

/**
 * How far from its own time a reading still counts. Beyond that the sensor was off, unless it
 * usually reports that rarely, up to a limit: a few readings can't tell a rare one from a lost
 * one. A watch can take the heart rate only every few minutes.
 */
const HEART_RATE_REACH = { min: 5 * 60_000, max: 10 * 60_000 };
const SPEED_REACH_MS = MAX_SPEED_GAP_MS / 2;
const SENSOR_REACH = { min: 30_000, max: 60_000 };

function sensorReachMs(samples: { t: number }[], { min, max }: { min: number; max: number }) {
  const gaps = samples.slice(1).map((sample, i) => sample.t - samples[i]!.t);
  const usual = gaps.sort((a, b) => a - b)[Math.floor(gaps.length / 2)] ?? 0;
  return Math.min(max, Math.max(min, usual));
}

/**
 * Merge discrete streams onto a shared timeline for FIT `record` messages.
 * Every emitted timestamp gets the nearest value of each stream, because coach-wattz stores
 * FIT streams as parallel arrays. A sensor without a reading near that time gets none.
 */
export function mergeWorkoutStreams(input: {
  heartRate?: WorkoutHeartRateSample[];
  power?: WorkoutPowerSample[];
  cadence?: WorkoutCadenceSample[];
  speed?: WorkoutSpeedSample[];
  route?: WorkoutRoutePoint[];
  /** Time between start and end that the athlete was not moving, when the platform reports it. */
  pausedMs?: number;
  /** Time that the athlete was moving, to tell how much of it the speed samples cover. */
  durationMs?: number;
}): MergedStreamPoint[] {
  const withMs = <T extends { t: string }>(samples: T[] | undefined) =>
    (samples ?? [])
      .map((sample) => ({ sample, t: new Date(sample.t).getTime() }))
      .filter((entry) => Number.isFinite(entry.t))
      .sort((a, b) => a.t - b.t);

  const heartRate = withMs(input.heartRate);
  const power = withMs(input.power);
  const cadence = withMs(input.cadence);
  const speed = withMs(input.speed);
  const route = withMs(input.route);
  const altitude = route.filter((entry) => entry.sample.altitudeMeters != null);
  const timeline = [
    ...heartRate.map((s) => s.t),
    ...power.map((s) => s.t),
    ...cadence.map((s) => s.t),
    ...speed.map((s) => s.t),
    ...route.map((s) => s.t),
  ].sort((a, b) => a - b);
  const uniqueTimeline = timeline.filter((t, index) => index === 0 || timeline[index - 1] !== t);

  const nearest = <T>(
    samples: { sample: T; t: number }[],
    t: number,
    reachMs = Infinity,
  ): T | undefined => {
    if (!samples.length) return undefined;
    let lo = 0;
    let hi = samples.length - 1;
    while (lo < hi) {
      const mid = Math.floor((lo + hi) / 2);
      if (samples[mid]!.t < t) lo = mid + 1;
      else hi = mid;
    }
    const next = samples[lo]!;
    const previous = lo > 0 ? samples[lo - 1]! : undefined;
    const closest = previous && Math.abs(previous.t - t) <= Math.abs(next.t - t) ? previous : next;
    return Math.abs(closest.t - t) <= reachMs ? closest.sample : undefined;
  };
  const heartRateReach = sensorReachMs(heartRate, HEART_RATE_REACH);
  const powerReach = sensorReachMs(power, SENSOR_REACH);
  const cadenceReach = sensorReachMs(cadence, SENSOR_REACH);

  const aligned = uniqueTimeline.map((t): MergedStreamPoint => {
    const hr = nearest(heartRate, t, heartRateReach);
    const pwr = nearest(power, t, powerReach);
    const cad = nearest(cadence, t, cadenceReach);
    const spd = nearest(speed, t, SPEED_REACH_MS);
    const loc = nearest(route, t);
    return {
      t,
      bpm: hr?.bpm,
      watts: pwr?.watts,
      rpm: cad?.rpm,
      mps: spd?.mps,
      lat: loc?.lat,
      lon: loc?.lon,
      altitudeMeters: nearest(altitude, t)?.altitudeMeters,
    };
  });

  if (route.length > 1) {
    let cumulative = 0;
    aligned.forEach((current, i) => {
      const previous = aligned[i - 1];
      if (previous) cumulative += haversineMeters(previous, current);
      current.distanceMeters = cumulative;
    });
  } else if (speed.length > 1) {
    const distanceAt = distanceFromSpeed(
      speed.map(({ t, sample }) => ({ t, mps: sample.mps })),
      input.pausedMs ?? 0,
      input.durationMs ?? 0,
    );
    if (distanceAt) {
      for (const point of aligned) point.distanceMeters = distanceAt(point.t);
    }
  }

  return downsampleKeepLast(aligned, MAX_STREAM_SAMPLES);
}
