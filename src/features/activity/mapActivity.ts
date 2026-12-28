import { primaryStep, cycling, ownsFtp } from './workoutTargets';
import { distanceUnitLabel, temperatureUnitLabel } from '@/src/features/profile/mapProfile';

import type {
  ActivityAnalysis,
  ActivityListItem,
  ActivityRowStatus,
  ActivitySummary,
  AnalysisPhase,
  AnalysisRecommendation,
  AnalysisScore,
  AnalysisSection,
  CompletedExercise,
  FuelingPrepApi,
  FuelingPrepGlance,
  PlanAdherenceGlance,
  PlannedDetail,
  PlannedDetailApi,
  PlannedListItem,
  PlannedListItemApi,
  PlannedStructureStep,
  PlannedZoneBand,
  PlannedZoneSummary,
  SummaryMetric,
  WorkoutExerciseApi,
  WorkoutListItemApi,
  WorkoutSummaryApi,
} from './types';
import {
  buildStructureChartBlocks,
  emptyChartRefs,
  hasStructuredWorkoutPreviewData,
  paceToMps,
  refsFromAthlete,
  refsFromSnapshot,
  resolveChartStepIntensity,
  unitsLookLikePercentFtp,
  zoneIndexFromIntensity,
  type ChartTargetRefs,
  type StructureChartBlock,
  type ZoneProfileSnapshot,
} from './structureIntensity';
import { instantDateKey, localDateFromYmd, localDateKey } from '@/src/lib/date';
import { mpsToPaceLabel, paceUnitSuffix, type PaceUnit } from '@/src/lib/pace';
import { localizeDecimal, dateLocale, t, tTerm, tn } from '@/src/i18n';

export type { ChartTargetRefs, StructureChartBlock };
export {
  buildStructureChartBlocks,
  emptyChartRefs,
  hasStructuredWorkoutPreviewData,
  refsFromAthlete,
  refsFromSnapshot,
} from './structureIntensity';

const COACH_INSTRUCTIONS_MAX = 400;
const ZONE_BAND_MAX = 8;
const ANALYSIS_SECTION_MAX = 6;
const ANALYSIS_REC_MAX = 5;
const ANALYSIS_BULLET_MAX = 5;
const ANALYSIS_POINT_MAX = 4;
const COMPLETED_EXERCISE_MAX = 24;
/** Only a guard against malformed nesting; the server allows 8 levels. */
const MAX_STEP_DEPTH = 16;
const ADHERENCE_SUMMARY_MAX = 280;

export function formatDuration(durationSec: number | null | undefined): string | null {
  if (durationSec == null || durationSec <= 0) return null;
  const minutes = Math.round(durationSec / 60);
  if (minutes < 60) return t('{minutes} min', { minutes });
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return m ? t('{h}h {m}m', { h, m }) : t('{h}h', { h });
}

/** Duration of one structure step to the second ("10 min", "20s", "1:30"). */
export function formatStepDuration(durationSec: number | null | undefined): string | null {
  if (durationSec == null || durationSec <= 0) return null;
  const total = Math.round(durationSec);
  if (total < 60) return t('{seconds}s', { seconds: total });
  if (total % 60 === 0) return formatDuration(total);
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = String(total % 60).padStart(2, '0');
  return h > 0 ? `${h}:${String(m).padStart(2, '0')}:${s}` : `${m}:${s}`;
}

export type StepIntensity = {
  /** 0-based zone index when confidently known */
  zoneIndex?: number;
  /** 0–1+ intensity fraction for profile height when known */
  fraction?: number;
};

/** Align %FTP label zones with chart default bands (`zoneIndexFromIntensity`). */
function zoneIndexFromFtpPercent(pct: number): number {
  return zoneIndexFromIntensity(pct / 100);
}

const NAMED_ZONE_INDEX: Record<string, number> = {
  recovery: 0,
  'active recovery': 0,
  endurance: 1,
  easy: 1,
  tempo: 2,
  'sweet spot': 2,
  sst: 2,
  threshold: 3,
  ftp: 3,
  lt: 3,
  vo2: 4,
  vo2max: 4,
  'vo2 max': 4,
  anaerobic: 5,
  neuromuscular: 6,
};

/**
 * Best-effort intensity from a structure step's label.
 * Only confident matches (`Z<n>`, `%FTP` / bare `%`, named zones) get color/height hints.
 */
export function stepIntensity(step: { intensityLabel?: string | null }): StepIntensity {
  const raw = step.intensityLabel?.trim();
  if (!raw) return {};

  const zoneMatch = /^Z\s*(\d+)\b/i.exec(raw);
  if (zoneMatch) {
    const n = Number(zoneMatch[1]);
    if (Number.isFinite(n) && n >= 1 && n <= 9) {
      const zoneIndex = n - 1;
      return { zoneIndex, fraction: Math.min(n / 7, 1) };
    }
  }

  const ftpMatch = /^(\d+(?:\.\d+)?)\s*%(?:\s*FTP)?(?:\b|$)/i.exec(raw);
  if (ftpMatch) {
    const pct = Number(ftpMatch[1]);
    if (Number.isFinite(pct) && pct > 0 && pct <= 250) {
      return {
        zoneIndex: zoneIndexFromFtpPercent(pct),
        fraction: Math.min(pct / 100, 1.2) / 1.2,
      };
    }
  }

  const named = NAMED_ZONE_INDEX[raw.toLowerCase()];
  if (named != null) {
    return { zoneIndex: named, fraction: Math.min((named + 1) / 7, 1) };
  }

  return {};
}

/** Resolve a 0-based zone index from a zone band name (`Z2`, `Zone 3`, etc.). */
export function zoneIndexFromBandName(name: string, fallbackIndex: number): number {
  const fromLabel = stepIntensity({ intensityLabel: name }).zoneIndex;
  if (fromLabel != null) return fromLabel;
  const digits = /(\d+)/.exec(name);
  if (digits) {
    const n = Number(digits[1]);
    if (Number.isFinite(n) && n >= 1 && n <= 9) return n - 1;
  }
  return fallbackIndex;
}

/** Format IF-like intensity (workout `intensity` / planned `workIntensity`). */
export function formatIntensityFactor(value: unknown): string | null {
  if (typeof value !== 'number' || !Number.isFinite(value)) return null;
  if (value < 0.1 || value > 2) return null;
  return t('IF {value}', { value: localizeDecimal(value.toFixed(2)) });
}

export type DistanceDisplayUnits = 'Kilometers' | 'Miles';
export type TemperatureDisplayUnits = 'Celsius' | 'Fahrenheit';

export const METERS_PER_MILE = 1609.344;
export const FEET_PER_METER = 3.28084;
export const KM_PER_MILE = METERS_PER_MILE / 1000;

export function formatDistanceMeters(
  meters: unknown,
  units: DistanceDisplayUnits = 'Kilometers',
): string | null {
  if (typeof meters !== 'number' || !Number.isFinite(meters) || meters <= 0) return null;
  if (units === 'Miles') {
    const miles = meters / METERS_PER_MILE;
    if (miles >= 0.1) return t('{miles} mi', { miles: localizeDecimal(miles.toFixed(1)) });
    return t('{feet} ft', { feet: Math.round(meters * FEET_PER_METER) });
  }
  if (meters >= 1000) return t('{km} km', { km: localizeDecimal((meters / 1000).toFixed(1)) });
  return t('{meters} m', { meters: Math.round(meters) });
}

/** Distance of one structure step, exact enough to tell a 300 m repetition from a 400 m one. */
export function formatStepDistance(
  meters: number | null | undefined,
  units: DistanceDisplayUnits = 'Kilometers',
): string | null {
  if (meters == null || meters < (units === 'Miles' ? METERS_PER_MILE / 10 : 1000)) {
    return formatDistanceMeters(meters, units);
  }
  const distance = Number(kmToDisplayDistance(meters / 1000, units).toFixed(2));
  return units === 'Miles' ? t('{miles} mi', { miles: distance }) : t('{km} km', { km: distance });
}

/** Kilometres in the athlete's chosen unit (source data is always metric). */
export function kmToDisplayDistance(km: number, units: DistanceDisplayUnits): number {
  if (!Number.isFinite(km)) return 0;
  return units === 'Miles' ? km / KM_PER_MILE : km;
}

/** Metres of climbing in the athlete's chosen unit. */
export function metersToDisplayElevation(meters: number, units: DistanceDisplayUnits): number {
  if (!Number.isFinite(meters)) return 0;
  return units === 'Miles' ? meters * FEET_PER_METER : meters;
}

export function elevationUnitLabel(units: DistanceDisplayUnits): string {
  return units === 'Miles' ? t('ft') : t('m');
}

