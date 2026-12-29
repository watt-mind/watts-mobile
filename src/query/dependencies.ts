import type { QueryKey } from '@tanstack/react-query';

const goal = [['goals', 'list'], ['today']];
const fueling = [['nutrition'], ['activity', 'planned-fueling']];
const recovery = [['recovery-context'], ['today'], ...fueling];
const wellness = [['wellness'], ['profile', 'dashboard'], ...recovery];
const weight = [['body-measurements'], ['profile', 'athlete'], ...wellness, ...goal];
const thresholds = [
  ['profile', 'sport-settings'],
  ['profile', 'athlete'],
  ['activity', 'planned'],
  ...goal,
  ...fueling,
];
const schedule = [
  ['plans'],
  ['activity', 'planned'],
  ['activity', 'upcoming'],
  ['activity', 'glance', 'planned'],
  ['today'],
  ...fueling,
];
// Creating a race can remove generated sessions on its day.
const race = [['events'], ...goal, ...schedule];
const dependencies = { goal, race, thresholds, wellness, weight, recovery, schedule };

export function dependentKeys(...changes: (keyof typeof dependencies)[]): QueryKey[] {
  const keys = changes.flatMap((change) => dependencies[change]);
  return [...new Map(keys.map((key) => [JSON.stringify(key), key])).values()];
}
