import { describe, expect, it } from 'vitest';

import { matchRemoteWorkout } from '../matchRemoteWorkout';

describe('matchRemoteWorkout', () => {
  it('matches within start-time tolerance', () => {
    const match = matchRemoteWorkout(
      {
        platformSessionId: 'a',
        platform: 'healthkit',
        startedAt: '2026-07-20T08:00:00.000Z',
        durationSec: 3600,
      },
      [
        {
          id: 'remote-1',
          date: '2026-07-20T08:02:00.000Z',
          type: 'run',
          durationSec: 3500,
        },
      ],
    );
    expect(match?.id).toBe('remote-1');
  });

  it('matches a date-only remote on the same local day with close duration', () => {
    const startedAt = new Date(2026, 6, 20, 12, 0, 0).toISOString();
    const match = matchRemoteWorkout(
      {
        platformSessionId: 'a',
        platform: 'healthkit',
        startedAt,
        durationSec: 3600,
      },
      [{ id: 'remote-1', date: '2026-07-20', type: 'run', durationSec: 3500 }],
    );
    expect(match?.id).toBe('remote-1');
  });

  it('rejects a date-only remote when durations disagree', () => {
    const startedAt = new Date(2026, 6, 20, 12, 0, 0).toISOString();
    const match = matchRemoteWorkout(
      {
        platformSessionId: 'a',
        platform: 'healthkit',
        startedAt,
        durationSec: 3600,
      },
      [{ id: 'remote-1', date: '2026-07-20', type: 'run', durationSec: 600 }],
    );
    expect(match).toBeNull();
  });

  it('matches a midnight-UTC ISO remote (Garmin/Intervals.icu style) on the same day', () => {
    const startedAt = new Date(2026, 6, 20, 12, 0, 0).toISOString();
    const match = matchRemoteWorkout(
      {
        platformSessionId: 'a',
        platform: 'healthkit',
        startedAt,
        durationSec: 3600,
      },
      [
        {
          id: 'remote-1',
          date: '2026-07-20T00:00:00.000Z',
          type: 'run',
          durationSec: 3500,
        },
      ],
    );
    expect(match?.id).toBe('remote-1');
  });

  it('rejects a date-only remote on a different local day', () => {
    const startedAt = new Date(2026, 6, 20, 12, 0, 0).toISOString();
    const match = matchRemoteWorkout(
      {
        platformSessionId: 'a',
        platform: 'healthkit',
        startedAt,
        durationSec: 3600,
      },
      [{ id: 'remote-1', date: '2026-07-19', type: 'run', durationSec: 3600 }],
    );
    expect(match).toBeNull();
  });

  it('prefers a timestamp match over a date-only match', () => {
    const start = new Date(2026, 6, 20, 12, 0, 0);
    const match = matchRemoteWorkout(
      {
        platformSessionId: 'a',
        platform: 'healthkit',
        startedAt: start.toISOString(),
        durationSec: 3600,
      },
      [
        { id: 'date-only', date: '2026-07-20', type: 'run', durationSec: 3600 },
        {
          id: 'timestamped',
          date: new Date(start.getTime() + 60_000).toISOString(),
          type: 'run',
          durationSec: 3600,
        },
      ],
    );
    expect(match?.id).toBe('timestamped');
  });

  it('rejects far starts', () => {
    const match = matchRemoteWorkout(
      {
        platformSessionId: 'a',
        platform: 'health_connect',
        startedAt: '2026-07-20T08:00:00.000Z',
        durationSec: 3600,
      },
      [
        {
          id: 'remote-1',
          date: '2026-07-20T10:00:00.000Z',
          type: 'run',
          durationSec: 3600,
        },
      ],
    );
    expect(match).toBeNull();
  });

  it('prefers the stable platform external id over heuristic fields', () => {
    const match = matchRemoteWorkout(
      {
        platformSessionId: 'session-123',
        platform: 'healthkit',
        startedAt: '2026-07-20T08:00:00.000Z',
        durationSec: 3600,
        sportType: 'running',
      },
      [
        {
          id: 'remote-1',
          externalId: 'health_healthkit_session-123',
          date: '2026-01-01',
          type: 'cycling',
          durationSec: null,
        },
      ],
    );
    expect(match?.id).toBe('remote-1');
  });

  it('rejects a close workout of a different sport', () => {
    const match = matchRemoteWorkout(
      {
        platformSessionId: 'a',
        platform: 'health_connect',
        startedAt: '2026-07-20T08:00:00.000Z',
        durationSec: 3600,
        sportType: 'running',
      },
      [
        {
          id: 'remote-1',
          date: '2026-07-20T08:01:00.000Z',
          type: 'cycling',
          durationSec: 3600,
        },
      ],
    );
    expect(match).toBeNull();
  });

  it('does not guess from a date-only workout without duration', () => {
    const match = matchRemoteWorkout(
      {
        platformSessionId: 'a',
        platform: 'healthkit',
        startedAt: new Date(2026, 6, 20, 12, 0, 0).toISOString(),
        sportType: 'running',
      },
      [{ id: 'remote-1', date: '2026-07-20', type: 'run', durationSec: null }],
    );
    expect(match).toBeNull();
  });
});