export function celsiusToDisplayTemperature(
  celsius: number,
  units: TemperatureDisplayUnits,
): number {
  if (!Number.isFinite(celsius)) return 0;
  return units === 'Fahrenheit' ? celsius * 1.8 + 32 : celsius;
}

export function formatElevationMeters(
  meters: unknown,
  units: DistanceDisplayUnits = 'Kilometers',
): string | null {
  if (typeof meters !== 'number' || !Number.isFinite(meters) || meters <= 0) return null;
  return `${Math.round(metersToDisplayElevation(meters, units)).toLocaleString(dateLocale())} ${elevationUnitLabel(units)}`;
}

/**
 * Activity-detail cache keys. They live in this (dependency-free) module rather than in
 * the hook file so they stay unit-testable in the node test env — `useActivity.ts` pulls
 * in the API client and its expo dependencies.
 *
 * The distance preference is part of the key: the summary payload is formatted per-unit
 * server-side, so a result fetched under one preference must not be served under another.
 */
export function activityDetailQueryPrefix(id: string) {
  return ['activity', 'detail', id] as const;
}

export function activityDetailQueryKey(
  id: string,
  distanceUnits: DistanceDisplayUnits = 'Kilometers',
) {
  return [...activityDetailQueryPrefix(id), distanceUnits] as const;
}

/* ---- Terrain / climb ledger display (CW-491) -------------------------------
 * Pure so the terrain component stays dumb and the unit decisions stay testable.
 * Source data is always metric (km, m, °C); every string below is a display concern.
 */

/** "3.2 km" / "2.0 mi" — one decimal, matching the climb ledger. */
export function formatClimbDistanceKm(km: number, units: DistanceDisplayUnits): string {
  return `${localizeDecimal(kmToDisplayDistance(km, units).toFixed(1))} ${distanceUnitLabel(units)}`;
}

/** "412 m" / "1,352 ft". */
export function formatClimbElevationM(meters: number, units: DistanceDisplayUnits): string {
  return `${Math.round(metersToDisplayElevation(meters, units)).toLocaleString(dateLocale())} ${elevationUnitLabel(units)}`;
}

/** Axis tick with unit, at a caller-chosen precision ("12.4 km" / "7 mi"). */
export function formatAxisDistanceKm(
  km: number,
  units: DistanceDisplayUnits,
  digits: number,
): string {
  return `${localizeDecimal(kmToDisplayDistance(km, units).toFixed(digits))} ${distanceUnitLabel(units)}`;
}

/** Bare axis number in the display unit, no unit suffix ("1352"). */
export function formatAltitudeAxisM(meters: number, units: DistanceDisplayUnits): string {
  return Math.round(metersToDisplayElevation(meters, units)).toLocaleString(dateLocale());
}

/** "18.5°C" / "65.3°F". */
export function formatTemperatureC(celsius: number, units: TemperatureDisplayUnits): string {
  return `${localizeDecimal(celsiusToDisplayTemperature(celsius, units).toFixed(1))}${temperatureUnitLabel(units)}`;
}

/** Screen-reader form: "18.5 degrees Celsius" / "65.3 degrees Fahrenheit". */
export function spokenTemperatureC(celsius: number, units: TemperatureDisplayUnits): string {
  const degrees = localizeDecimal(celsiusToDisplayTemperature(celsius, units).toFixed(1));
  return units === 'Fahrenheit'
    ? t('{degrees} degrees Fahrenheit', { degrees })
    : t('{degrees} degrees Celsius', { degrees });
}

/** Screen-reader form: "3.2 kilometres" / "2.0 miles". */
export function spokenDistanceKm(km: number, units: DistanceDisplayUnits): string {
  const value = localizeDecimal(kmToDisplayDistance(km, units).toFixed(1));
  return units === 'Miles' ? t('{value} miles', { value }) : t('{value} kilometres', { value });
}

/** Screen-reader form: "412 metres gained" / "1,352 feet gained". */
export function spokenElevationM(meters: number, units: DistanceDisplayUnits): string {
  const value = Math.round(metersToDisplayElevation(meters, units)).toLocaleString(dateLocale());
  return units === 'Miles' ? t('{value} feet', { value }) : t('{value} metres', { value });
}

function formatWatts(watts: unknown): string | null {
  if (typeof watts !== 'number' || !Number.isFinite(watts) || watts <= 0) return null;
  return t('{watts} W', { watts: Math.round(watts) });
}

function formatHr(bpm: unknown): string | null {
  if (typeof bpm !== 'number' || !Number.isFinite(bpm) || bpm <= 0) return null;
  return t('{bpm} bpm', { bpm: Math.round(bpm) });
}

function formatCadence({
  averageCadence: average,
  maxCadence,
  source,
  type,
}: WorkoutSummaryApi): string | null {
  if (average == null || !Number.isFinite(average) || average <= 0) return null;
  const sport = type ?? '';
  const onFoot =
    !/motor|horse|wheelchair|triathlon|duathlon|aquathlon|aquabike|swim-?run|multi-?sport|ride|bik|cycl|mtb|gravel|swim|row/i.test(
      sport,
    );
  const walking = onFoot && /walk|hik/i.test(sport) && !/run/i.test(sport);
  const running = onFoot && !walking && /run|treadmill/i.test(sport);
  if (/swim|row/i.test(sport)) return t('{cadence} strokes/min', { cadence: Math.round(average) });
  if (!walking && !running) return t('{rpm} rpm', { rpm: Math.round(average) });
  // Some providers count only one foot. A high peak rules out that convention.
  const threshold = walking ? (source === 'garmin' ? 0 : 80) : source === 'garmin' ? 100 : 120;
  const perFoot = average < threshold && (maxCadence ?? 0) < (walking ? 90 : 140);
  return t('{cadence} spm', { cadence: Math.round(average * (perFoot ? 2 : 1)) });
}

function formatCalories(kcal: unknown): string | null {
  if (typeof kcal !== 'number' || !Number.isFinite(kcal) || kcal <= 0) return null;
  return t('{kcal} kcal', { kcal: Math.round(kcal) });
}

function formatRatio(value: unknown, digits = 2): string | null {
  if (typeof value !== 'number' || !Number.isFinite(value) || value <= 0) return null;
  return value.toFixed(digits);
}

function truncateDisplay(text: string, max: number): string {
  const trimmed = text.trim();
  if (trimmed.length <= max) return trimmed;
  return `${trimmed.slice(0, max - 1).trimEnd()}…`;
}

function titleCaseToken(raw: string): string {
  const lower = raw.toLowerCase().replace(/_/g, ' ');
  return tTerm(lower.replace(/\b\w/g, (c) => c.toUpperCase()));
}

export function mapCompletionLabel(status: string | null | undefined): string | null {
  if (typeof status !== 'string' || !status.trim()) return null;
  const upper = status.trim().toUpperCase();
  switch (upper) {
    case 'PENDING':
      return t('Not started');
    case 'COMPLETED':
      return t('Completed');
    case 'SKIPPED':
      return t('Skipped');
    case 'PARTIAL':
      return t('Partial');
    default:
      return titleCaseToken(status.trim());
  }
}

export function mapSyncLabel(status: string | null | undefined): string | null {
  if (typeof status !== 'string' || !status.trim()) return null;
  const upper = status.trim().toUpperCase();
  switch (upper) {
    case 'SYNCED':
    case 'LOCAL_ONLY':
      // On the device, or with no device to go to: nothing the athlete has to know.
      return null;
    case 'PENDING':
      return t('Awaiting sync to device');
    case 'ERROR':
    case 'FAILED':
      return t('Sync failed');
    default:
      return titleCaseToken(status.trim());
  }
}

/** For sports that people measure in pace: on foot and in the water. */
function formatAveragePace(raw: WorkoutSummaryApi, units: DistanceDisplayUnits): string | null {
  const type = raw.type ?? '';
  const isSwim = /swim/i.test(type);
  if (!isSwim && !/run|walk|hik/i.test(type)) return null;
  const { averageSpeed, distanceMeters, durationSec } = raw;
  const mps = averageSpeed || (distanceMeters && durationSec ? distanceMeters / durationSec : 0);
  if (!(mps > 0)) return null;
  const unit = isSwim ? 'per-100m' : units === 'Miles' ? 'per-mile' : 'per-km';
  return mpsToPaceLabel(mps, paceUnitSuffix(unit), unit);
}

