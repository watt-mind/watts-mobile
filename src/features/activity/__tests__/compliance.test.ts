import { describe, expect, it } from 'vitest';

import { buildComplianceIndex } from '@/src/features/activity/compliance';
import { mapWorkoutListItem } from '@/src/features/activity/mapActivity';
import type { ActivityListItem, PlannedListItem } from '@/src/features/activity/types';
import { TZ_NEW_YORK, withTimeZone } from '@/src/test/timezone';

function act(partial: Partial<ActivityListItem> & { id: string; date: string }): ActivityListItem {
  return {
    id: partial.id,
    title: partial.title ?? 'Ride',
    date: partial.date,
    type: partial.type ?? 'Ride',
    durationSec: partial.durationSec ?? 3600,
    tss: partial.tss ?? 50,
    trainingLoad: null,
    plannedWorkoutId: partial.plannedWorkoutId,
    status: { kind: 'ready', label: 'Ready' },
  };
}

function plan(partial: Partial<PlannedListItem> & { id: string; date: string }): PlannedListItem {
  return {
    id: partial.id,
    title: partial.title ?? 'Plan',
    date: partial.date,
    type: partial.type ?? 'Ride',
    durationSec: partial.durationSec ?? 3600,
    tss: partial.tss ?? 50,
    completionStatus: partial.completionStatus,
  };
}

describe('buildComplianceIndex', () => {
  const now = new Date(2026, 6, 19, 12, 0, 0);

  it('reserves sessions linked outside the visible activity window', () => {
    const date = '2026-07-18';
    const linked = {
      ...plan({ id: 'p', date, completionStatus: 'COMPLETED' }),
      isDoneElsewhere: true,
    };
    const index = buildComplianceIndex([act({ id: 'a', date })], [linked], now);
    expect(index.forPlanned.get('p')).toBe('done');
    expect(index.forActivity.has('a')).toBe(false);
  });

  describe('with a long recording of the short, completed session', () => {
    const morning = plan({
      id: 'morning',
      date: '2026-07-18',
      durationSec: 1800,
      completionStatus: 'COMPLETED',
    });
    const evening = plan({ id: 'evening', date: '2026-07-18', durationSec: 3600 });

    it.each([
      ['by the link', { plannedWorkoutId: 'morning' }],
      ['by the completed status without one', {}],
    ])('leaves the other session open, %s', (_, link) => {
      const ride = act({ id: 'a1', date: '2026-07-18T08:00:00', durationSec: 3600, ...link });
      const index = buildComplianceIndex([ride], [evening, morning], new Date(2026, 6, 18, 12));
      expect(index.forActivity.get('a1')).toBe('modified');
      expect(index.forPlanned.get('morning')).toBe('modified');
      expect(index.forPlanned.has('evening')).toBe(false);
    });

    it('pairs nothing with a recording that is linked to another session', () => {
      const ride = act({ id: 'a1', date: '2026-07-18T08:00:00', plannedWorkoutId: 'elsewhere' });
      const index = buildComplianceIndex([ride], [evening], new Date(2026, 6, 18, 12));
      expect(index.forPlanned.has('evening')).toBe(false);
    });
  });

  it('marks done when same day+type and duration within 25%', () => {
    const index = buildComplianceIndex(
      [act({ id: 'a1', date: '2026-07-18T10:00:00', durationSec: 3600 })],
      [plan({ id: 'p1', date: '2026-07-18T08:00:00', durationSec: 3600 })],
      now,
    );
    expect(index.forActivity.get('a1')).toBe('done');
    expect(index.forPlanned.get('p1')).toBe('done');
  });

  it('marks modified when duration is far from plan', () => {
    const index = buildComplianceIndex(
      [act({ id: 'a1', date: '2026-07-18T10:00:00', durationSec: 1800 })],
      [plan({ id: 'p1', date: '2026-07-18T08:00:00', durationSec: 5400 })],
      now,
    );
    expect(index.forActivity.get('a1')).toBe('modified');
  });

  it.each([
    [900, 'modified'],
    [5400, 'done'],
    [null, 'done'],
  ])('judges a linked recording of another sport by its duration: %s s is %s', (sec, mark) => {
    const ride = act({
      id: 'a1',
      date: '2026-07-18T10:00:00',
      type: 'VirtualRide',
      plannedWorkoutId: 'p1',
    });
    const index = buildComplianceIndex(
      [{ ...ride, durationSec: sec }],
      [plan({ id: 'p1', date: '2026-07-18', durationSec: 5400 })],
      now,
    );
    expect(index.forActivity.get('a1')).toBe(mark);
    expect(index.forPlanned.get('p1')).toBe(mark);
  });

  it('guesses no session for a recording that the athlete unlinked', () => {
    const ride = { id: 'a1', date: '2026-07-18T10:00:00.000Z', type: 'Ride', durationSec: 3600 };
    const session = plan({ id: 'p1', date: '2026-07-18' });
    const marks = (plannedMatchDisabled?: boolean) =>
      buildComplianceIndex([mapWorkoutListItem({ ...ride, plannedMatchDisabled })], [session], now);
    expect(marks(true).forActivity.has('a1')).toBe(false);
    expect(marks(true).forPlanned.get('p1')).toBe('missed');
    expect(marks().forActivity.get('a1')).toBe('done');
  });

  it('marks past unpaired planned as missed', () => {
    const index = buildComplianceIndex([], [plan({ id: 'p1', date: '2026-07-17T08:00:00' })], now);
    expect(index.forPlanned.get('p1')).toBe('missed');
  });

  it('does not mark future planned as missed', () => {
    const index = buildComplianceIndex([], [plan({ id: 'p1', date: '2026-07-20T08:00:00' })], now);
    expect(index.forPlanned.has('p1')).toBe(false);
  });
});

describe('settled planned workouts', () => {
  const now = new Date(2026, 6, 19, 12, 0, 0);
  const date = '2026-07-17T00:00:00.000Z';

  it('shows a skipped session as skipped and leaves the activity to another one', () => {
    const index = buildComplianceIndex(
      [act({ id: 'a1', date: '2026-07-17T10:00:00' })],
      [
        plan({ id: 'skipped', date, completionStatus: 'SKIPPED' }),
        plan({ id: 'other', date, completionStatus: 'PENDING' }),
      ],
      now,
    );
    expect(index.forPlanned.get('skipped')).toBe('skipped');
    expect(index.forPlanned.get('other')).toBe('done');
  });

  it('never calls a completed session missed', () => {
    const index = buildComplianceIndex(
      [],
      [plan({ id: 'p1', date, completionStatus: 'COMPLETED' })],
      now,
    );
    expect(index.forPlanned.get('p1')).toBe('done');
  });

  it('pairs an activity started at UTC midnight with the evening before', () => {
    withTimeZone(TZ_NEW_YORK, () => {
      const index = buildComplianceIndex(
        [act({ id: 'a1', date: '2026-07-18T00:00:00.000Z' })],
        [plan({ id: 'p1', date })],
        new Date(2026, 6, 19, 12),
      );
      expect(index.forPlanned.get('p1')).toBe('done');
    });
  });
});
