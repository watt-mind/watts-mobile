import { describe, expect, it } from 'vitest';

import {
  convertWeightText,
  editedLogFields,
  emptyLogForm,
  formHasContent,
  formFromWellness,
  logFormInvalidFields,
  logFormRangeError,
  pickTodayWellness,
  toWellnessPayload,
  addLocalMonthsYmd,
} from '../mapLogForm';

describe('mapLogForm', () => {
  it('detects empty vs filled forms', () => {
    expect(formHasContent(emptyLogForm())).toBe(false);
    expect(formHasContent({ ...emptyLogForm(), mood: 7 })).toBe(true);
  });

  it('builds a wellness payload from form values', () => {
    const payload = toWellnessPayload(
      {
        mood: 8,
        stress: 4,
        fatigue: 5,
        soreness: 3,
        sleepHours: '7.5',
        notes: 'Felt light',
        weight: '72.2',
      },
      '2026-07-19',
    );

    expect(payload).toEqual({
      date: '2026-07-19',
      mood: 8,
      stress: 4,
      fatigue: 5,
      soreness: 3,
      sleepHours: 7.5,
      comments: 'Felt light',
      weight: 72.2,
    });
  });

  it('omits unset subjective metrics from the payload', () => {
    const payload = toWellnessPayload({ ...emptyLogForm(), sleepHours: '8' }, '2026-07-19');
    expect(payload).toEqual({ date: '2026-07-19', sleepHours: 8 });
  });

  it('clamps negative free-text sleep hours and weight to zero', () => {
    const payload = toWellnessPayload(
      { ...emptyLogForm(), sleepHours: '-3', weight: '-10' },
      '2026-07-19',
    );

    expect(payload.sleepHours).toBe(0);
    expect(payload.weight).toBe(0);
  });

  it('prefills from today’s wellness row', () => {
    const today = pickTodayWellness(
      [
        { id: 'w1', date: '2026-07-18T00:00:00.000Z', mood: 5 },
        {
          id: 'w2',
          date: '2026-07-19T00:00:00.000Z',
          mood: 8,
          stress: 40,
          fatigue: 5,
          soreness: 3,
          sleepHours: 7,
          comments: 'ok',
          weight: 72,
        },
      ],
      '2026-07-19',
    );

    expect(formFromWellness(today)).toEqual({
      mood: 8,
      stress: 4,
      fatigue: 5,
      soreness: 3,
      sleepHours: '7',
      notes: 'ok',
      weight: '72',
    });
  });

  it('round-trips Pounds display weight to kg on save', () => {
    const today = pickTodayWellness(
      [{ id: 'w1', date: '2026-07-19', weight: 72.5748 }],
      '2026-07-19',
    );
    const form = formFromWellness(today, 'Pounds');
    expect(Number(form.weight)).toBeCloseTo(160, 0);

    const payload = toWellnessPayload(
      { ...emptyLogForm(), weight: form.weight },
      '2026-07-19',
      'Pounds',
    );
    expect(payload.weight).toBeCloseTo(72.575, 2);
  });
});

describe('comma-decimal numeric input (CW-484)', () => {
  it('records a weigh-in typed with a comma decimal', () => {
    const payload = toWellnessPayload(
      { ...emptyLogForm(), weight: '70,5' },
      '2026-01-05',
      'Kilograms',
    );
    expect(payload.weight).toBe(70.5);
  });

  it('records sleep hours typed with a comma decimal', () => {
    const payload = toWellnessPayload({ ...emptyLogForm(), sleepHours: '7,5' }, '2026-01-05');
    expect(payload.sleepHours).toBe(7.5);
  });

  it('converts a comma-decimal weight from pounds to kg', () => {
    const payload = toWellnessPayload(
      { ...emptyLogForm(), weight: '155,5' },
      '2026-01-05',
      'Pounds',
    );
    expect(payload.weight).toBeCloseTo(155.5 * 0.45359237, 2);
  });

  it('flags filled-but-unparseable fields so the caller can block the save', () => {
    expect(logFormInvalidFields({ ...emptyLogForm(), weight: '70,5' })).toEqual([]);
    expect(logFormInvalidFields({ ...emptyLogForm(), weight: 'heavy' })).toEqual(['weight']);
    expect(logFormInvalidFields({ ...emptyLogForm(), sleepHours: 'lots' })).toEqual(['sleepHours']);
    expect(logFormInvalidFields(emptyLogForm())).toEqual([]);
  });

  it('still omits a field that cannot be parsed at all', () => {
    const payload = toWellnessPayload({ ...emptyLogForm(), weight: 'heavy' }, '2026-01-05');
    expect(payload.weight).toBeUndefined();
  });
});

describe('editedLogFields', () => {
  it('keeps only what differs from the opened form', () => {
    const opened = { ...emptyLogForm(), mood: 6, weight: '158.7' };
    expect(editedLogFields(opened, opened)).toEqual(emptyLogForm());
    expect(editedLogFields({ ...opened, mood: 8 }, opened)).toEqual({ ...emptyLogForm(), mood: 8 });
  });
});

describe('convertWeightText', () => {
  it('restates the weight and leaves other text alone', () => {
    expect(Number(convertWeightText('70', 'Kilograms', 'Pounds'))).toBeCloseTo(154.3, 1);
    expect(convertWeightText('70', 'Kilograms', 'Kilograms')).toBe('70');
    expect(convertWeightText('', 'Kilograms', 'Pounds')).toBe('');
    expect(convertWeightText('abc', 'Kilograms', 'Pounds')).toBe('abc');
  });
});

describe('logFormInvalidFields', () => {
  it('rejects a weight of zero, which the server never accepts', () => {
    expect(logFormInvalidFields({ ...emptyLogForm(), weight: '0' })).toEqual(['weight']);
    expect(logFormInvalidFields({ ...emptyLogForm(), weight: '70' })).toEqual([]);
  });
});

describe('addLocalMonthsYmd', () => {
  it('stays in the month it leads to', () => {
    expect(addLocalMonthsYmd(3, new Date(2026, 10, 30))).toBe('2027-02-28');
    expect(addLocalMonthsYmd(1, new Date(2026, 0, 31))).toBe('2026-02-28');
    expect(addLocalMonthsYmd(2, new Date(2026, 11, 25))).toBe('2027-02-25');
  });
});

describe('logFormRangeError', () => {
  const check = (values: { sleepHours?: string; weight?: string }, units = 'Kilograms' as const) =>
    logFormRangeError({ ...emptyLogForm(), ...values }, units);

  it('takes what can be true', () => {
    expect(check({})).toBeNull();
    expect(check({ sleepHours: '7,5', weight: '72.4' })).toBeNull();
  });

  it('explains the limits', () => {
    expect(check({ sleepHours: '75' })).toBe('Sleep: enter a value from 0 to 24 hours.');
    expect(check({ sleepHours: '-1' })).toContain('Sleep');
    expect(check({ weight: '7' })).toBe('Weight: enter a value from 20 to 350 kg.');
  });
});