export function mapWorkoutSummaryMetrics(
  raw: WorkoutSummaryApi,
  distanceUnits: DistanceDisplayUnits = 'Kilometers',
): SummaryMetric[] {
  const metrics: SummaryMetric[] = [];
  const distance = formatDistanceMeters(raw.distanceMeters, distanceUnits);
  if (distance) metrics.push({ key: 'distance', label: t('Distance'), value: distance });

  const pace = formatAveragePace(raw, distanceUnits);
  if (pace) metrics.push({ key: 'avgPace', label: t('Avg pace'), value: pace });

  const avgPower = formatWatts(raw.averageWatts);
  if (avgPower) metrics.push({ key: 'avgPower', label: t('Avg power'), value: avgPower });

  const np = formatWatts(raw.normalizedPower);
  if (np) metrics.push({ key: 'np', label: 'NP', value: np });

  const hr = formatHr(raw.averageHr);
  if (hr) metrics.push({ key: 'avgHr', label: t('Avg HR'), value: hr });

  const elev = formatElevationMeters(raw.elevationGain, distanceUnits);
  if (elev) metrics.push({ key: 'elevation', label: t('Elevation'), value: elev });

  const intensity = formatIntensityFactor(raw.intensity);
  if (intensity) metrics.push({ key: 'intensity', label: t('Intensity'), value: intensity });

  const cadence = formatCadence(raw);
  if (cadence) metrics.push({ key: 'cadence', label: t('Cadence'), value: cadence });

  const calories = formatCalories(raw.calories);
  if (calories) metrics.push({ key: 'calories', label: t('Calories'), value: calories });

  const maxHr = formatHr(raw.maxHr);
  if (maxHr) metrics.push({ key: 'maxHr', label: t('Max HR'), value: maxHr });

  const maxPower = formatWatts(raw.maxWatts);
  if (maxPower) metrics.push({ key: 'maxPower', label: t('Max power'), value: maxPower });

  const vi = formatRatio(raw.variabilityIndex);
  if (vi) metrics.push({ key: 'vi', label: 'VI', value: vi });

  const ef = formatRatio(raw.efficiencyFactor);
  if (ef) metrics.push({ key: 'ef', label: 'EF', value: ef });

  return metrics;
}

export function mapPlanAdherence(raw: WorkoutSummaryApi): PlanAdherenceGlance | null {
  const adherence = raw.planAdherence;
  if (!adherence || typeof adherence !== 'object') return null;

  const plannedWorkoutId =
    (typeof adherence.plannedWorkoutId === 'string' && adherence.plannedWorkoutId.trim()) ||
    (typeof raw.plannedWorkoutId === 'string' && raw.plannedWorkoutId.trim()) ||
    null;

  const overallScore =
    typeof adherence.overallScore === 'number' && Number.isFinite(adherence.overallScore)
      ? Math.round(adherence.overallScore)
      : null;
  const status =
    typeof adherence.analysisStatus === 'string'
      ? adherence.analysisStatus.trim().toUpperCase()
      : '';
  const isOverQuota = status === 'QUOTA_EXCEEDED';
  // Over quota the server puts a notice of its own there.
  const summary =
    !isOverQuota && typeof adherence.summary === 'string' && adherence.summary.trim()
      ? truncateDisplay(adherence.summary, ADHERENCE_SUMMARY_MAX)
      : null;

  let phase: PlanAdherenceGlance['phase'] = 'unknown';
  let statusLabel: string | null = null;
  if (status === 'COMPLETED' || status === 'READY') {
    phase = 'ready';
  } else if (status === 'PENDING' || status === 'PROCESSING' || status === 'NOT_STARTED') {
    phase = 'pending';
    statusLabel = t('Adherence analyzing…');
  } else if (status === 'FAILED' || status === 'ERROR' || isOverQuota) {
    phase = 'failed';
    statusLabel = t('Adherence unavailable');
  }

  if (phase === 'ready' && overallScore == null && !summary) {
    // No athlete-facing content yet — still show link when we have a plan id.
    if (!plannedWorkoutId) return null;
  }
  if (phase === 'unknown' && overallScore == null && !summary && !plannedWorkoutId) {
    return null;
  }
  if (phase === 'unknown' && (overallScore != null || summary)) {
    phase = 'ready';
  }

  return {
    plannedWorkoutId,
    overallScore,
    summary,
    phase,
    statusLabel,
  };
}

function mapExercisePrescription(exercise: WorkoutExerciseApi): string | null {
  const sets = Array.isArray(exercise.sets) ? exercise.sets : [];
  if (sets.length === 0) return null;

  const bits: string[] = [tn(sets.length, '{count} set', '{count} sets')];
  const reps = sets.map((s) => s.reps).filter((r): r is number => typeof r === 'number' && r > 0);
  if (reps.length > 0) {
    const same = reps.every((r) => r === reps[0]);
    bits.push(
      same
        ? tn(reps[0] ?? 0, '{count} rep', '{count} reps')
        : t('{min}–{max} reps', { min: Math.min(...reps), max: Math.max(...reps) }),
    );
  }
  const byUnit = new Map<string, number[]>();
  for (const { weight, weightUnit } of sets) {
    if (weight == null || !Number.isFinite(weight) || weight <= 0) continue;
    const unit = weightUnit?.trim() || 'kg';
    const weights = byUnit.get(unit) ?? [];
    weights.push(weight);
    byUnit.set(unit, weights);
  }
  for (const [unit, weights] of byUnit) {
    const min = localizeDecimal(String(Math.min(...weights)));
    const max = localizeDecimal(String(Math.max(...weights)));
    bits.push(min === max ? `${min} ${unit}` : `${min}–${max} ${unit}`);
  }
  const rpes = sets.map((s) => s.rpe).filter((r): r is number => typeof r === 'number' && r > 0);
  if (rpes.length > 0) {
    const avg = rpes.reduce((a, b) => a + b, 0) / rpes.length;
    bits.push(t('RPE {avg}', { avg: localizeDecimal(avg.toFixed(1)) }));
  }
  return bits.join(' · ');
}

export function mapCompletedExercises(raw: WorkoutSummaryApi): CompletedExercise[] {
  const list = Array.isArray(raw.exercises) ? raw.exercises : [];
  const out: CompletedExercise[] = [];
  for (const row of list) {
    if (!row || typeof row !== 'object') continue;
    const name =
      (typeof row.exercise?.title === 'string' && row.exercise.title.trim()) ||
      (typeof row.exercise?.name === 'string' && row.exercise.name.trim()) ||
      null;
    if (!name) continue;
    out.push({
      name,
      prescription: mapExercisePrescription(row),
    });
    if (out.length >= COMPLETED_EXERCISE_MAX) break;
  }
  return out;
}

const FUEL_STATE_LABELS: Record<number, string> = {
  1: t('Easy fuel day'),
  2: t('Moderate fuel day'),
  3: t('High fuel day'),
};

export function mapFuelingPrepGlance(
  raw: FuelingPrepApi | null | undefined,
  strategy?: string | null,
): FuelingPrepGlance | null {
  const plan = raw?.fuelingPlan;
  if (!plan || typeof plan !== 'object') return null;
  const totals = plan.dailyTotals;
  if (!totals || typeof totals !== 'object') return null;

  const carbs =
    typeof totals.carbs === 'number' && Number.isFinite(totals.carbs) && totals.carbs > 0
      ? t('{carbs} g carbs', { carbs: Math.round(totals.carbs) })
      : null;
  const calories =
    typeof totals.calories === 'number' && Number.isFinite(totals.calories) && totals.calories > 0
      ? t('{calories} kcal', { calories: Math.round(totals.calories) })
      : null;
  const fuelState =
    typeof totals.fuelState === 'number' && Number.isFinite(totals.fuelState)
      ? FUEL_STATE_LABELS[totals.fuelState] ||
        t('Fuel state {fuelState}', { fuelState: totals.fuelState })
      : null;
  const strategyLabel =
    typeof strategy === 'string' && strategy.trim() && strategy.trim().toUpperCase() !== 'STANDARD'
      ? titleCaseToken(strategy.trim())
      : null;
  const note =
    Array.isArray(plan.notes) && typeof plan.notes[0] === 'string' && plan.notes[0].trim()
      ? truncateDisplay(plan.notes[0], 160)
      : null;

  if (!carbs && !calories && !fuelState && !strategyLabel && !note) return null;

  return {
    carbsLabel: carbs,
    caloriesLabel: calories,
    fuelStateLabel: fuelState,
    strategyLabel,
    note,
  };
}

export function mapCoachInstructions(structuredWorkout: unknown): string | null {
  if (!structuredWorkout || typeof structuredWorkout !== 'object') return null;
  const value = (structuredWorkout as { coachInstructions?: unknown }).coachInstructions;
  if (typeof value !== 'string' || !value.trim()) return null;
  return truncateDisplay(value, COACH_INSTRUCTIONS_MAX);
}

