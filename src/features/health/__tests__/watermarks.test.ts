import { beforeEach, describe, expect, it } from 'vitest';

import { LOOKBACK_DAYS, WATERMARK_OVERLAP_MS } from '../types';
import {
  _resetWatermarksForTests,
  getRewindCount,
  getWatermark,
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
