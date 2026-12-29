import { expect, it } from 'vitest';

import { privacyPageUrl } from '../privacyPageUrl';

it('opens the section of the privacy policy that a notification names', () => {
  expect(privacyPageUrl('/privacy#quality-review')).toBe(
    'https://coachwatts.com/privacy#quality-review',
  );
  expect(privacyPageUrl('/privacy')).toBe('https://coachwatts.com/privacy');
  for (const link of [
    null,
    undefined,
    '',
    '/privacy/../x',
    '/today',
    'https://evil.test/privacy',
  ]) {
    expect(privacyPageUrl(link)).toBeNull();
  }
});