function mapZoneBands(ranges: unknown, formatBound: (n: number) => string): PlannedZoneBand[] {
  if (!Array.isArray(ranges)) return [];
  const bands: PlannedZoneBand[] = [];
  for (let i = 0; i < ranges.length && bands.length < ZONE_BAND_MAX; i++) {
    const row = ranges[i];
    if (!row || typeof row !== 'object') continue;
    const r = row as { min?: unknown; max?: unknown; name?: unknown };
    const min = typeof r.min === 'number' && Number.isFinite(r.min) ? r.min : null;
    const max = typeof r.max === 'number' && Number.isFinite(r.max) ? r.max : null;
    if (min == null && max == null) continue;
    const name =
      typeof r.name === 'string' && r.name.trim() ? r.name.trim() : `Z${bands.length + 1}`;
    const lo = min != null ? formatBound(min) : '?';
    const hi = max != null ? formatBound(max) : '?';
    bands.push({ name, rangeLabel: `${lo}–${hi}` });
  }
  return bands;
}

type ZoneBandsByMetric = Record<'power' | 'heartRate' | 'pace', PlannedZoneBand[]>;

function mapAllZoneBands(structuredWorkout: unknown, paceUnit: PaceUnit): ZoneBandsByMetric {
  const snapshot = (structuredWorkout as { zoneProfileSnapshot?: unknown } | null | undefined)
    ?.zoneProfileSnapshot;
  if (!snapshot || typeof snapshot !== 'object') return { power: [], heartRate: [], pace: [] };
  const s = snapshot as {
    power?: { ranges?: unknown };
    heartRate?: { ranges?: unknown };
    pace?: { ranges?: unknown };
  };

  return {
    power: mapZoneBands(s.power?.ranges, (n) => t('{n} W', { n: Math.round(n) })),
    heartRate: mapZoneBands(s.heartRate?.ranges, (n) => t('{n} bpm', { n: Math.round(n) })),
    pace: mapZoneBands(s.pace?.ranges, (n) =>
      mpsToPaceLabel(n, paceUnitSuffix(paceUnit), paceUnit),
    ),
  };
}

/**
 * A workout that is still to be done, with the athlete's zones of today instead of the ones from
 * when it was planned. Pace keeps its zones, because its targets are stored as speeds.
 */
export function withCurrentZones(
  structuredWorkout: unknown,
  zones: { powerZones?: unknown; hrZones?: unknown; paceZones?: unknown } | null | undefined,
): unknown {
  const snapshot = (structuredWorkout as { zoneProfileSnapshot?: ZoneProfileSnapshot } | null)
    ?.zoneProfileSnapshot;
  if (!snapshot || !zones) return structuredWorkout;
  const current = <T extends { ranges?: unknown }>(channel: T | undefined, ranges: unknown) =>
    channel?.ranges && Array.isArray(ranges) && ranges.length > 0
      ? { ...channel, ranges }
      : channel;
  return {
    ...(structuredWorkout as object),
    zoneProfileSnapshot: {
      ...snapshot,
      power: current(snapshot.power, zones.powerZones),
      heartRate: current(snapshot.heartRate, zones.hrZones),
      pace: current(snapshot.pace, zones.paceZones),
    },
  };
}

/**
 * Compact zone summary from `structuredWorkout.zoneProfileSnapshot`.
 * Prefers power → heart rate → pace. Returns null when absent/empty.
 */
export function mapZoneSummary(
  structuredWorkout: unknown,
  paceUnit: PaceUnit = 'per-km',
): PlannedZoneSummary | null {
  const bands = mapAllZoneBands(structuredWorkout, paceUnit);
  if (bands.power.length > 0) return { channelLabel: t('Power'), bands: bands.power };
  if (bands.heartRate.length > 0) return { channelLabel: t('Heart rate'), bands: bands.heartRate };
  if (bands.pace.length > 0) return { channelLabel: t('Pace'), bands: bands.pace };
  return null;
}

export function formatActivityDate(date: string | Date | null | undefined): string | null {
  if (date == null) return null;
  const key = localDateKey(date);
  if (!key) return String(date);
  return localDateFromYmd(key).toLocaleDateString(dateLocale(), {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
  });
}

/** The day of a completed activity, whose date is an instant and not a calendar day. */
export function formatCompletedDate(
  date: string | Date | null | undefined,
  timeZone?: string | null,
): string | null {
  return formatActivityDate(instantDateKey(date, timeZone) ?? date);
}

/** After this long without an update, the server lets the athlete start the analysis again. */
const ANALYSIS_STALE_MS: Record<string, number> = {
  PENDING: 5 * 60_000,
  PROCESSING: 15 * 60_000,
};

/** Whether a queued or running analysis belongs to a run that died. */
function isAnalysisStale(
  status: string | null | undefined,
  updatedAt: string | Date | null | undefined,
): boolean {
  const limit = ANALYSIS_STALE_MS[(status || '').toUpperCase()];
  if (limit == null || !updatedAt) return false;
  return Date.now() - new Date(updatedAt).getTime() >= limit;
}

/**
 * Honest sync/analysis status from server fields only.
 * Workout list exposes `aiAnalysisStatus`; there is no workout `syncStatus` on the list DTO.
 */
export function mapWorkoutStatus(raw: {
  aiAnalysisStatus?: string | null;
  streams?: { id?: string } | null;
  updatedAt?: string | Date | null;
}): ActivityRowStatus {
  if (isAnalysisStale(raw.aiAnalysisStatus, raw.updatedAt)) {
    return { kind: 'failed', label: t('Analysis failed') };
  }
  const status = (raw.aiAnalysisStatus || '').toUpperCase();

  switch (status) {
    case 'COMPLETED':
      return { kind: 'ready', label: t('Ready') };
    case 'PROCESSING':
    case 'PENDING':
      return { kind: 'processing', label: t('Processing…') };
    case 'FAILED':
      return { kind: 'failed', label: t('Analysis failed') };
    case 'NOT_STARTED':
      return { kind: 'uploaded', label: t('Uploaded') };
    default:
      if (raw.streams?.id) {
        return { kind: 'uploaded', label: t('Uploaded') };
      }
      if (!raw.aiAnalysisStatus) {
        return { kind: 'unknown', label: t('Uploaded') };
      }
      return { kind: 'unknown', label: t('Uploaded') };
  }
}

function loadLabel(tss: number | null, trainingLoad: number | null): string | null {
  if (tss != null && Number.isFinite(tss)) return t('TSS {tss}', { tss: Math.round(tss) });
  if (trainingLoad != null && Number.isFinite(trainingLoad)) {
    return t('Load {trainingLoad}', { trainingLoad: Math.round(trainingLoad) });
  }
  return null;
}

export function mapWorkoutListItem(raw: WorkoutListItemApi): ActivityListItem {
  // Unflagged older rows treat a zero as entered. Only imported placeholders fall through.
  const tss =
    typeof raw.tss === 'number' && !(raw.tss === 0 && raw.tssEdited === false) ? raw.tss : null;
  const trainingLoad = typeof raw.trainingLoad === 'number' ? raw.trainingLoad : null;
  return {
    id: raw.id,
    title: raw.title?.trim() || t('Workout'),
    date: raw.date ? String(raw.date) : null,
    type: raw.type ?? null,
    durationSec: typeof raw.durationSec === 'number' ? raw.durationSec : null,
    tss,
    trainingLoad,
    hrLoad: raw.hrLoad ?? null,
    trimp: raw.trimp ?? null,
    plannedWorkoutId: raw.plannedWorkoutId ?? null,
    plannedMatchDisabled: raw.plannedMatchDisabled ?? false,
    status: mapWorkoutStatus(raw),
    summaryPolyline: raw.summaryPolyline ?? null,
  };
}

function scoreEntry(key: string, label: string, value: unknown): AnalysisScore | null {
  if (typeof value !== 'number' || !Number.isFinite(value)) return null;
  const n = Math.round(value);
  if (n < 1 || n > 10) return null;
  return { key, label, value: n };
}

function mapAnalysisPhase(status: string | null | undefined): AnalysisPhase {
  const upper = (status || '').toUpperCase();
  switch (upper) {
    case 'COMPLETED':
      return 'ready';
    case 'PENDING':
    case 'PROCESSING':
      return 'analyzing';
    case 'FAILED':
      return 'failed';
    case 'QUOTA_EXCEEDED':
      return 'quota';
    case 'OUTDATED':
      return 'outdated';
    case 'SKIPPED_EMPTY':
      return 'no_data';
    case 'NOT_STARTED':
    // Only automatic analyses leave such activities out.
    case 'SKIPPED_UNSUPPORTED_TYPE':
    case '':
      return 'not_started';
    default:
      return 'unknown';
  }
}

