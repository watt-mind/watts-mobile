import { describe, expect, it } from 'vitest';

import {
  MAX_HR_SAMPLES,
  mergeWorkoutStreams,
  summarizeHeartRate,
  summarizePower,
} from '../readers/workoutStreams';

const base = Date.UTC(2026, 6, 20, 8, 0, 0);

describe('summarizeHeartRate', () => {
  it('returns empty for no usable samples', () => {
    expect(summarizeHeartRate([])).toEqual({});
    expect(summarizeHeartRate([{ t: base, bpm: 0 }])).toEqual({});
    expect(summarizeHeartRate([{ t: base, bpm: 500 }])).toEqual({});
    expect(summarizeHeartRate([{ t: NaN, bpm: 120 }])).toEqual({});
  });

  it('computes avg and max and sorts by time', () => {
    const res = summarizeHeartRate([
      { t: base + 2000, bpm: 150 },
      { t: base, bpm: 120 },
      { t: base + 1000, bpm: 130 },
    ]);
    expect(res.avg).toBe(133);
    expect(res.max).toBe(150);
    expect(res.samples).toHaveLength(3);
    expect(res.samples![0]!.bpm).toBe(120);
    expect(res.samples![2]!.bpm).toBe(150);
  });

  it('downsamples to the cap while keeping the final point', () => {
    const raw = Array.from({ length: MAX_HR_SAMPLES * 3 }, (_, i) => ({
      t: base + i * 1000,
      bpm: 100 + (i % 50),
    }));
    const res = summarizeHeartRate(raw);
    expect(res.samples!.length).toBeLessThanOrEqual(MAX_HR_SAMPLES + 1);
    expect(res.samples![res.samples!.length - 1]!.t).toBe(
      new Date(raw[raw.length - 1]!.t).toISOString(),
    );
    // Average/max come from the full (undownsampled) set.
    expect(res.max).toBe(149);
  });
});

describe('summarizePower', () => {
  it('averages watts from the full stream', () => {
    const res = summarizePower([
      { t: base, watts: 200 },
      { t: base + 1000, watts: 220 },
    ]);
    expect(res.avg).toBe(210);
    expect(res.samples).toHaveLength(2);
  });
});

describe('mergeWorkoutStreams', () => {
  it('merges HR and power onto one timeline', () => {
    const t0 = new Date(base).toISOString();
    const t1 = new Date(base + 1000).toISOString();
    const merged = mergeWorkoutStreams({
      heartRate: [{ t: t0, bpm: 140 }],
      power: [
        { t: t0, watts: 200 },
        { t: t1, watts: 210 },
      ],
    });
    expect(merged).toHaveLength(2);
    expect(merged[0]).toMatchObject({ bpm: 140, watts: 200 });
    expect(merged[1]).toMatchObject({ bpm: 140, watts: 210 });
  });

  it('aligns every available stream and derives route distance', () => {
    const merged = mergeWorkoutStreams({
      heartRate: [{ t: new Date(base).toISOString(), bpm: 140 }],
      power: [{ t: new Date(base + 1000).toISOString(), watts: 210 }],
      cadence: [{ t: new Date(base + 2000).toISOString(), rpm: 88 }],
      speed: [{ t: new Date(base + 3000).toISOString(), mps: 4 }],
      route: [
        {
          t: new Date(base).toISOString(),
          lat: 47.4979,
          lon: 19.0402,
          altitudeMeters: 104,
        },
        {
          t: new Date(base + 3000).toISOString(),
          lat: 47.4989,
          lon: 19.0402,
          altitudeMeters: 107,
        },
      ],
    });

    expect(merged).toHaveLength(4);
    for (const point of merged) {
      expect(point).toEqual(
        expect.objectContaining({
          bpm: 140,
          watts: 210,
          rpm: 88,
          mps: 4,
        }),
      );
      expect(point.altitudeMeters).toBeTypeOf('number');
      expect(point.distanceMeters).toBeTypeOf('number');
    }
    expect(merged[0]!.distanceMeters).toBe(0);
    expect(merged.at(-1)!.distanceMeters).toBeGreaterThan(100);
  });
});

