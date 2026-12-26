import { describe, expect, it } from 'vitest';

import { parseClockTime } from '../clockTime';

describe('parseClockTime', () => {
  it.each([
    ['7:30', '07:30'],
    [' 07:30 ', '07:30'],
    ['7.30', '07:30'],
    ['730', '07:30'],
    ['0730', '07:30'],
    ['1930', '19:30'],
    ['7', '07:00'],
    ['0:05', '00:05'],
    ['7:30 AM', '07:30'],
    ['7:30pm', '19:30'],
    ['7 p.m.', '19:00'],
    ['12 am', '00:00'],
    ['12:15 PM', '12:15'],
    ['19h30', '19:30'],
    ['19h', '19:00'],
    ['19 Uhr', '19:00'],
    ['19:30 Uhr', '19:30'],
    ['午後7:30', '19:30'],
    ['7時30分', '07:30'],
    ['下午7点', '19:00'],
    ['du. 7:30', '19:30'],
    ['19：30', '19:30'],
  ])('reads %s as %s', (text, expected) => {
    expect(parseClockTime(text)).toBe(expected);
  });

  it.each(['', 'noon', '24:00', '25', '7:60', '7:3', '13 pm', '0 am', '7:30:99', '-7', '12345'])(
    'refuses "%s"',
    (text) => {
      expect(parseClockTime(text)).toBeNull();
    },
  );
});