function analysisStatusLabel(phase: AnalysisPhase): string {
  switch (phase) {
    case 'ready':
      return t('Analysis ready');
    case 'analyzing':
      return t('Analyzing…');
    case 'failed':
      return t('Analysis failed');
    case 'quota':
      return t('Analysis quota exceeded');
    case 'not_started':
      return t('Not analyzed yet');
    case 'outdated':
      return t('The workout changed after this analysis. Analyze it again.');
    case 'no_data':
      return t('Not enough data to analyze');
    default:
      return t('Analysis status unknown');
  }
}

function stringList(value: unknown, max: number): string[] {
  if (!Array.isArray(value)) return [];
  const out: string[] = [];
  for (const item of value) {
    if (typeof item !== 'string' || !item.trim()) continue;
    out.push(item.trim());
    if (out.length >= max) break;
  }
  return out;
}

export function mapActivityAnalysis(raw: WorkoutSummaryApi): ActivityAnalysis {
  let phase = isAnalysisStale(raw.aiAnalysisStatus, raw.updatedAt)
    ? 'failed'
    : mapAnalysisPhase(raw.aiAnalysisStatus);
  if (phase === 'ready' && raw.analysisOutdated) phase = 'outdated';
  // The workout changed during its first analysis, whose result was dropped.
  const hasResult = Boolean(raw.aiAnalysis || raw.aiAnalysisJson);
  if (phase === 'outdated' && !hasResult) phase = 'not_started';
  // Its text stays readable, but its scores and advice no longer count, even when the attempt to
  // replace it failed.
  const isOutdated = phase === 'outdated' || raw.analysisOutdated === true;
  const statusLabel =
    isOutdated && hasResult && (phase === 'failed' || phase === 'quota')
      ? `${analysisStatusLabel(phase)} · ${analysisStatusLabel('outdated')}`
      : analysisStatusLabel(phase);
  const scores: AnalysisScore[] = [];
  for (const entry of [
    scoreEntry('overall', t('Overall'), raw.overallScore),
    scoreEntry('technical', t('Technical'), raw.technicalScore),
    scoreEntry('effort', t('Effort'), raw.effortScore),
    scoreEntry('pacing', t('Pacing'), raw.pacingScore),
    scoreEntry('execution', t('Execution'), raw.executionScore),
  ]) {
    if (entry && !isOutdated) scores.push(entry);
  }

  let executiveSummary: string | null = null;
  const sections: AnalysisSection[] = [];
  const recommendations: AnalysisRecommendation[] = [];
  let strengths: string[] = [];
  let weaknesses: string[] = [];

  const json = raw.aiAnalysisJson;
  if (json && typeof json === 'object') {
    const body = json as Record<string, unknown>;
    if (typeof body.executive_summary === 'string' && body.executive_summary.trim()) {
      executiveSummary = body.executive_summary.trim();
    }

    if (Array.isArray(body.sections)) {
      for (const row of body.sections) {
        if (!row || typeof row !== 'object') continue;
        const s = row as Record<string, unknown>;
        const title = typeof s.title === 'string' ? s.title.trim() : '';
        if (!title) continue;
        const statusLabel =
          typeof s.status_label === 'string' && s.status_label.trim()
            ? s.status_label.trim()
            : typeof s.status === 'string' && s.status.trim()
              ? titleCaseToken(s.status)
              : null;
        const points = stringList(s.analysis_points, ANALYSIS_POINT_MAX);
        sections.push({ title, statusLabel, points });
        if (sections.length >= ANALYSIS_SECTION_MAX) break;
      }
    }

    if (!isOutdated && Array.isArray(body.recommendations)) {
      for (const row of body.recommendations) {
        if (!row || typeof row !== 'object') continue;
        const r = row as Record<string, unknown>;
        const title = typeof r.title === 'string' ? r.title.trim() : '';
        const description = typeof r.description === 'string' ? r.description.trim() : '';
        if (!title && !description) continue;
        recommendations.push({
          title: title || t('Recommendation'),
          description,
          priority: typeof r.priority === 'string' ? r.priority : null,
        });
        if (recommendations.length >= ANALYSIS_REC_MAX) break;
      }
    }

    strengths = stringList(body.strengths, ANALYSIS_BULLET_MAX);
    weaknesses = stringList(body.weaknesses, ANALYSIS_BULLET_MAX);

    // Prefer top-level score columns; fill from JSON scores if missing.
    if (!isOutdated && scores.length === 0 && body.scores && typeof body.scores === 'object') {
      const nested = body.scores as Record<string, unknown>;
      for (const entry of [
        scoreEntry('overall', t('Overall'), nested.overall),
        scoreEntry('technical', t('Technical'), nested.technical),
        scoreEntry('effort', t('Effort'), nested.effort),
        scoreEntry('pacing', t('Pacing'), nested.pacing),
        scoreEntry('execution', t('Execution'), nested.execution),
      ]) {
        if (entry) scores.push(entry);
      }
    }
  }

  const markdownFallback =
    !executiveSummary && typeof raw.aiAnalysis === 'string' && raw.aiAnalysis.trim()
      ? truncateDisplay(raw.aiAnalysis, 1200)
      : null;

  const analyzedAt =
    raw.aiAnalyzedAt != null
      ? typeof raw.aiAnalyzedAt === 'string'
        ? raw.aiAnalyzedAt
        : raw.aiAnalyzedAt.toISOString()
      : null;

  const hasContent = Boolean(
    scores.length > 0 ||
    executiveSummary ||
    sections.length > 0 ||
    recommendations.length > 0 ||
    strengths.length > 0 ||
    weaknesses.length > 0 ||
    markdownFallback,
  );

  return {
    phase,
    statusLabel,
    scores,
    executiveSummary,
    sections,
    recommendations,
    strengths,
    weaknesses,
    markdownFallback,
    analyzedAt,
    hasContent,
  };
}

export function mapWorkoutSummary(
  raw: WorkoutSummaryApi,
  distanceUnits: DistanceDisplayUnits = 'Kilometers',
): ActivitySummary {
  const base = mapWorkoutListItem(raw);
  const adherence = mapPlanAdherence(raw);
  const plannedWorkoutId =
    adherence?.plannedWorkoutId ||
    (typeof raw.plannedWorkoutId === 'string' && raw.plannedWorkoutId.trim()) ||
    null;
  return {
    ...base,
    description: typeof raw.description === 'string' ? raw.description : null,
    loadLabel: loadLabel(base.tss, base.trainingLoad),
    metrics: mapWorkoutSummaryMetrics(raw, distanceUnits),
    analysis: mapActivityAnalysis(raw),
    plannedWorkoutId,
    planAdherence: adherence,
    exercises: mapCompletedExercises(raw),
  };
}

type Completion = Pick<PlannedListItemApi, 'completed' | 'completionStatus' | 'isDoneElsewhere'>;

function completionStatusOf(raw: Completion): string | null {
  if (raw.completed || raw.isDoneElsewhere) return 'COMPLETED';
  return raw.completionStatus?.trim().toUpperCase() || null;
}

/** Done or skipped: nothing is left to train or to change. */
export function isPlannedSettled(raw: Completion): boolean {
  const status = completionStatusOf(raw);
  return status === 'COMPLETED' || status === 'SKIPPED';
}

export function mapPlannedListItem(
  raw: PlannedListItemApi,
  refs: ChartTargetRefs = emptyChartRefs(),
): PlannedListItem {
  const structuredWorkout = raw.structuredWorkout;
  const chartBlocks =
    hasStructuredWorkoutPreviewData(structuredWorkout) &&
    !Array.isArray((structuredWorkout as { blocks?: unknown[] })?.blocks) &&
    !Array.isArray((structuredWorkout as { exercises?: unknown[] })?.exercises)
      ? buildStructureChartBlocks(structuredWorkout, { ...refs, sport: raw.type })
      : [];

  return {
    id: raw.id,
    title: raw.title?.trim() || t('Planned workout'),
    ...(raw.category != null ? { category: raw.category } : {}),
    ...(raw.isDoneElsewhere != null ? { isDoneElsewhere: raw.isDoneElsewhere } : {}),
    date: raw.date ? String(raw.date) : null,
    type: raw.type ?? null,
    durationSec: typeof raw.durationSec === 'number' ? raw.durationSec : null,
    tss: typeof raw.tss === 'number' ? raw.tss : null,
    // Left out when the row has none: editors read a missing description as "unknown".
    ...(raw.description !== undefined ? { description: raw.description } : {}),
    completionStatus: completionStatusOf(raw),
    hasStructure: hasStructuredWorkoutPreviewData(structuredWorkout),
    ...(chartBlocks.length >= 2 ? { structureChartBlocks: chartBlocks } : {}),
  };
}

