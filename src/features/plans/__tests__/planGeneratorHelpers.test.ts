import { describe, expect, it } from 'vitest';

import { nextMondayYmd } from '@/src/lib/date';
import { CRITICAL_TIME_ZONES, TZ_NEW_YORK, withTimeZone } from '@/src/test/timezone';

import type { AvailabilityDay } from '../api';
import {
  addWeeksToYmd,
  buildAvailabilityDays,
  clampDurationWeeks,
  clampVolumeHours,
  defaultSelectedGoalId,
  formatGenerateProgress,
  isPlanSpanValid,
  mapPhaseGlance,
  mergeAvailability,
  PLAN_GENERATE_TIMEOUT_MS,
  planWeeksThrough,
  recommendStrategy,
  resolvePlanEndDateYmd,
  volumePreferenceFromHours,
  weeksBetweenYmd,
  settingsOfDraft,
} from '../planGeneratorHelpers';

describe('volumePreferenceFromHours', () => {
  it('maps web PlanWizard buckets', () => {
    expect(volumePreferenceFromHours(4)).toBe('LOW');
    expect(volumePreferenceFromHours(5)).toBe('LOW');
    expect(volumePreferenceFromHours(6)).toBe('MID');
    expect(volumePreferenceFromHours(9.5)).toBe('MID');
    expect(volumePreferenceFromHours(10)).toBe('HIGH');
  });
});

describe('clampVolumeHours', () => {
  it('clamps to 3–20 in half-hour steps', () => {
    expect(clampVolumeHours(1)).toBe(3);
    expect(clampVolumeHours(25)).toBe(20);
    expect(clampVolumeHours(6.25)).toBe(6.5);
  });
});

describe('buildAvailabilityDays', () => {
  it('emits afternoon slots so days are not rest', () => {
    const days = buildAvailabilityDays([1, 3], ['Ride', 'Gym']);
    expect(days).toHaveLength(2);
    expect(days[0]?.slots?.[0]).toMatchObject({
      startTime: '14:00',
      duration: 90,
      activityTypes: ['Ride', 'Gym'],
      gymAccess: true,
      bikeAccess: true,
    });
    expect(days[0]?.afternoon).toBe(true);
  });
});

