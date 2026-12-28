import { describe, expect, it } from 'vitest';

import { calculateTrend } from '@/src/features/profile/trend';
import {
  priorWellnessHistory,
  wellnessTrendWindow,
} from '@/src/features/profile/wellnessTrendWindow';
import { CRITICAL_TIME_ZONES, TZ_AUCKLAND, withTimeZone } from '@/src/test/timezone';

/** Latest-day HRV against the prior 7 days, as the dashboard computes it. */
function hrvTrendPercent(rows: { date: string; hrv: number }[], latestDateKey: string) {
  const prior = priorWellnessHistory(rows, latestDateKey);
  return calculateTrend(
    rows.find((r) => r.date === latestDateKey)?.hrv ?? null,
    prior.map((r) => r.hrv),
  );
}

describe('wellnessTrendWindow (CW-492)', () => {
  it('cuts the range at UTC midnights of the 7 days before, in every zone', () => {
    for (const tz of CRITICAL_TIME_ZONES) {
      withTimeZone(tz, () => {
        expect(wellnessTrendWindow('2026-08-11')).toEqual({
          latestDateKey: '2026-08-11',
          startDateStr: '2026-08-04T00:00:00.000Z',
          endDateStr: '2026-08-11T23:59:59.999Z',
        });
        // Over a clock change and over a year boundary.
        expect(wellnessTrendWindow('2026-03-09').startDateStr).toBe('2026-03-02T00:00:00.000Z');
        expect(wellnessTrendWindow('2026-01-03').startDateStr).toBe('2025-12-27T00:00:00.000Z');
      });
    }
  });
});

describe('priorWellnessHistory (CW-492)', () => {
  const rows = [
    { date: '2026-08-04', hrv: 60 },
    { date: '2026-08-05', hrv: 60 },
    { date: '2026-08-06', hrv: 60 },
    { date: '2026-08-07', hrv: 60 },
    { date: '2026-08-08', hrv: 60 },
    { date: '2026-08-09', hrv: 60 },
    { date: '2026-08-10', hrv: 60 },
    { date: '2026-08-11', hrv: 40 },
  ];

  it('excludes today (not yesterday) from the baseline at UTC+12', () => {
    withTimeZone(TZ_AUCKLAND, () => {
      const { latestDateKey } = wellnessTrendWindow('2026-08-11');
      const prior = priorWellnessHistory(rows, latestDateKey);
      expect(prior.map((r) => r.date)).toEqual([
        '2026-08-04',
        '2026-08-05',
        '2026-08-06',
        '2026-08-07',
        '2026-08-08',
        '2026-08-09',
        '2026-08-10',
      ]);
      // HRV 40 against a true 7-day mean of 60 is -33%, not the -30% you get
      // when today's own 40 is folded into an 8-value mean of 57.5.
      expect(hrvTrendPercent(rows, latestDateKey)).toBe(-33);
    });
  });

  it('normalizes full timestamps so the latest day still matches', () => {
    const timestamped = rows.map((r) => ({ ...r, date: `${r.date}T00:00:00.000Z` }));
    const prior = priorWellnessHistory(timestamped, '2026-08-11');
    expect(prior).toHaveLength(7);
    expect(prior.every((r) => !r.date.startsWith('2026-08-11'))).toBe(true);
  });

  it('is stable in every critical zone', () => {
    for (const tz of CRITICAL_TIME_ZONES) {
      withTimeZone(tz, () => {
        const { latestDateKey } = wellnessTrendWindow('2026-08-11');
        expect(latestDateKey).toBe('2026-08-11');
        expect(priorWellnessHistory(rows, latestDateKey)).toHaveLength(7);
      });
    }
  });
});

it('excludes the sleep reading itself and later HRV-only days', () => {
  expect(
    priorWellnessHistory(
      ['01', '02', '03'].map((day) => ({ date: '2026-03-' + day })),
      '2026-03-02',
    ),
  ).toEqual([{ date: '2026-03-01' }]);
});