type StepTarget = {
  value?: number;
  range?: { min?: number; max?: number; start?: number; end?: number };
  units?: string;
};

function unitsLookLikeZone(units: string | null | undefined): boolean {
  if (!units || typeof units !== 'string') return false;
  const u = units.toLowerCase().trim();
  return (
    u.includes('zone') ||
    u === 'z' ||
    /^z\d/.test(u) ||
    u.startsWith('hr_zone') ||
    u.startsWith('power_zone') ||
    u.startsWith('pace_zone')
  );
}

function targetRangeBounds(range: StepTarget['range']): { min: number | null; max: number | null } {
  if (!range) return { min: null, max: null };
  const min =
    typeof range.min === 'number'
      ? range.min
      : typeof range.start === 'number'
        ? range.start
        : null;
  const max =
    typeof range.max === 'number' ? range.max : typeof range.end === 'number' ? range.end : null;
  return { min, max };
}

function zoneLabelFromNumber(
  zoneNumber: number,
  bands: PlannedZoneBand[] | null | undefined,
): string | null {
  const n = Math.round(zoneNumber);
  if (!Number.isFinite(n) || n < 1 || n > 9) return null;
  const band = bands?.find((b) => {
    const match = /^Z\s*(\d+)\b/i.exec(b.name) || /(?:zone\s*)?(\d+)/i.exec(b.name);
    return match != null && Number(match[1]) === n;
  });
  if (band?.rangeLabel) return `Z${n} · ${band.rangeLabel}`;
  return `Z${n}`;
}

function intensityFromZoneTarget(
  target: StepTarget,
  bands: PlannedZoneBand[] | null | undefined,
): string | null {
  if (!unitsLookLikeZone(target.units)) return null;
  if (typeof target.value === 'number') {
    return zoneLabelFromNumber(target.value, bands);
  }
  const { min, max } = targetRangeBounds(target.range);
  if (min != null && max != null && min === max) {
    return zoneLabelFromNumber(min, bands);
  }
  if (min != null && max != null) {
    const lo = zoneLabelFromNumber(min, bands);
    const hi = zoneLabelFromNumber(max, bands);
    if (lo && hi) {
      // "Z2 · …" / "Z3 · …" → "Z2–Z3" when bands differ; keep first band detail if same zone.
      const loZone = /^Z(\d+)/.exec(lo)?.[1];
      const hiZone = /^Z(\d+)/.exec(hi)?.[1];
      if (loZone && hiZone && loZone !== hiZone) return `Z${loZone}–Z${hiZone}`;
      return lo;
    }
  }
  if (min != null) return zoneLabelFromNumber(min, bands);
  if (max != null) return zoneLabelFromNumber(max, bands);
  return null;
}

/** A share of a threshold with what it comes to: "80% FTP (200 W)". Needs the threshold. */
function withAbsolute(
  label: string | null,
  target: StepTarget,
  threshold: number,
  unit: (value: string) => string,
): string | null {
  const absolute =
    threshold > 0
      ? rangeLabel(target, (n) => Math.round((n > 3 ? n / 100 : n) * threshold), unit)
      : null;
  return label && absolute ? `${label} (${absolute})` : label;
}

function formatPercentFtpLabel(raw: number): string {
  const pct = raw > 0 && raw <= 3 ? Math.round(raw * 100) : Math.round(raw);
  return t('{pct}% FTP', { pct });
}

/** Range or single value where only the upper bound carries the unit ("80–90% LTHR"). */
function rangeLabel(
  target: StepTarget,
  format: (n: number) => string | number,
  withUnit: (label: string) => string,
): string | null {
  const { min, max } = targetRangeBounds(target.range);
  const lo = target.value ?? min ?? max;
  const hi = target.value ?? max ?? min;
  if (lo == null || hi == null) return null;
  const from = String(format(lo));
  const to = String(format(hi));
  return withUnit(from === to ? from : `${from}–${to}`);
}

function toPercent(value: number): number {
  return Math.round(value > 3 ? value : value * 100);
}

function intensityFromHeartRate(hr: StepTarget, refs: ChartTargetRefs): string | null {
  const units = (hr.units ?? '').toLowerCase().replace(/[\s_]/g, '');
  const { min, max } = targetRangeBounds(hr.range);
  const sample = hr.value ?? max ?? min;
  if (units === 'bpm' || (units === '' && sample != null && sample > 3)) {
    return rangeLabel(hr, Math.round, (value) => t('{value} bpm', { value }));
  }
  // The server writes a share of the maximum heart rate as "HR".
  if (units === 'hr' || units === '%hr' || units.includes('max')) {
    return withAbsolute(
      rangeLabel(hr, toPercent, (pct) => t('{pct}% max HR', { pct })),
      hr,
      refs.maxHr,
      (value) => t('{value} bpm', { value }),
    );
  }
  return withAbsolute(
    rangeLabel(hr, toPercent, (pct) => t('{pct}% LTHR', { pct })),
    hr,
    refs.lthr,
    (value) => t('{value} bpm', { value }),
  );
}

/** The server resolves pace to a speed range in m/s; older workouts carry a value and its unit. */
type PaceTarget = StepTarget & {
  kind?: string;
  zone?: number;
  rangeMps?: { min?: number; max?: number };
  sourceUnit?: string;
  unresolved?: boolean;
};

function intensityFromPace(
  pace: PaceTarget,
  bands: PlannedZoneBand[],
  paceUnit: PaceUnit,
  thresholdPace: number,
): string | null {
  const zoneLabel =
    pace.kind === 'zone' && typeof pace.zone === 'number'
      ? zoneLabelFromNumber(pace.zone, bands)
      : intensityFromZoneTarget(pace, bands);
  if (zoneLabel) return zoneLabel;
  if (pace.kind === 'freeform' || pace.unresolved) return null;

  const { min, max } = targetRangeBounds(pace.range);
  const units = pace.units || pace.sourceUnit;
  const speeds = [
    pace.rangeMps?.min ?? paceToMps(pace.value ?? min, units),
    pace.rangeMps?.max ?? paceToMps(pace.value ?? max, units),
  ].filter((mps): mps is number => typeof mps === 'number' && mps > 0);
  if (speeds.length > 0) return speedRangeLabel(speeds, paceUnit);
  const relative = /%|^(threshold_)?pace$/i.test(units ?? '');
  const label = rangeLabel(pace, relative ? toPercent : (n) => localizeDecimal(n), (value) =>
    t('Pace {value}', { value: relative ? `${value}%` : value }),
  );
  const shares = [pace.value ?? min, pace.value ?? max].filter((n) => n != null && n > 0);
  if (!label || !relative || !(thresholdPace > 0) || shares.length === 0) return label;
  const resolved = shares.map((share) => (toPercent(share!) / 100) * thresholdPace);
  return `${label} (${speedRangeLabel(resolved, paceUnit)})`;
}

/** "4:30–5:00/km" for speeds in m/s, the fastest first. */
function speedRangeLabel(speeds: number[], paceUnit: PaceUnit): string {
  const slow = mpsToPaceLabel(Math.min(...speeds), '', paceUnit);
  const fast = mpsToPaceLabel(Math.max(...speeds), '', paceUnit);
  return `${slow === fast ? fast : `${fast}–${slow}`}${paceUnitSuffix(paceUnit)}`;
}