describe('sensors that stop or report rarely', () => {
  const at = (sec: number) => new Date(base + sec * 1000).toISOString();
  const every = (step: number, count: number) => Array.from({ length: count }, (_, i) => i * step);

  it('gives no reading long after a sensor was lost', () => {
    const merged = mergeWorkoutStreams({
      heartRate: every(1, 1201).map((s) => ({ t: at(s), bpm: 140 })),
      power: every(1, 61).map((s) => ({ t: at(s), watts: 280 })),
      cadence: every(1, 61).map((s) => ({ t: at(s), rpm: 90 })),
      speed: every(1, 61).map((s) => ({ t: at(s), mps: 8 })),
    });
    const byTime = new Map(merged.map((point) => [(point.t - base) / 1000, point]));
    expect(byTime.get(60)).toMatchObject({ watts: 280, rpm: 90, mps: 8 });
    expect(merged.at(-1)).toMatchObject({ bpm: 140 });
    expect(merged.at(-1)).not.toMatchObject({ watts: expect.anything() });
    expect(merged.at(-1)).not.toMatchObject({ rpm: expect.anything() });
    expect(merged.at(-1)).not.toMatchObject({ mps: expect.anything() });
  });

  it('does not fill a dropout between two readings', () => {
    const merged = mergeWorkoutStreams({
      heartRate: every(5, 721).map((s) => ({ t: at(s), bpm: 140 })),
      power: [60, 3540].map((s) => ({ t: at(s), watts: 280 })),
      cadence: [60, 3540].map((s) => ({ t: at(s), rpm: 90 })),
      speed: [60, 3540].map((s) => ({ t: at(s), mps: 8 })),
    });
    const middle = merged.find((point) => point.t === base + 1800_000)!;
    expect(middle).toMatchObject({ bpm: 140, watts: undefined, rpm: undefined, mps: undefined });
    expect(merged.filter((point) => point.watts != null).length).toBeLessThan(60);
  });

  it.each([300, 720])('keeps a heart rate taken every %i s', (step) => {
    const merged = mergeWorkoutStreams({
      heartRate: every(step, 6).map((s) => ({ t: at(s), bpm: 120 })),
      power: every(10, (step * 5) / 10).map((s) => ({ t: at(s), watts: 200 })),
    });
    expect(merged.every((point) => point.bpm === 120)).toBe(true);
  });
});

describe('distance from speed', () => {
  const at = (sec: number) => new Date(base + sec * 1000).toISOString();
  const speed = (secs: number[]) => secs.map((s) => ({ t: at(s), mps: 5 }));

  it('counts the time between samples when other streams are denser', () => {
    const merged = mergeWorkoutStreams({
      heartRate: Array.from({ length: 121 }, (_, s) => ({ t: at(s), bpm: 140 })),
      speed: speed([0, 60, 120]),
    });
    expect(merged.at(-1)?.distanceMeters).toBeCloseTo(600, 0);
  });

  it.each([0, 100, 60_000])('leaves an unexplained gap out with %i ms of pause', (pausedMs) => {
    const merged = mergeWorkoutStreams({ speed: speed([0, 50, 100, 700, 750]), pausedMs });
    expect(merged.at(-1)?.distanceMeters).toBeCloseTo(150 * 5, 0);
  });

  it('has none without two samples close enough together', () => {
    const merged = mergeWorkoutStreams({ speed: speed([0, 900, 1800]) });
    expect(merged.every((point) => point.distanceMeters === undefined)).toBe(true);
  });

  it('has none when the samples cover only a part of the workout', () => {
    const samples = speed(Array.from({ length: 61 }, (_, s) => s));
    const distance = (durationMs: number) =>
      mergeWorkoutStreams({ speed: samples, durationMs }).at(-1)?.distanceMeters;
    expect(distance(3600_000)).toBeUndefined();
    expect(distance(65_000)).toBeCloseTo(300, 0);
  });

  it('is zero for an athlete who stood still', () => {
    const merged = mergeWorkoutStreams({ speed: [0, 60].map((s) => ({ t: at(s), mps: 0 })) });
    expect(merged.at(-1)?.distanceMeters).toBe(0);
  });

  it('leaves a pause out', () => {
    const merged = mergeWorkoutStreams({
      speed: speed([0, 50, 100, 700, 750]),
      pausedMs: 590_000,
    });
    expect(merged.at(-1)?.distanceMeters).toBeCloseTo(160 * 5, 0);
  });
});
