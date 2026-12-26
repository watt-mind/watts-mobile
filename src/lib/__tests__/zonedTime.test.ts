import { expect, it } from 'vitest';

import { formatTimeInZone } from '../zonedTime';

const noon = '2026-07-20T12:00:00.000Z';

it('reads the clock in the given timezone', () => {
  expect(formatTimeInZone(noon, 'Asia/Tokyo')).toMatch(/^9:00\sPM$/);
});

it('follows the phone without a timezone it knows', () => {
  const onPhone = formatTimeInZone(noon);
  expect(onPhone).toBeTruthy();
  expect(formatTimeInZone(noon, 'Mars/Olympus')).toBe(onPhone);
});

it('has no text for what is no time', () => {
  expect(formatTimeInZone('soon')).toBeNull();
});
