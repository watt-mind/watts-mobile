import { beforeEach, describe, expect, it, vi } from 'vitest';

import { LOOKBACK_DAYS, WATERMARK_OVERLAP_MS } from '../types';
import {
  _resetWatermarksForTests,
  getRewindCount,
  getWatermark,
  noteHealthKitChange,
  reconcileHealthWindow,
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

it('bounds HealthKit backfills and keeps a trailing change after restart', async () => {
  vi.useFakeTimers();
  try {
    const update = () => setWatermark('wellness', new Date().toISOString(), 'healthkit');
    const read = async () =>
      new Date((await getWatermark('wellness', 'healthkit'))!.lastReadThrough).getTime();
    await update();
    await noteHealthKitChange('wellness');
    await reconcileHealthWindow('wellness', 'healthkit');
    expect(await read()).toBeLessThan(Date.now() - 4 * 86400000);
    await update();
    await noteHealthKitChange('wellness');
    await reconcileHealthWindow('wellness', 'healthkit');
    expect(await read()).toBe(Date.now());
    _resetWatermarksForTests();
    vi.advanceTimersByTime(WATERMARK_OVERLAP_MS);
    await reconcileHealthWindow('wellness', 'healthkit');
    expect(await read()).toBeLessThan(Date.now() - 4 * 86400000);
  } finally {
    vi.useRealTimers();
  }
});

it('rechecks recent Android history even without a change token', async () => {
  vi.useFakeTimers();
  try {
    await setWatermark('wellness', new Date().toISOString(), 'health_connect');
    vi.advanceTimersByTime(86400000);
    await reconcileHealthWindow('wellness', 'health_connect');
    const mark = await getWatermark('wellness', 'health_connect');
    expect(Date.parse(mark!.lastReadThrough)).toBeLessThan(Date.now() - 4 * 86400000);
  } finally {
    vi.useRealTimers();
  }
});
