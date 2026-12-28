import { describe, expect, it } from 'vitest';

import { heuristicCoachNote, mapWellnessOverview } from '../mapWellnessOverview';

describe('mapWellnessOverview', () => {
  it('maps metrics, 7-day bars, and AI coach note', () => {
    const overview = mapWellnessOverview({
      id: 'w1',
      date: '2026-07-18',
      hrv: 55,
      sleepHours: 7.2,
      restingHr: 48,
      recoveryScore: 70,
      readiness: 8,
      weight: 72.5,
      stress: 3,
      mood: 7,
      aiAnalysisJson: {
        executive_summary: 'Solid recovery day.',
      },
      trends: {
        hrv: {
          value: 55,
          history: [
            { date: '2026-07-12', value: 50 },
            { date: '2026-07-13', value: 52 },
            { date: '2026-07-14', value: 51 },
            { date: '2026-07-15', value: 53 },
            { date: '2026-07-16', value: 54 },
            { date: '2026-07-17', value: 49 },
            { date: '2026-07-18', value: 55 },
          ],
        },
        sleepHours: {
          value: 7.2,
          history: [
            { date: '2026-07-12', value: 7 },
            { date: '2026-07-18', value: 7.2 },
          ],
        },
        restingHr: {
          value: 48,
          history: [
            { date: '2026-07-17', value: 50 },
            { date: '2026-07-18', value: 48 },
          ],
        },
        recoveryScore: {
          value: 70,
          history: [
            { date: '2026-07-17', value: 60 },
            { date: '2026-07-18', value: 70 },
          ],
        },
      },
    });

    expect(overview).not.toBeNull();
    expect(overview!.date).toBe('2026-07-18');
    expect(overview!.coachNote).toBe('Solid recovery day.');
    expect(overview!.metrics.map((m) => m.key)).toEqual(
      expect.arrayContaining(['hrv', 'sleep', 'restingHr', 'recoveryScore', 'readiness']),
    );
    expect(overview!.barSeries.map((s) => s.key)).toEqual(
      expect.arrayContaining(['sleep', 'hrv', 'restingHr', 'recoveryScore']),
    );
    const hrv = overview!.metrics.find((m) => m.key === 'hrv');
    expect(hrv?.trendPercent).not.toBeNull();
  });

  it('omits null metrics and returns null for empty payload', () => {
    expect(mapWellnessOverview(null)).toBeNull();
    const overview = mapWellnessOverview({
      date: '2026-07-18',
      hrv: 40,
      trends: {},
    });
    expect(overview!.metrics.map((m) => m.key)).toEqual(['hrv']);
    expect(overview!.barSeries).toEqual([]);
  });

  it('omits implausible sleep and resting HR', () => {
    const overview = mapWellnessOverview({
      date: '2026-07-18',
      hrv: 40,
      sleepHours: 0.2,
      restingHr: 8,
      trends: {},
    });
    expect(overview!.metrics.map((m) => m.key)).toEqual(['hrv']);
  });
});

describe('weight units (CW-490)', () => {
  const payload = {
    date: '2026-07-18',
    hrv: 40,
    // The API always stores kilograms; 74.8 kg is the 165 lb the athlete typed.
    weight: 74.8,
    trends: {},
  };

  it('labels kilograms and leaves the value alone for a metric athlete', () => {
    const overview = mapWellnessOverview(payload, { weightUnits: 'Kilograms' });
    const weight = overview!.metrics.find((m) => m.key === 'weight')!;
    expect(weight.value).toBe(74.8);
    expect(weight.unit).toBe('kg');
  });

  it('converts to pounds and labels lbs for a Pounds athlete', () => {
    const overview = mapWellnessOverview(payload, { weightUnits: 'Pounds' });
    const weight = overview!.metrics.find((m) => m.key === 'weight')!;
    expect(weight.value).toBe(164.9);
    expect(weight.unit).toBe('lbs');
  });

  it('never emits a bare unitless weight (the CW-490 regression)', () => {
    for (const weightUnits of ['Kilograms', 'Pounds'] as const) {
      const weight = mapWellnessOverview(payload, { weightUnits })!.metrics.find(
        (m) => m.key === 'weight',
      )!;
      expect(weight.unit).not.toBe('');
    }
  });

  it('defaults to kilograms when no preference is supplied', () => {
    const weight = mapWellnessOverview(payload)!.metrics.find((m) => m.key === 'weight')!;
    expect(weight.value).toBe(74.8);
    expect(weight.unit).toBe('kg');
  });

  it('still drops an implausible weight before converting', () => {
    const overview = mapWellnessOverview(
      { date: '2026-07-18', hrv: 40, weight: 74.8, previousWeight: 100, trends: {} },
      { weightUnits: 'Pounds' },
    );
    expect(overview!.metrics.map((m) => m.key)).toEqual(['hrv']);
  });
});

describe('heuristicCoachNote', () => {
  it('returns high-recovery guidance', () => {
    expect(
      heuristicCoachNote({
        recoveryScore: 80,
        hrv: null,
        sleepHours: null,
        restingHr: null,
        restingHrTrendPercent: null,
      }),
    ).toMatch(/well recovered/i);
  });
});

describe('seven-day bars', () => {
  it('keeps a slot for each day without data and ends at the shown day', () => {
    const overview = mapWellnessOverview({
      date: '2026-07-18',
      trends: {
        hrv: {
          value: 55,
          history: [
            { date: '2026-07-02', value: 40 },
            { date: '2026-07-13', value: 52 },
            { date: '2026-07-17', value: 49 },
          ],
        },
      },
    });
    const points = overview!.barSeries.find((s) => s.key === 'hrv')!.points;
    expect(points.map((p) => p.value)).toEqual([null, 52, null, null, null, 49, null]);
    expect(points[0]!.date).toBe('2026-07-12');
  });
});

it('uses the recovery band before other readings', () => {
  const note = (recoveryScore: number | null) =>
    heuristicCoachNote({
      recoveryScore,
      hrv: 65,
      sleepHours: 8,
      restingHr: null,
      restingHrTrendPercent: null,
    });
  expect(note(10)).toContain('needs recovery');
  expect(note(34)).toContain('Moderate');
  expect(note(null)).toContain('challenging');
});
it('uses the server readiness percentage even for low values', () => {
  for (const value of [80, 8, 0]) {
    const result = mapWellnessOverview({
      date: '2026-03-10',
      readiness: 8,
      trends: { readiness: { value } },
    });
    expect(result?.metrics.find((m) => m.key === 'readiness')).toMatchObject({ value, unit: '%' });
  }
});
it('compares HRV to prior readings within the displayed week', () => {
  const history = [
    { date: '2026-03-03', value: 10 },
    { date: '2026-03-04', value: 60 },
  ];
  const result = mapWellnessOverview({ date: '2026-03-10', hrv: 50, trends: { hrv: { history } } });
  expect(result?.metrics.find((m) => m.key === 'hrv')?.trendPercent).toBe(-17);
});

it('uses the last readiness writer if an older response has no normalized value', () => {
  const reading = (source: string, readinessScale?: string) =>
    mapWellnessOverview({
      date: '2026-03-10',
      readiness: 8,
      readinessScale,
      lastSource: 'garmin',
      history: [
        { source, changes: { readiness: { to: 8 } } },
        { source: 'garmin', changes: { hrv: { to: 42 } } },
      ],
    })?.metrics.find((m) => m.key === 'readiness');
  expect(reading('manual_edit')).toMatchObject({ value: 8, unit: '%' });
  expect(reading('oura', 'HRV4TRAINING')).toMatchObject({ value: 8, unit: '/10' });
});
