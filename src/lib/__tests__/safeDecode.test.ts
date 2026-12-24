import { expect, it } from 'vitest';

import { resolveDeepLink } from '@/src/linking/resolveDeepLink';

import { safeDecode } from '../safeDecode';

it('decodes, and keeps a malformed value', () => {
  expect(safeDecode('a%20b')).toBe('a b');
  expect(safeDecode('%E0%A4%A')).toBe('%E0%A4%A');
  expect(resolveDeepLink('coachwatts://chat/%25E0').kind).toBe('app');
});
