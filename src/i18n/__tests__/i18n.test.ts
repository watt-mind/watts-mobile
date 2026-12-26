import { afterEach, describe, expect, it } from 'vitest';

import { activateLocale, dateLocale, localizeDecimal, t, tc, tn, tTerm } from '@/src/i18n';
import { normalizeLocale, pluralForm } from '@/src/i18n/locales';

afterEach(() => activateLocale('en', 'en-US'));

describe('texts', () => {
  it('shows the English text without a translation', () => {
    expect(t('Sign out')).toBe('Sign out');
    activateLocale('de', 'de-DE');
    expect(t('Sign out')).toBe('Abmelden');
    expect(tTerm('A sport nobody translated')).toBe('A sport nobody translated');
  });

  it('fills placeholders, and keeps one without a value', () => {
    expect(t('Add {name}', { name: 'Oats' })).toBe('Add Oats');
    expect(t('Add {name}', {})).toBe('Add {name}');
    activateLocale('de', 'de-DE');
    expect(t('Add {name}', { name: 'Haferflocken' })).toBe('Haferflocken hinzufügen');
  });

  it('tells two meanings of one English word apart', () => {
    expect(tc('button', 'Start')).toBe('Start');
    activateLocale('hu', 'hu-HU');
    expect(t('Start')).toBe('Kezdés');
    expect(tc('button', 'Start')).toBe('Indítás');
  });
});

describe('plurals', () => {
  it('picks the form of the language', () => {
    const weeks = (count: number) => tn(count, '{count} week', '{count} weeks');
    expect([1, 2].map(weeks)).toEqual(['1 week', '2 weeks']);
    activateLocale('ru', 'ru-RU');
    expect([1, 2, 5, 11, 21, 22].map(weeks)).toEqual([
      '1 неделя',
      '2 недели',
      '5 недель',
      '11 недель',
      '21 неделя',
      '22 недели',
    ]);
  });

  it('uses the singular for zero in French only', () => {
    expect(pluralForm('fr', 0)).toBe('one');
    expect(pluralForm('de', 0)).toBe('other');
    expect(pluralForm('ja', 1)).toBe('other');
  });
});

describe('numbers and dates', () => {
  it('writes the decimal comma where the language does', () => {
    expect(localizeDecimal(7.5)).toBe('7.5');
    activateLocale('hu', 'hu-HU');
    expect(localizeDecimal(7.5)).toBe('7,5');
    expect(localizeDecimal('0.1.1')).toBe('0.1.1');
    activateLocale('ja', 'ja-JP');
    expect(localizeDecimal(7.5)).toBe('7.5');
  });

  it('keeps the region of the phone when the phone has the same language', () => {
    activateLocale('en', 'en-GB');
    expect(dateLocale()).toBe('en-GB');
    activateLocale('de', 'en-GB');
    expect(dateLocale()).toBe('de');
    activateLocale('en', 'de-DE');
    expect(dateLocale()).toBe('en-US');
  });
});

describe('languages of the phone', () => {
  it.each([
    ['zh-Hans-CN', 'zh'],
    ['pt-BR', null],
    ['DE', 'de'],
    ['', null],
    [null, null],
  ])('reads %s as %s', (tag, expected) => {
    expect(normalizeLocale(tag)).toBe(expected);
  });
});

describe('numbers in texts', () => {
  it('leaves an already formatted number as it is', () => {
    activateLocale('de', 'de-DE');
    const max = (value: string | number) => t('Enter a value of at most {max}.', { max: value });
    expect(max((5000).toLocaleString('de-DE'))).toContain('5.000');
    expect(max((5000).toLocaleString('de-DE'))).not.toContain('5,000');
    expect(max(7.5)).toContain('7,5');
  });
});