function intensityFromStep(
  step: Record<string, unknown>,
  bands: ZoneBandsByMetric,
  paceUnit: PaceUnit,
  refs: ChartTargetRefs,
): string | null {
  const rpe = step.rpe;
  if (typeof rpe === 'number') return t('RPE {rpe}', { rpe });

  const power = step.power as StepTarget | undefined;
  if (power) {
    const zoneLabel = intensityFromZoneTarget(power, bands.power);
    if (zoneLabel) return zoneLabel;
    const withWatts = (label: string) =>
      withAbsolute(label, power, refs.ftp, (value) => t('{value} W', { value }));
    if (unitsLookLikePercentFtp(power.units)) {
      if (typeof power.value === 'number') return withWatts(formatPercentFtpLabel(power.value));
      const { min, max } = targetRangeBounds(power.range);
      if (min != null && max != null) {
        return withWatts(
          `${formatPercentFtpLabel(min).replace(' FTP', '')}–${formatPercentFtpLabel(max)}`,
        );
      }
      if (min != null) return withWatts(formatPercentFtpLabel(min));
      if (max != null) return withWatts(formatPercentFtpLabel(max));
    }
    // Bare fractional values (≤3) match chart relative-% semantics — not watts.
    if (
      typeof power.value === 'number' &&
      (!power.units || power.units === '') &&
      power.value > 0 &&
      power.value <= 3
    ) {
      return withWatts(formatPercentFtpLabel(power.value));
    }
    if (typeof power.value === 'number') return t('{value} W', { value: Math.round(power.value) });
    const { min, max } = targetRangeBounds(power.range);
    if (min != null || max != null) {
      const lo = min != null ? Math.round(min) : '?';
      const hi = max != null ? Math.round(max) : '?';
      return t('{lo}–{hi} W', { lo, hi });
    }
  }

  const hr = step.heartRate as StepTarget | undefined;
  if (hr) {
    const label = intensityFromZoneTarget(hr, bands.heartRate) ?? intensityFromHeartRate(hr, refs);
    if (label) return label;
  }

  const pace = step.pace as PaceTarget | undefined;
  if (pace) {
    const label = intensityFromPace(pace, bands.pace, paceUnit, refs.thresholdPace);
    if (label) return label;
  }

  const pct = step.intensity ?? step.percentFtp ?? step.ftpPercent;
  if (typeof pct === 'number') return `${Math.round(pct)}%`;

  return null;
}

/**
 * Cadence target label for a structured step ("90 rpm" / "85–95 rpm").
 * Cadence is a canonical editor target in coach-wattz's workout-support-matrix;
 * shown after intensity in the step meta line (CW-302).
 */
function cadenceFromStep(step: Record<string, unknown>): string | null {
  const cadence = step.cadence as StepTarget | number | undefined;
  if (cadence == null) return null;
  if (typeof cadence === 'number') {
    return Number.isFinite(cadence) && cadence > 0
      ? t('{cadence} rpm', { cadence: Math.round(cadence) })
      : null;
  }
  if (typeof cadence !== 'object') return null;
  const rawUnits = typeof cadence.units === 'string' ? cadence.units.toLowerCase().trim() : '';
  const unit = rawUnits === 'spm' ? 'spm' : 'rpm';
  if (typeof cadence.value === 'number' && cadence.value > 0) {
    return `${Math.round(cadence.value)} ${unit}`;
  }
  const { min, max } = targetRangeBounds(cadence.range);
  if (min != null && max != null) {
    if (Math.round(min) === Math.round(max)) return `${Math.round(min)} ${unit}`;
    return `${Math.round(min)}–${Math.round(max)} ${unit}`;
  }
  if (min != null) return `${Math.round(min)}+ ${unit}`;
  if (max != null) return `≤${Math.round(max)} ${unit}`;
  return null;
}

function stepDurationSec(step: Record<string, unknown>): number | null {
  const sec = step.durationSeconds ?? step.durationSec ?? step.duration;
  if (typeof sec === 'number' && sec > 0) {
    // Some payloads store duration in minutes when < 1000 and labeled oddly; prefer seconds when large.
    return sec;
  }
  return null;
}

function stepDistanceMeters(step: Record<string, unknown>): number | null {
  const meters = step.distance ?? step.distanceMeters;
  return typeof meters === 'number' && meters > 0 ? meters : null;
}

function stepName(step: Record<string, unknown>, index: number): string {
  const name = step.name ?? step.title ?? step.type ?? step.intent;
  if (typeof name === 'string' && name.trim()) return name.trim();
  return t('Step {index}', { index: index + 1 });
}

function flattenSteps(
  nodes: unknown[],
  out: PlannedStructureStep[],
  depth: number,
  bands: ZoneBandsByMetric,
  paceUnit: PaceUnit,
  refs: ChartTargetRefs,
  labelRefs: ChartTargetRefs,
  snapshot?: ZoneProfileSnapshot,
): void {
  if (depth > MAX_STEP_DEPTH) return;
  for (const node of nodes) {
    if (!node || typeof node !== 'object') continue;
    const step = primaryStep(node as Record<string, unknown>, refs);
    const nested = step.steps;
    if (Array.isArray(nested) && nested.length > 0) {
      const reps =
        typeof step.reps === 'number'
          ? step.reps
          : typeof step.repeat === 'number'
            ? step.repeat
            : null;
      if (reps != null && reps > 1) {
        out.push({
          name: `${stepName(step, out.length)} ×${reps}`,
          durationSec: null,
          intensityLabel: null,
        });
      }
      flattenSteps(nested, out, depth + 1, bands, paceUnit, refs, labelRefs, snapshot);
      continue;
    }
    const reps = Math.floor(Number(step.reps ?? step.repeat ?? step.intervals));
    if (reps > 1)
      out.push({
        name: stepName(step, out.length) + ' ×' + reps,
        durationSec: null,
        intensityLabel: null,
      });
    const intensityLabel = intensityFromStep(step, bands, paceUnit, labelRefs);
    const fromLabel = stepIntensity({ intensityLabel });
    const chartIntensity = resolveChartStepIntensity(step, refs, snapshot);
    let zoneIndex: number | null = fromLabel.zoneIndex ?? null;
    if (chartIntensity != null) {
      const power = step.power as { units?: string; value?: number } | undefined;
      const hr = step.heartRate as { units?: string; value?: number } | undefined;
      if (power && unitsLookLikeZone(power.units) && typeof power.value === 'number') {
        zoneIndex = Math.max(0, Math.round(power.value) - 1);
      } else if (hr && unitsLookLikeZone(hr.units) && typeof hr.value === 'number') {
        zoneIndex = Math.max(0, Math.round(hr.value) - 1);
      } else {
        zoneIndex = zoneIndexFromIntensity(chartIntensity);
      }
    }
    out.push({
      name: stepName(step, out.length),
      durationSec: stepDurationSec(step),
      distanceMeters: stepDistanceMeters(step),
      intensityLabel,
      cadenceLabel: cadenceFromStep(step),
      zoneIndex,
    });
    if (Number(step.restSeconds) > 0)
      out.push({ name: t('Rest'), durationSec: Number(step.restSeconds), intensityLabel: null });
  }
}

function summarizeSetRowField(
  setRows: Record<string, unknown>[],
  field: 'value' | 'loadValue',
): string | null {
  const values = setRows
    .map((row) => {
      const raw = row[field];
      return typeof raw === 'string' ? raw.trim() : raw != null ? String(raw).trim() : '';
    })
    .filter(Boolean);
  if (values.length === 0) return null;
  const unique = [...new Set(values)];
  return unique.length === 1 ? unique[0]! : unique.join(', ');
}

function formatRestLabel(rest: string): string {
  const trimmed = rest.trim();
  if (!trimmed) return '';
  return /rest/i.test(trimmed) ? trimmed : t('{duration} rest', { duration: trimmed });
}

/**
 * Compact strength prescription from setRows / legacy exercise fields.
 * Example: `3×5 · 80kg · 90s rest`
 */
export function strengthPrescriptionLabel(exercise: Record<string, unknown>): string | null {
  const setRows = Array.isArray(exercise.setRows)
    ? (exercise.setRows.filter((row) => row && typeof row === 'object') as Record<
        string,
        unknown
      >[])
    : [];
  const setsFromRows = setRows.length;
  const setsFromField = typeof exercise.sets === 'number' && exercise.sets > 0 ? exercise.sets : 0;
  const sets = setsFromRows || setsFromField;

  const prescriptionMode =
    typeof exercise.prescriptionMode === 'string' ? exercise.prescriptionMode : null;
  const valueSummary =
    summarizeSetRowField(setRows, 'value') ??
    (typeof exercise.reps === 'string' && exercise.reps.trim()
      ? exercise.reps.trim()
      : typeof exercise.reps === 'number'
        ? String(exercise.reps)
        : typeof exercise.value === 'string' && exercise.value.trim()
          ? exercise.value.trim()
          : typeof exercise.duration === 'number' && exercise.duration > 0
            ? String(exercise.duration)
            : null);
  const loadSummary =
    summarizeSetRowField(setRows, 'loadValue') ??
    (typeof exercise.weight === 'string' && exercise.weight.trim() ? exercise.weight.trim() : null);

  const restOverride = setRows.find((row) => {
    const rest = row.restOverride;
    return typeof rest === 'string' && rest.trim();
  })?.restOverride;
  const restRaw =
    (typeof exercise.defaultRest === 'string' && exercise.defaultRest.trim()
      ? exercise.defaultRest.trim()
      : null) ??
    (typeof restOverride === 'string' && restOverride.trim() ? restOverride.trim() : null) ??
    (typeof exercise.rest === 'string' && exercise.rest.trim() ? exercise.rest.trim() : null);

  const parts: string[] = [];

  if (prescriptionMode === 'duration' && valueSummary) {
    const durationLabel = /^\d+$/.test(valueSummary)
      ? t('{seconds}s', { seconds: valueSummary })
      : valueSummary;
    parts.push(sets > 0 ? `${sets}×${durationLabel}` : durationLabel);
  } else if (valueSummary) {
    const reps =
      prescriptionMode === 'reps_per_side' && !/\/side$/i.test(valueSummary)
        ? `${valueSummary}/side`
        : valueSummary;
    parts.push(sets > 0 ? `${sets}×${reps}` : reps);
  } else if (sets > 0) {
    parts.push(tn(sets, '{count} set', '{count} sets'));
  }

  if (loadSummary) parts.push(loadSummary);
  if (restRaw) {
    const restLabel = formatRestLabel(restRaw);
    if (restLabel) parts.push(restLabel);
  }

  return parts.length > 0 ? parts.join(' · ') : null;
}