describe('plan calendar helpers', () => {
  it('adds weeks on the local calendar', () => {
    expect(addWeeksToYmd('2026-07-24', 12)).toBe('2026-10-16');
  });

  it('resolves end from goal or duration', () => {
    expect(
      resolvePlanEndDateYmd({
        mode: 'goal',
        startYmd: '2026-07-24',
        goalEndYmd: '2026-10-15',
        durationWeeks: 12,
      }),
    ).toBe('2026-10-15');
    expect(
      resolvePlanEndDateYmd({
        mode: 'goal',
        startYmd: '2026-07-24',
        goalEndYmd: null,
        durationWeeks: 12,
      }),
    ).toBeNull();
    expect(
      resolvePlanEndDateYmd({
        mode: 'duration',
        startYmd: '2026-07-24',
        goalEndYmd: null,
        durationWeeks: 12,
      }),
    ).toBe('2026-10-16');
  });

  it('requires ≥4 weeks span', () => {
    expect(weeksBetweenYmd('2026-07-24', '2026-08-21')).toBe(4);
    expect(isPlanSpanValid('2026-07-24', '2026-08-21', 'duration')).toBe(true);
    expect(isPlanSpanValid('2026-07-24', '2026-08-01', 'duration')).toBe(false);
  });

  it('counts the goal day and its short week', () => {
    // Monday to Sunday four weeks on: 28 days, though only 27 lie between them.
    expect(planWeeksThrough('2026-07-06', '2026-08-02')).toBe(4);
    expect(isPlanSpanValid('2026-07-06', '2026-08-02', 'goal')).toBe(true);
    expect(planWeeksThrough('2026-07-06', '2026-08-03')).toBe(5);
    expect(isPlanSpanValid('2026-07-06', '2026-07-26', 'goal')).toBe(false);
    expect(planWeeksThrough('2026-07-06', '2026-07-01')).toBe(0);
  });

  // CW-485: counting elapsed milliseconds between two LOCAL midnights loses an
  // hour across spring-forward, which drops the floor by a whole week whenever
  // the span is an exact multiple of 7 days.
  describe('DST spans (CW-485)', () => {
    for (const tz of CRITICAL_TIME_ZONES) {
      it(`counts calendar weeks across spring-forward in ${tz}`, () => {
        withTimeZone(tz, () => {
          // 2026-03-08 is the US spring-forward; 2026-03-29 is the EU/NZ one.
          expect(weeksBetweenYmd('2026-03-01', '2026-03-29')).toBe(4);
          expect(isPlanSpanValid('2026-03-01', '2026-03-29', 'duration')).toBe(true);
          expect(weeksBetweenYmd('2026-03-01', '2026-05-31')).toBe(13);
          // Autumn transitions must not round a partial week up either.
          expect(weeksBetweenYmd('2026-10-25', '2026-11-21')).toBe(3);
          expect(weeksBetweenYmd('2026-03-01', '2026-03-28')).toBe(3);
        });
      });
    }

    it('adds weeks on the local calendar across spring-forward', () => {
      withTimeZone(TZ_NEW_YORK, () => {
        expect(addWeeksToYmd('2026-03-01', 4)).toBe('2026-03-29');
        expect(nextMondayYmd(new Date(2026, 2, 6))).toBe('2026-03-09');
      });
    });
  });

  it('clamps duration weeks 4–52', () => {
    expect(clampDurationWeeks(2)).toBe(4);
    expect(clampDurationWeeks(60)).toBe(52);
  });

  it('computes next Monday after today', () => {
    // Friday 2026-07-24 → Monday 2026-07-27
    expect(nextMondayYmd(new Date(2026, 6, 24))).toBe('2026-07-27');
    // Monday → next Monday
    expect(nextMondayYmd(new Date(2026, 6, 27))).toBe('2026-08-03');
  });
});

describe('defaultSelectedGoalId', () => {
  it('auto-selects sole goal; prefers preferred then primary', () => {
    expect(defaultSelectedGoalId([])).toBeNull();
    expect(defaultSelectedGoalId(['a'])).toBe('a');
    expect(defaultSelectedGoalId(['a', 'b'], 'b', 'a')).toBe('b');
    expect(defaultSelectedGoalId(['a', 'b'], null, 'a')).toBe('a');
    expect(defaultSelectedGoalId(['a', 'b'])).toBe('a');
  });
});

describe('recommendStrategy', () => {
  it('matches web PlanWizard heuristics', () => {
    expect(
      recommendStrategy({ volumeHours: 12, eventBased: false, weeksToGoal: null }).strategy,
    ).toBe('POLARIZED');
    expect(recommendStrategy({ volumeHours: 6, eventBased: true, weeksToGoal: 6 }).strategy).toBe(
      'BLOCK',
    );
    expect(recommendStrategy({ volumeHours: 6, eventBased: true, weeksToGoal: 12 }).strategy).toBe(
      'LINEAR',
    );
    expect(
      recommendStrategy({ volumeHours: 6, eventBased: false, weeksToGoal: null }).strategy,
    ).toBe('LINEAR');
  });
});

describe('mapPhaseGlance', () => {
  it('maps initialize blocks for preview', () => {
    const glances = mapPhaseGlance([
      {
        id: 'b1',
        name: 'Base',
        type: 'BASE',
        durationWeeks: 4,
        startDate: '2026-07-24',
      },
      {
        id: 'b2',
        type: 'BUILD',
        weeks: [{ id: 'w1' }, { id: 'w2' }],
      },
    ]);
    expect(glances).toEqual([
      {
        id: 'b1',
        title: 'Base',
        weeksLabel: '4 wk',
        rangeLabel: 'Jul 24, 2026 – Aug 20, 2026',
        type: 'BASE',
      },
      {
        id: 'b2',
        title: 'Build',
        weeksLabel: '2 wk',
        rangeLabel: null,
        type: 'BUILD',
      },
    ]);
  });
});

