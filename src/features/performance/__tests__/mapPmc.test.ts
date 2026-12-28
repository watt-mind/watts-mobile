import { afterEach, describe, expect, it } from 'vitest';

import { activateLocale } from '@/src/i18n';

import {
  calculateLoadTrend,
  formStatusTextClass,
  formatTsb,
  mapPmcChartSeries,
  mapPmcPayload,
  mapPmcTrends,
  roundLoad,
} from '../mapPmc';

describe('mapPmcPayload', () => {
  it('maps summary and series', () => {
    const payload = mapPmcPayload({
      data: [
        { date: '2026-07-01T00:00:00.000Z', ctl: 40, atl: 30, tsb: 10, tss: 80 },
        { date: '2026-07-02T00:00:00.000Z', ctl: 41, atl: 32, tsb: 9, tss: 70 },
      ],
      summary: {
        currentCTL: 41.2,
        currentATL: 32.4,
        currentTSB: 8.8,
        avgTSS: 75,
        formStatus: 'Maintenance',
        formColor: 'yellow',
        formDescription: 'Neutral zone',
        lastUpdated: '2026-07-02T00:00:00.000Z',
      },
    });

    expect(payload.summary.formStatus).toBe('Maintenance');
    expect(payload.data).toHaveLength(2);
    expect(payload.data[0]?.date).toBe('2026-07-01');
    expect(roundLoad(payload.summary.currentCTL)).toBe(41);

    const chart = mapPmcChartSeries(payload.data);
    expect(chart.series.map((s) => s.key)).toEqual(['ctl', 'atl', 'tsb']);
    expect(chart.series[0]?.points).toHaveLength(2);
  });
});

describe('form status from the server', () => {
  afterEach(() => activateLocale('en', 'en-US'));

  it('shows in the reader’s language', () => {
    activateLocale('de', 'de-DE');
    const { summary } = mapPmcPayload({
      summary: {
        formStatus: 'Productive',
        formDescription: 'Optimal training zone; building fitness',
      },
    });
    expect(summary.formStatus).toBe('Produktiv');
    expect(summary.formDescription).toBe('Optimaler Trainingsbereich; Fitness steigt');
  });

  it('keeps a status it does not know', () => {
    activateLocale('de', 'de-DE');
    expect(mapPmcPayload({ summary: { formStatus: 'New status' } }).summary.formStatus).toBe(
      'New status',
    );
  });
});

describe('formStatusTextClass', () => {
  it('maps known colors to theme tokens', () => {
    expect(formStatusTextClass('green')).toBe('text-success');
    expect(formStatusTextClass('yellow')).toBe('text-text-muted');
    expect(formStatusTextClass('blue')).toBe('text-recovery');
    expect(formStatusTextClass('orange')).toBe('text-modify');
    expect(formStatusTextClass('red')).toBe('text-danger');
  });

  it('falls back to muted for unknown colors', () => {
    expect(formStatusTextClass('chartreuse')).toBe('text-text-muted');
  });
});

describe('calculateLoadTrend / mapPmcTrends', () => {
  it('matches web-style percent vs prior average', () => {
    // current 5 vs mean of [5.4] ≈ -7% → round to -7; use clearer numbers
    expect(calculateLoadTrend(5, [5.43])).toEqual({ value: -8, unit: '%' });
    expect(calculateLoadTrend(3, [4.23])).toEqual({ value: -29, unit: '%' });
    expect(calculateLoadTrend(3, [2.325])).toEqual({ value: 29, unit: '%' });
  });

  it('maps trends from PMC series tip window', () => {
    const payload = mapPmcPayload({
      data: [
        { date: '2026-07-01', ctl: 10, atl: 8, tsb: 2, tss: 50 },
        { date: '2026-07-02', ctl: 10, atl: 8, tsb: 2, tss: 50 },
        { date: '2026-07-03', ctl: 10, atl: 8, tsb: 2, tss: 50 },
        { date: '2026-07-04', ctl: 10, atl: 8, tsb: 2, tss: 50 },
        { date: '2026-07-05', ctl: 10, atl: 8, tsb: 2, tss: 50 },
        { date: '2026-07-06', ctl: 10, atl: 8, tsb: 2, tss: 50 },
        { date: '2026-07-07', ctl: 10, atl: 8, tsb: 2, tss: 50 },
        { date: '2026-07-08', ctl: 10, atl: 8, tsb: 2, tss: 50 },
        { date: '2026-07-09', ctl: 5, atl: 3, tsb: 3, tss: 40 },
      ],
      summary: {
        currentCTL: 5,
        currentATL: 3,
        currentTSB: 3,
        formStatus: 'Fresh',
        formColor: 'green',
        formDescription: '',
        lastUpdated: null,
      },
    });
    const trends = mapPmcTrends(payload);
    expect(trends.ctl).toBe(-50);
    expect(trends.atl).toBe(-62);
    // In points, not in percent.
    expect(trends.tsb).toBe(1);
  });

  it('omits trends when history empty', () => {
    const payload = mapPmcPayload({
      data: [],
      summary: {
        currentCTL: 5,
        currentATL: 3,
        currentTSB: 3,
        formStatus: 'Fresh',
        formColor: 'green',
        formDescription: '',
        lastUpdated: null,
      },
    });
    expect(mapPmcTrends(payload)).toMatchObject({ ctl: null, atl: null, tsb: null });
  });

  it('formats signed TSB', () => {
    expect(formatTsb(3.2)).toBe('+3');
    expect(formatTsb(-2.4)).toBe('-2');
    expect(formatTsb(0.2)).toBe('0');
  });
});

it('keeps unchanged zero load flat and reports a new baseline in points', () => {
  expect(calculateLoadTrend(0, [0, 0])).toEqual({ value: 0, unit: '' });
  expect(calculateLoadTrend(2, [0, 0])).toEqual({ value: 2, unit: '' });
});
