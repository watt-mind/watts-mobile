import { describe, expect, it } from 'vitest';

import { mergeIntervalDurationMs } from '../sleepIntervals';

describe('mergeIntervalDurationMs', () => {
  it('sums disjoint intervals', () => {
    expect(
      mergeIntervalDurationMs([
        { start: 0, end: 1000 },
        { start: 2000, end: 3000 },
      ]),
    ).toBe(2000);
  });

  it('coalesces overlaps instead of double-counting', () => {
    // Two sources both covering 0–7h
    const sevenHours = 7 * 60 * 60 * 1000;
    expect(
      mergeIntervalDurationMs([
        { start: 0, end: sevenHours },
        { start: 0, end: sevenHours },
      ]),
    ).toBe(sevenHours);

    expect(
      mergeIntervalDurationMs([
        { start: 0, end: 4 * 3600_000 },
        { start: 3 * 3600_000, end: 7 * 3600_000 },
      ]),
    ).toBe(7 * 3600_000);
  });
});
