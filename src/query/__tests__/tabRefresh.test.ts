import { expect, it } from 'vitest';

import { dependentKeys } from '../dependencies';

it('includes the events, next window and grocery lists of the visible tabs', () => {
  expect(dependentKeys('todayCards')).toEqual(
    expect.arrayContaining([['events', 'list'], ['nutrition']]),
  );
  expect(dependentKeys('planTab')).toEqual(expect.arrayContaining([['plans'], ['nutrition']]));
});
