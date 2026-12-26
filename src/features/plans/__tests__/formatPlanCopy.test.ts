import { describe, expect, it } from 'vitest';

import { Themes } from '@/src/theme/colors';

import {
  blockTypeAccent,
  defaultFocusOf,
  formatDayChipLabel,
  formatFullDayLabel,
  formatVolumeHours,
  formatWeekRangeLabel,
  humanizeBlockType,
  humanizeFocus,
  humanizeMealStatus,
  humanizePlanStrategy,
  phaseMinWidth,
  positionInBlocks,
  shortBlockLabel,
  timelineBlockLabels,
  upcomingLocalDateKeys,
  parseBlockWeeks,
  seasonBarLayout,
} from '../formatPlanCopy';

describe('humanizePlanStrategy', () => {
  it('maps known enums', () => {
    expect(humanizePlanStrategy('POLARIZED')).toBe('Polarized');
    expect(humanizePlanStrategy('LINEAR')).toBe('Linear');
  });
});

describe('humanizeBlockType', () => {
  it('maps known block types', () => {
    expect(humanizeBlockType('RACE')).toBe('Race');
    expect(humanizeBlockType('TRANSITION')).toBe('Transition');
  });
});

describe('humanizeMealStatus', () => {
  it('maps meal statuses', () => {
    expect(humanizeMealStatus('PLANNED')).toBe('Planned');
    expect(humanizeMealStatus('DONE')).toBe('Done');
  });
});

describe('formatWeekRangeLabel', () => {
  it('formats same-month ranges', () => {
    expect(formatWeekRangeLabel('2026-07-22', '2026-07-28')).toBe('Jul 22–28');
  });
});

describe('formatDayChipLabel', () => {
  it('returns weekday and day', () => {
    const label = formatDayChipLabel('2026-07-22');
    expect(label).toMatch(/22/);
  });
});

describe('upcomingLocalDateKeys', () => {
  it('returns N dates', () => {
    expect(upcomingLocalDateKeys(3, new Date(2026, 6, 22))).toEqual([
      '2026-07-22',
      '2026-07-23',
      '2026-07-24',
    ]);
  });
});

describe('formatVolumeHours', () => {
  it('formats minutes and hours', () => {
    expect(formatVolumeHours(45)).toBe('45m');
    expect(formatVolumeHours(420)).toBe('7h');
  });
});

describe('blockTypeAccent / shortBlockLabel', () => {
  it('maps race accent and short name via theme tokens', () => {
    expect(blockTypeAccent(Themes.light, 'RACE')).toBe(Themes.light.planBlocks.RACE);
    expect(blockTypeAccent(Themes.dark, 'unknown')).toBe(Themes.dark.chartGreen);
    expect(shortBlockLabel('Race Week')).toBe('Race');
  });
});

describe('timelineBlockLabels', () => {
  it('numbers colliding short names', () => {
    const labels = timelineBlockLabels([
      { id: 'a', name: 'Base A' },
      { id: 'b', name: 'Base B' },
      { id: 'c', name: 'Build' },
    ]);
    expect(labels.get('a')).toBe('Base 1');
    expect(labels.get('b')).toBe('Base 2');
    expect(labels.get('c')).toBe('Build');
  });
});

describe('humanizeFocus', () => {
  it('names the keys of the server and leaves other text alone', () => {
    expect(humanizeFocus('SWEET_SPOT')).toBe('Sweet spot');
    expect(humanizeFocus('HILL_WORK')).toBe('Hill Work');
    expect(humanizeFocus('My own focus')).toBe('My own focus');
    expect(humanizeFocus(' ')).toBeNull();
    expect(humanizeFocus(defaultFocusOf('PEAK'))).toBe('Race specific');
  });
});

describe('formatFullDayLabel', () => {
  it('has the month and the year', () => {
    expect(formatFullDayLabel('2026-12-26')).toBe('Sat, Dec 26, 2026');
  });
});

describe('the season bar', () => {
  it('gives a phase room for its label', () => {
    expect(phaseMinWidth('Base')).toBe(48);
    expect(phaseMinWidth('ピーク期')).toBeGreaterThanOrEqual(4 * 12 + 18);
  });

  it('finds the phase of today', () => {
    const blocks = [{ durationWeeks: 4 }, { durationWeeks: 4 }, { durationWeeks: 2 }];
    expect(positionInBlocks(blocks, 20)).toEqual({ index: 0, fraction: 0.5 });
    expect(positionInBlocks(blocks, 90)).toEqual({ index: 2, fraction: 0.5 });
  });
});

describe('parseBlockWeeks', () => {
  it('takes 1 to 12 weeks and changes nothing else into them', () => {
    expect(parseBlockWeeks('12')).toBe(12);
    for (const text of ['0', '13', '20', '2.5', '', 'x']) expect(parseBlockWeeks(text)).toBeNull();
  });
});

describe('seasonBarLayout', () => {
  it('keeps every phase of a long plan in view, and scrolls only when they can not fit', () => {
    expect(seasonBarLayout([60, 60], 270, 1)).toBe('names');
    expect(seasonBarLayout(Array(9).fill(60), 270, 1)).toBe('compact');
    expect(seasonBarLayout(Array(16).fill(60), 270, 1)).toBe('scroll');
    expect(seasonBarLayout(Array(9).fill(60), 270, 2)).toBe('scroll');
  });
});
