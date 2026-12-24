import { describe, expect, it } from 'vitest';

import { sportLook } from '../sportLook';

describe('sportLook', () => {
  it.each([
    ['Ride', 'bike', 'ride', undefined],
    ['GravelRide', 'bike', 'ride', undefined],
    ['VirtualRide', 'bike', 'ride', 'indoor'],
    ['Indoor Cycling', 'bike', 'ride', 'indoor'],
    ['MountainBikeRide', 'bike', 'ride', 'trail'],
    ['Run', 'run', 'run', undefined],
    ['VirtualRun', 'run', 'run', 'indoor'],
    ['TrailRun', 'run', 'run', 'trail'],
    ['OpenWaterSwim', 'swim', 'water', undefined],
    ['Rowing', 'row', 'water', undefined],
    ['WeightTraining', 'strength', 'strength', undefined],
    ['Hike', 'hike', 'outdoor', undefined],
    ['Walk', 'walk', 'outdoor', undefined],
    ['Active Recovery', 'walk', 'outdoor', undefined],
    ['AlpineSki', 'ski', 'outdoor', undefined],
    ['Yoga', 'mind', 'mind', undefined],
    ['Rest', 'rest', 'neutral', undefined],
  ])('%s', (type, figure, tone, badge) => {
    expect(sportLook(type)).toEqual({ figure, tone, ...(badge && { badge }) });
  });

  it.each([null, undefined, '', 'Workout'])('falls back for %s', (type) => {
    expect(sportLook(type)).toEqual({ figure: 'other', tone: 'neutral' });
  });
});