describe('formatGenerateProgress', () => {
  it('counts elapsed time so the working phase cannot look frozen', () => {
    expect(formatGenerateProgress(0).elapsedLabel).toBe('0:00');
    expect(formatGenerateProgress(9_400).elapsedLabel).toBe('0:09');
    expect(formatGenerateProgress(65_000).elapsedLabel).toBe('1:05');
    expect(formatGenerateProgress(-5).elapsedLabel).toBe('0:00');
  });

  it('escalates the hint as generation drags on', () => {
    expect(formatGenerateProgress(5_000).hint).toMatch(/under a minute/i);
    expect(formatGenerateProgress(45_000).hint).toMatch(/still working/i);
    expect(formatGenerateProgress(PLAN_GENERATE_TIMEOUT_MS).hint).toMatch(/cancel/i);
  });
});

describe('mergeAvailability', () => {
  const swim = {
    name: 'Pool',
    startTime: '06:30',
    duration: 45,
    activityTypes: ['Swim'],
  };
  const saved = [
    { dayOfWeek: 1, morning: true, notes: 'club night', slots: [swim] },
    { dayOfWeek: 3, evening: true, slots: [{ ...swim, activityTypes: ['Ride'] }] },
  ] as unknown as AvailabilityDay[];

  it('saves nothing when the saved schedule already fits', () => {
    expect(mergeAvailability(saved, [1, 3], ['Ride', 'Swim'])).toBeNull();
  });

  it('keeps the details of kept days, drops removed ones and adds new ones', () => {
    const merged = mergeAvailability(saved, [1, 5], ['Swim']);
    expect(merged?.map((day) => day.dayOfWeek)).toEqual([1, 5]);
    expect(merged?.[0]).toEqual(saved[0]);
    expect(merged?.[1]?.slots?.length).toBeGreaterThan(0);
  });

  it('adds a sport that no slot covers', () => {
    const merged = mergeAvailability(saved, [1, 3], ['Swim', 'Run']);
    expect(merged?.[0]?.slots?.[0]?.activityTypes).toEqual(['Swim', 'Run']);
  });

  it('gives days without slots one, because the week generator needs it', () => {
    const merged = mergeAvailability([{ dayOfWeek: 2, morning: true }], [2], ['Run']);
    expect(merged?.[0]?.slots?.length).toBeGreaterThan(0);
  });
});

describe('a saved day without a slot', () => {
  it.each([
    ['morning', '07:00'],
    ['afternoon', '14:00'],
    ['evening', '18:00'],
  ] as const)('gets one in the %s that is free', (period, startTime) => {
    const day = {
      dayOfWeek: 2,
      morning: false,
      afternoon: false,
      evening: false,
      [period]: true,
      slots: [],
    } as unknown as AvailabilityDay;
    const [merged] = mergeAvailability([day], [2], ['Run']) ?? [];
    expect(merged).toMatchObject({ [period]: true, slots: [{ startTime }] });
  });

  it('gets one for each period that is free', () => {
    const day = { dayOfWeek: 2, morning: true, afternoon: false, evening: true, slots: null };
    const [merged] = mergeAvailability([day], [2], ['Run']) ?? [];
    expect(merged).toMatchObject({ morning: true, afternoon: false, evening: true });
    expect(merged?.slots?.map((slot) => slot.startTime)).toEqual(['07:00', '18:00']);
  });
});

it('restores volume before ramp limits', () =>
  expect(
    settingsOfDraft({
      id: 'p',
      weeklyVolumeMinutes: 600,
      blocks: [{ weeks: [{ volumeTargetMinutes: 290 }] }],
    }).volumeHours,
  ).toBe(10));