describe('matchRemoteWorkout: separate workouts close together', () => {
  const session = {
    platformSessionId: 'b',
    platform: 'healthkit' as const,
    startedAt: '2026-07-20T08:00:00.000Z',
    durationSec: 3600,
  };

  it('does not match another session of the same platform', () => {
    const remote = {
      id: 'remote-1',
      date: '2026-07-20T08:01:00.000Z',
      type: null,
      durationSec: 3600,
    };
    expect(
      matchRemoteWorkout(session, [{ ...remote, externalId: 'health_healthkit_a' }]),
    ).toBeNull();
    expect(matchRemoteWorkout(session, [{ ...remote, externalId: 'strava-1' }])?.id).toBe(
      'remote-1',
    );
  });

  it('does not match a workout of a very different length', () => {
    expect(
      matchRemoteWorkout(session, [
        { id: 'warm-up', date: '2026-07-20T07:58:00.000Z', type: null, durationSec: 600 },
      ]),
    ).toBeNull();
  });
});

describe('midnight UTC and sport names', () => {
  const session = {
    platformSessionId: 'a',
    platform: 'healthkit' as const,
    startedAt: '2026-07-20T06:00:00.000Z',
    durationSec: 3600,
    sportType: 'cycling',
  };
  const remote = { id: 'r', date: '2026-07-20T00:00:00.000Z', type: 'Ride', durationSec: 3500 };

  it('takes midnight UTC from a connected source as the start time', () => {
    expect(matchRemoteWorkout(session, [{ ...remote, source: 'garmin' }])).toBeNull();
    const atMidnight = { ...session, startedAt: '2026-07-20T00:01:00.000Z' };
    expect(matchRemoteWorkout(atMidnight, [{ ...remote, source: 'garmin' }])?.id).toBe('r');
  });

  it('takes midnight UTC of a manual workout as its day', () => {
    const noon = { ...session, startedAt: '2026-07-20T12:00:00.000Z' };
    expect(matchRemoteWorkout(noon, [{ ...remote, source: 'manual' }])?.id).toBe('r');
  });

  it.each([
    ['cycling', 'VirtualRide', true],
    ['cycling', 'MountainBikeRide', true],
    ['strength', 'WeightTraining', true],
    ['cycling', 'VirtualRun', false],
  ])('%s and %s are the same sport: %s', (sportType, type, same) => {
    const match = matchRemoteWorkout({ ...session, sportType }, [
      { ...remote, type, date: session.startedAt },
    ]);
    expect(match != null).toBe(same);
  });
});
