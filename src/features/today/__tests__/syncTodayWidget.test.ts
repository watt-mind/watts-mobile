import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { TodayViewModel } from '../types';

const { widget } = vi.hoisted(() => ({
  widget: { updateTimeline: vi.fn(), updateSnapshot: vi.fn() },
}));
vi.mock('react-native', () => ({ Platform: { OS: 'ios' } }));
vi.mock('../../../../widgets/TodaySessionWidget', () => ({ default: widget }));

import { syncTodayWidget } from '../syncTodayWidget';

describe('syncTodayWidget', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it('says that the session is settled instead of what to do', async () => {
    widget.updateTimeline.mockClear();
    await syncTodayWidget({
      action: 'proceed',
      actionLabel: 'Proceed as planned',
      plannedWorkout: { title: 'Tempo', type: 'Run', durationSec: 3600, settledLabel: 'Skipped' },
    } as TodayViewModel);
    expect(widget.updateTimeline.mock.calls[0]![0][0].props).toMatchObject({
      actionLabel: 'Skipped',
      sessionTitle: 'Tempo',
    });
  });

  it('uses the athlete’s next midnight across a clock change', async () => {
    vi.setSystemTime(new Date('2027-03-14T05:30:00Z'));
    await syncTodayWidget({ action: 'rest' } as TodayViewModel, 'America/New_York');
    expect(widget.updateTimeline.mock.lastCall![0][1].date.toISOString()).toBe(
      '2027-03-15T04:00:00.000Z',
    );
  });
  it('empties the widget at the next local midnight', async () => {
    const now = new Date(2026, 11, 31, 21, 30);
    vi.setSystemTime(now);
    widget.updateTimeline.mockClear();
    await syncTodayWidget({
      action: 'proceed',
      actionLabel: 'Train',
      plannedWorkout: { title: 'Tempo ride', type: 'Ride', durationSec: 3600, tss: 60 },
    } as TodayViewModel);

    const [entries] = widget.updateTimeline.mock.calls[0]!;
    expect(entries).toHaveLength(2);
    expect(entries[0]).toMatchObject({ date: now, props: { sessionTitle: 'Tempo ride' } });
    expect(entries[1]).toEqual({
      date: new Date(2027, 0, 1),
      props: {
        heading: 'TODAY',
        actionLabel: 'Open Coach Watts',
        sessionTitle: 'No session loaded',
        metaLine: '',
      },
    });
  });
});
