import { expect, it } from 'vitest';

import { formatTimeInZone, timeOnDay } from '../zonedTime';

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

it('applies the offset at meal time on either side of the spring clock change', () => {
  expect(timeOnDay('2026-03-29', 'Europe/Berlin', 1, 30).toISOString()).toBe(
    '2026-03-29T00:30:00.000Z',
  );
  expect(timeOnDay('2026-03-29', 'Europe/Berlin', 3, 30).toISOString()).toBe(
    '2026-03-29T01:30:00.000Z',
  );
  expect(
    timeOnDay('2026-03-29', 'Asia/Kathmandu', new Date('2026-03-30T20:00:00Z')).toISOString(),
  ).toBe('2026-03-28T20:00:00.000Z');
});

it.each([
  ['Europe/Berlin', '2026-10-25', 2, '2026-10-25T00:30:00.000Z'],
  ['America/New_York', '2026-11-01', 1, '2026-11-01T05:30:00.000Z'],
])('takes the first of the two times in autumn in %s', (zone, day, hour, expected) => {
  expect(timeOnDay(day, zone, hour, 30).toISOString()).toBe(expected);
});