function strengthDurationSec(exercise: Record<string, unknown>): number | null {
  const mode = typeof exercise.prescriptionMode === 'string' ? exercise.prescriptionMode : null;
  if (mode !== 'duration') return null;

  const setRows = Array.isArray(exercise.setRows)
    ? (exercise.setRows.filter((row) => row && typeof row === 'object') as Record<
        string,
        unknown
      >[])
    : [];
  const valueSummary = summarizeSetRowField(setRows, 'value');
  if (valueSummary && /^\d+$/.test(valueSummary)) {
    const sec = Number(valueSummary);
    return sec > 0 ? sec : null;
  }
  if (typeof exercise.duration === 'number' && exercise.duration > 0) {
    return exercise.duration;
  }
  return null;
}

function strengthBlockTitle(block: Record<string, unknown>): string | null {
  if (typeof block.title === 'string' && block.title.trim()) return block.title.trim();
  const type = typeof block.type === 'string' ? block.type : null;
  if (type === 'warmup') return t('Warm-up');
  if (type === 'cooldown') return t('Cool-down');
  return null;
}

function mapStrengthExercise(
  exercise: Record<string, unknown>,
  index: number,
): PlannedStructureStep {
  return {
    name: stepName(exercise, index),
    durationSec: strengthDurationSec(exercise),
    intensityLabel: strengthPrescriptionLabel(exercise),
  };
}

function flattenStrengthBlocks(blocks: unknown[]): PlannedStructureStep[] {
  const out: PlannedStructureStep[] = [];
  for (const node of blocks) {
    if (!node || typeof node !== 'object') continue;
    const block = node as Record<string, unknown>;
    const title = strengthBlockTitle(block);
    const steps = Array.isArray(block.steps) ? block.steps : [];
    if (title) {
      out.push({ name: title, durationSec: null, intensityLabel: null, isSection: true });
    }
    for (const stepNode of steps) {
      if (!stepNode || typeof stepNode !== 'object') continue;
      out.push(mapStrengthExercise(stepNode as Record<string, unknown>, out.length));
    }
  }
  return out;
}

function flattenStrengthExercises(exercises: unknown[]): PlannedStructureStep[] {
  const out: PlannedStructureStep[] = [];
  for (const node of exercises) {
    if (!node || typeof node !== 'object') continue;
    out.push(mapStrengthExercise(node as Record<string, unknown>, out.length));
  }
  return out;
}

export type MappedPlannedStructure = {
  steps: PlannedStructureStep[];
  isStrength: boolean;
};

/**
 * Compact structure summary from `structuredWorkout`.
 * Prefers strength `blocks`, then legacy `exercises`, then endurance `steps`/`intervals`.
 * Returns empty steps when absent — never invents structure.
 */
export function mapPlannedStructure(
  structuredWorkout: unknown,
  refs: ChartTargetRefs = emptyChartRefs(),
  paceUnit: PaceUnit = 'per-km',
  /** Thresholds for the watts, bpm and paces in the labels, when they aren't the ones of the chart. */
  labelRefs: ChartTargetRefs = refs,
): MappedPlannedStructure {
  if (!structuredWorkout || typeof structuredWorkout !== 'object') {
    return { steps: [], isStrength: false };
  }
  const root = structuredWorkout as {
    blocks?: unknown[];
    exercises?: unknown[];
    steps?: unknown[];
    intervals?: unknown[];
    zoneProfileSnapshot?: unknown;
  };

  if (Array.isArray(root.blocks) && root.blocks.length > 0) {
    return { steps: flattenStrengthBlocks(root.blocks), isStrength: true };
  }
  if (Array.isArray(root.exercises) && root.exercises.length > 0) {
    return { steps: flattenStrengthExercises(root.exercises), isStrength: true };
  }

  const bands = mapAllZoneBands(structuredWorkout, paceUnit);
  const snapshot =
    root.zoneProfileSnapshot && typeof root.zoneProfileSnapshot === 'object'
      ? (root.zoneProfileSnapshot as ZoneProfileSnapshot)
      : undefined;
  const out: PlannedStructureStep[] = [];
  if (Array.isArray(root.steps) && root.steps.length > 0) {
    flattenSteps(root.steps, out, 0, bands, paceUnit, refs, labelRefs, snapshot);
  } else if (Array.isArray(root.intervals) && root.intervals.length > 0) {
    flattenSteps(root.intervals, out, 0, bands, paceUnit, refs, labelRefs, snapshot);
  }
  return { steps: out, isStrength: false };
}

function mapLinkedCompleted(raw: PlannedDetailApi): PlannedDetail['linkedCompleted'] {
  const list = Array.isArray(raw.completedWorkouts) ? raw.completedWorkouts : [];
  const first = list.find((row) => row && typeof row.id === 'string' && row.id.trim());
  if (!first) return null;
  return {
    id: first.id,
    title: first.title?.trim() || t('Completed activity'),
    date: first.date ? String(first.date) : null,
    type: first.type ?? null,
  };
}

export function mapPlannedDetail(
  raw: PlannedDetailApi,
  refs: ChartTargetRefs = emptyChartRefs(),
): PlannedDetail {
  const completionStatus = completionStatusOf(raw);
  const terminal =
    completionStatus === 'COMPLETED' ||
    completionStatus === 'SKIPPED' ||
    completionStatus === 'MISSED';
  const generation = raw.lastGenerationSettingsSnapshot ?? raw.createdFromSettingsSnapshot;
  const stored = { ...generation?.thresholds };
  if (!terminal && generation?.profile && !cycling(raw.type ?? '') && !ownsFtp(generation.profile))
    delete stored.ftp;
  for (const key of Object.keys(stored) as (keyof typeof stored)[]) {
    if (!stored[key]) delete stored[key];
  }
  const thresholds = terminal
    ? refsFromSnapshot(raw.structuredWorkout)
    : (raw.exportThresholds ?? refs);
  refs = {
    ...refsFromAthlete(
      terminal || !raw.exportThresholds ? { ...thresholds, ...stored } : thresholds,
    ),
    sport: raw.type,
  };
  const base = mapPlannedListItem(raw, refs);
  const structureSource = raw.structuredWorkout ?? null;
  const structure = mapPlannedStructure(structureSource, refs);
  const structureChartBlocks = structure.isStrength
    ? []
    : buildStructureChartBlocks(structureSource, refs);
  return {
    ...base,
    storedThresholds: stored,
    description: typeof raw.description === 'string' ? raw.description : null,
    structureSteps: structure.steps,
    structureIsStrength: structure.isStrength,
    structureChartBlocks,
    structureSource,
    exportThresholds: raw.exportThresholds,
    workIntensityLabel: formatIntensityFactor(raw.workIntensity),
    completionLabel: mapCompletionLabel(completionStatus),
    completionStatus,
    syncLabel: mapSyncLabel(raw.syncStatus),
    coachInstructions: mapCoachInstructions(raw.structuredWorkout),
    zoneSummary: mapZoneSummary(raw.structuredWorkout),
    fuelingStrategy:
      typeof raw.fuelingStrategy === 'string' && raw.fuelingStrategy.trim()
        ? raw.fuelingStrategy.trim()
        : null,
    linkedCompleted: mapLinkedCompleted(raw),
    complianceActionable: !terminal,
  };
}

export function workoutWebPath(id: string): string {
  return `/workouts/${id}`;
}

export function plannedWorkoutWebPath(id: string): string {
  return `/workouts/planned/${id}`;
}

export function absoluteInstanceUrl(instanceUrl: string, path: string): string {
  const base = instanceUrl.replace(/\/$/, '');
  const normalized = path.startsWith('/') ? path : `/${path}`;
  return `${base}${normalized}`;
}
