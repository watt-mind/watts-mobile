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
  ['activity', 'recent'],
  ['activity', 'glance', 'workouts'],
  ['plans'],
  ['activity', 'planned'],
  ['activity', 'upcoming'],
  ['activity', 'glance', 'planned'],
  ['today'],
  ...fueling,
];
// Creating a race can remove generated sessions on its day.
const race = [['events'], ...goal, ...schedule];
const activity = [['activity'], ['performance'], ['profile', 'dashboard'], ...goal, ...schedule];
const profile = [['profile'], ...weight, ...thresholds, ...activity, ...race];
const dependencies = {
  units: [
    ['profile', 'athlete'],
    ['activity'],
    ['today'],
    ['nutrition'],
    ['plans'],
    ['wellness'],
    ['recovery-context'],
    ['events'],
  ],
  todayCards: [['events', 'list'], ['nutrition'], ['activation'], ['integrations']],
  planTab: [['plans'], ['nutrition'], ['activation'], ['profile', 'athlete']],
  goal,
  race,
  thresholds,
  wellness,
  weight,
  recovery,
  schedule,
  activity,
  profile,
  fueling,
  availability: [['plans', 'availability']],
  all: [[]],
};
export type Change = keyof typeof dependencies;

export function dependentKeys(...changes: Change[]): QueryKey[] {
  const keys = changes.flatMap((change) => dependencies[change]);
  const unique = [...new Map(keys.map((key) => [JSON.stringify(key), key])).values()];
  return unique.filter(
    (key) =>
      !unique.some(
        (prefix) => prefix.length < key.length && prefix.every((part, i) => key[i] === part),
      ),
  );
}
