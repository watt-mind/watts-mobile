import { describe, expect, it } from 'vitest';

import { greetingComma, greetingName } from '../greeting';

describe('greetingName', () => {
  it('greets with the first name', () => {
    expect(greetingName(' Anna Maria Berg ', null, 'de')).toBe('Anna');
  });

  it('keeps the whole name where the family name comes first', () => {
    expect(greetingName('Kovács  Anna', null, 'hu')).toBe('Kovács Anna');
    expect(greetingName('山田 花子', null, 'ja')).toBe('山田 花子');
  });

  it('falls back to the email address', () => {
    expect(greetingName(' ', 'anna@example.com', 'en')).toBe('anna');
    expect(greetingName(null, null, 'en')).toBeNull();
  });
});

it('writes the comma of the language', () => {
  expect(greetingComma('ja')).toBe('、');
  expect(greetingComma('hu')).toBe(', ');
});
