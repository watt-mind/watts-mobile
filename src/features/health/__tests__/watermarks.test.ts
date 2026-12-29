import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { LOOKBACK_DAYS, WATERMARK_OVERLAP_MS } from '../types';
import {
  _resetWatermarksForTests,
  getRewindCount,
  getWatermark,
  isWideReadDue,
  markWideRead,
  noteHealthKitChange,
  resolveReadWindow,
  rewindWatermark,
  setWatermark,
} from '../watermarks';

describe('watermarks', () => {
  beforeEach(() => {
    _resetWatermarksForTests();
  });

  it('returns full lookback when no watermark', async () => {
    const window = await resolveReadWindow('wellness');
    expect(window.lookbackDays).toBe(LOOKBACK_DAYS);
    expect(window.from).toBeUndefined();
  });

  it('returns full lookback on fullResync', async () => {
    const window = await resolveReadWindow('wellness', { fullResync: true });
    expect(window.from).toBeUndefined();
    expect(window.lookbackDays).toBe(LOOKBACK_DAYS);
  });

  it('overlap constant is 6 hours', () => {
    expect(WATERMARK_OVERLAP_MS).toBe(6 * 60 * 60 * 1000);
  });
});

describe('rewindWatermark', () => {
  beforeEach(() => _resetWatermarksForTests());

  it('counts late data even before anything was read', async () => {
    const before = getRewindCount('workout', 'health_connect');
    await rewindWatermark('workout', new Date('2026-07-17T08:00:00.000Z'), 'health_connect');
    expect(getRewindCount('workout', 'health_connect')).toBe(before + 1);
    expect(await getWatermark('workout', 'health_connect')).toBeUndefined();
  });

  it('moves back for older data only', async () => {
    await setWatermark('workout', '2026-07-20T12:00:00.000Z', 'health_connect');
    await rewindWatermark('workout', new Date('2026-07-20T11:00:00.000Z'), 'health_connect');
    expect((await getWatermark('workout', 'health_connect'))?.lastReadThrough).toBe(
      '2026-07-20T12:00:00.000Z',
    );
    await rewindWatermark('workout', new Date('2026-07-17T08:00:00.000Z'), 'health_connect');
    expect((await getWatermark('workout', 'health_connect'))?.lastReadThrough).toBe(
      '2026-07-17T08:00:00.000Z',
    );
  });
});

describe('wide reads for data that arrives late', () => {
  const HOUR = 60 * 60 * 1000;
  const isDue = (options = { foreground: true }) => isWideReadDue('wellness', 'healthkit', options);
  const finish = (startedAt = Date.now()) => markWideRead('wellness', 'healthkit', startedAt);

  beforeEach(async () => {
    _resetWatermarksForTests();
    vi.useFakeTimers();
    await setWatermark('wellness', new Date().toISOString(), 'healthkit');
    await finish();
  });
  afterEach(() => vi.useRealTimers());

  it('happen once a day, and six hours after the last one when something changed', async () => {
    vi.advanceTimersByTime(5 * HOUR);
    await noteHealthKitChange('wellness');
    expect(await isDue()).toBe(false);
    _resetWatermarksForTests();
    vi.advanceTimersByTime(HOUR);
    expect(await isDue()).toBe(true);
    await finish();
    vi.advanceTimersByTime(23 * HOUR);
    expect(await isDue()).toBe(false);
    vi.advanceTimersByTime(HOUR);
    expect(await isDue()).toBe(true);
  });

  it('are repeated when interrupted, also for what changed meanwhile', async () => {
    vi.advanceTimersByTime(24 * HOUR);
    const startedAt = Date.now();
    expect(await isDue()).toBe(true);
    expect(await isDue()).toBe(true);
    vi.advanceTimersByTime(1000);
    await noteHealthKitChange('wellness');
    await finish(startedAt);
    vi.advanceTimersByTime(6 * HOUR);
    expect(await isDue()).toBe(true);
  });

  it('wait until the app is open, unless asked for by hand', async () => {
    vi.advanceTimersByTime(24 * HOUR);
    expect(await isDue({ foreground: false })).toBe(false);
    await finish();
    expect(await isWideReadDue('wellness', 'healthkit', { force: true })).toBe(true);
  });
});
