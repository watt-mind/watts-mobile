import { expect, it } from 'vitest';

import { extent } from '../extent';

it('finds the range of a recording too long to spread', () => {
  const values = Array.from({ length: 500_000 }, (_, i) => i % 1000);
  expect(extent(values)).toEqual({ min: 0, max: 999 });
});
