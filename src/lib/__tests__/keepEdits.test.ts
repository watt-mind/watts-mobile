import { expect, it } from 'vitest';

import { keepEdits } from '../keepEdits';

it('fills an untouched form and keeps what was typed', () => {
  const saved = { name: 'Ada', note: 'old' };
  expect(keepEdits({ name: '', note: '' }, undefined, saved)).toEqual(saved);
  expect(
    keepEdits({ name: 'Ada', note: 'typed' }, saved, { name: 'Ada L.', note: 'elsewhere' }),
  ).toEqual({ name: 'Ada L.', note: 'typed' });
});
