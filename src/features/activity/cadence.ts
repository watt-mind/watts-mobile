import { t } from '@/src/i18n';

import type { WorkoutSummaryApi } from './types';

export type CadenceKind = 'walk' | 'run' | 'stroke' | 'rpm';

export function cadenceKind(type?: string | null): CadenceKind {
  const sport = type ?? '';
  if (/swim|row/i.test(sport)) return 'stroke';
  if (
    /motor|horse|wheelchair|triathlon|duathlon|aquathlon|aquabike|multi-?sport|ride|bik|cycl|mtb|gravel/i.test(
      sport,
    )
  )
    return 'rpm';
  if (/run/i.test(sport)) return 'run';
  if (/walk|hik/i.test(sport)) return 'walk';
  return /treadmill/i.test(sport) ? 'run' : 'rpm';
}

export function cadenceLabel(kind: CadenceKind, value: number) {
  const cadence = Math.round(value);
  if (kind === 'stroke') return t('{cadence} strokes/min', { cadence });
  if (kind === 'rpm') return t('{rpm} rpm', { rpm: cadence });
  return t('{cadence} spm', { cadence });
}

export function formatCadence({
  averageCadence: average,
  maxCadence,
  source,
  type,
}: WorkoutSummaryApi): string | null {
  if (average == null || !Number.isFinite(average) || average <= 0) return null;
  const kind = cadenceKind(type);
  if (kind !== 'walk' && kind !== 'run') return cadenceLabel(kind, average);
  // Some providers count only one foot. A high peak rules out that convention.
  const walking = kind === 'walk';
  const threshold = walking ? (source === 'garmin' ? 0 : 80) : source === 'garmin' ? 100 : 120;
  const perFoot = average < threshold && (maxCadence ?? 0) < (walking ? 90 : 140);
  return cadenceLabel(kind, average * (perFoot ? 2 : 1));
}

// FIT samples can count one leg even if the summary counts both. Use the whole stream before
// removing points without elevation or averaging a particular climb.
export function streamCadenceScales(samples?: number[] | null) {
  let moving = 0,
    belowWalk = 0,
    belowRun = 0;
  if (Array.isArray(samples))
    for (const sample of samples) {
      if (!Number.isFinite(sample) || sample <= 0) continue;
      moving++;
      if (sample < 80) belowWalk++;
      if (sample < 120) belowRun++;
    }
  const scale = (below: number) => (moving > 0 && below * 100 >= moving * 95 ? 2 : 1);
  return { walk: scale(belowWalk), run: scale(belowRun) };
}
