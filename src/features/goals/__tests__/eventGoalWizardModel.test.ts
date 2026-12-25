import { describe, expect, it } from 'vitest';

import {
  applyPrimaryEventToForm,
  buildEventGoalWizardInput,
  emptyEventGoalWizardForm,
  mapApiEventForWizard,
  sortEventsForGoalWizard,
  toggleEventId,
  validateEventGoalWizardForm,
  ymdToGoalDateIso,
  formatGoalValue,
} from '../eventGoalWizardModel';

describe('eventGoalWizard', () => {
  it('requires event selection for EVENT goals unless stub allowed', () => {
    const form = emptyEventGoalWizardForm('EVENT');
    form.title = 'A race';
    form.targetDate = '2026-10-15';
    expect(validateEventGoalWizardForm(form)).toMatch(/event/i);
    expect(validateEventGoalWizardForm(form, { allowEventDataStub: true })).toBeNull();
    form.eventIds = ['e1'];
    expect(validateEventGoalWizardForm(form)).toBeNull();
  });

  it('builds EVENT payload with eventData stub when no eventIds', () => {
    const form = emptyEventGoalWizardForm('EVENT');
    form.title = 'First marathon';
    form.targetDate = '2026-11-01';
    form.eventType = 'Marathon';
    const input = buildEventGoalWizardInput(form);
    expect(input.eventIds).toBeUndefined();
    expect(input.eventData).toEqual({
      title: 'First marathon',
      date: '2026-11-01T00:00:00.000Z',
      type: 'RACE',
      subType: 'Marathon',
    });
  });

  it('builds EVENT payload with eventIds (not eventData stub)', () => {
    const form = emptyEventGoalWizardForm('EVENT');
    form.title = 'Gran Fondo';
    form.targetDate = '2026-10-15';
    form.eventIds = ['ev-1', 'ev-2'];
    form.eventType = 'Gran Fondo';
    form.priority = 'HIGH';
    const input = buildEventGoalWizardInput(form, [
      {
        id: 'ev-2',
        title: 'Autumn GF',
        dateKey: '2026-10-15',
        distance: 120,
        elevation: 1500,
      },
    ]);
    expect(input.type).toBe('EVENT');
    expect(input.eventIds).toEqual(['ev-1', 'ev-2']);
    expect(input.eventId).toBe('ev-2');
    expect(input.eventData).toBeUndefined();
    expect(input.targetDate).toBe(ymdToGoalDateIso('2026-10-15'));
    expect(input.aiContext).toMatch(/Gran Fondo/);
    expect(input.distance).toBe(120);
  });

  it('builds BODY_COMPOSITION with weight_kg metric', () => {
    const form = emptyEventGoalWizardForm('BODY_COMPOSITION');
    form.title = 'Race weight';
    form.targetDate = '2026-12-01';
    form.startValue = '78';
    form.targetValue = '72';
    const input = buildEventGoalWizardInput(form);
    expect(input.metric).toBe('weight_kg');
    expect(input.startValue).toBe(78);
    expect(input.targetValue).toBe(72);
  });

  it('prefills from primary selected event', () => {
    const form = emptyEventGoalWizardForm('EVENT');
    const next = applyPrimaryEventToForm(
      form,
      [
        {
          id: 'e1',
          title: 'Local TT',
          dateKey: '2026-09-01',
          description: 'Club time trial',
          subType: 'Time Trial',
        },
      ],
      ['e1'],
    );
    expect(next.title).toBe('Local TT');
    expect(next.targetDate).toBe('2026-09-01');
    expect(next.description).toBe('Club time trial');
    expect(next.eventType).toBe('Time Trial');
  });

  it('toggles event ids', () => {
    expect(toggleEventId(['a'], 'b')).toEqual(['a', 'b']);
    expect(toggleEventId(['a', 'b'], 'a')).toEqual(['b']);
  });

  // CW-557: the wizard validates before it builds (EventGoalWizard.onSubmit), so a
  // comma decimal from a decimal-pad keyboard used to be rejected outright with
  // "Target value must be a number." — the athlete typed a valid number for their locale.
  describe('locale decimals (CW-557)', () => {
    function bodyCompForm(startValue: string, targetValue: string) {
      const form = emptyEventGoalWizardForm('BODY_COMPOSITION');
      form.title = 'Race weight';
      form.targetDate = '2026-12-01';
      form.startValue = startValue;
      form.targetValue = targetValue;
      return form;
    }

    it('accepts a comma decimal target and carries it through to the payload', () => {
      const form = bodyCompForm('78,25', '72,5');
      expect(validateEventGoalWizardForm(form)).toBeNull();
      const input = buildEventGoalWizardInput(form);
      expect(input.startValue).toBe(78.25);
      expect(input.targetValue).toBe(72.5);
    });

    it('accepts grouped input for PERFORMANCE start/target values', () => {
      const form = emptyEventGoalWizardForm('PERFORMANCE');
      form.title = 'Raise FTP';
      form.targetDate = '2026-12-01';
      form.startValue = '1 234,5';
      form.targetValue = '1.234,56';
      expect(validateEventGoalWizardForm(form)).toBeNull();
      const input = buildEventGoalWizardInput(form);
      expect(input.startValue).toBe(1234.5);
      expect(input.targetValue).toBe(1234.56);
    });

    it('accepts a comma decimal CONSISTENCY target', () => {
      const form = emptyEventGoalWizardForm('CONSISTENCY');
      form.title = 'Weekly hours';
      form.targetDate = '2026-12-01';
      form.targetValue = '8,5';
      expect(validateEventGoalWizardForm(form)).toBeNull();
      expect(buildEventGoalWizardInput(form).targetValue).toBe(8.5);
    });

    it('still rejects genuinely unparseable values with the existing messages', () => {
      expect(validateEventGoalWizardForm(bodyCompForm('78', 'abc'))).toBe(
        'Target value must be a number.',
      );
      expect(validateEventGoalWizardForm(bodyCompForm('abc', '72'))).toBe(
        'Start value must be a number.',
      );
      expect(validateEventGoalWizardForm(bodyCompForm('1,2,3', '72'))).toBe(
        'Start value must be a number.',
      );
    });

    it('treats blank values as absent rather than invalid', () => {
      const form = bodyCompForm('', '   ');
      expect(validateEventGoalWizardForm(form)).toBeNull();
      const input = buildEventGoalWizardInput(form);
      expect(input.startValue).toBeUndefined();
      expect(input.targetValue).toBeUndefined();
    });

    it('omits an unparseable value from the payload instead of sending NaN', () => {
      const input = buildEventGoalWizardInput(bodyCompForm('abc', 'abc'));
      expect(input.startValue).toBeUndefined();
      expect(input.targetValue).toBeUndefined();
    });
  });
});

describe('an event over several days', () => {
  const race = mapApiEventForWizard({
    id: 'e1',
    title: 'Stage race',
    date: '2026-07-17T00:00:00.000Z',
    endDate: '2026-07-20T00:00:00.000Z',
  })!;

  it('sets the target to its last day', () => {
    const form = applyPrimaryEventToForm(emptyEventGoalWizardForm('EVENT'), [race], ['e1']);
    expect(form.targetDate).toBe('2026-07-20');
  });

  it('counts as upcoming while it runs', () => {
    const past = mapApiEventForWizard({ id: 'e0', date: '2026-07-10T00:00:00.000Z' })!;
    const order = sortEventsForGoalWizard([past, race], '2026-07-19').map((event) => event.id);
    expect(order).toEqual(['e1', 'e0']);
  });
});

describe('changing the selected events', () => {
  const races = [
    { id: 'a', title: 'A', dateKey: '2026-09-01', description: 'Flat', subType: 'Time Trial' },
    { id: 'b', title: 'B', dateKey: '2026-10-01' },
  ];
  const start = emptyEventGoalWizardForm('EVENT');

  it('takes the date, type and description from the new race', () => {
    const first = applyPrimaryEventToForm(start, races, ['a']);
    expect(applyPrimaryEventToForm(first, races, ['b'])).toMatchObject({
      title: 'B',
      targetDate: '2026-10-01',
      description: '',
      eventType: 'Road Race',
    });
  });

  it('leaves nothing of a race that was taken back', () => {
    const first = applyPrimaryEventToForm(start, races, ['a']);
    expect(applyPrimaryEventToForm(first, races, [])).toEqual(start);
  });

  it('keeps a typed description', () => {
    const first = applyPrimaryEventToForm(start, races, ['a']);
    const typed = { ...first, description: 'My first one' };
    expect(applyPrimaryEventToForm(typed, races, ['b']).description).toBe('My first one');
  });
});

describe('a pace goal', () => {
  const pace = (targetValue: string) => ({
    ...emptyEventGoalWizardForm('PERFORMANCE'),
    title: 'Faster',
    targetDate: '2026-12-01',
    metric: '5k Pace (min/km)',
    targetValue,
  });

  it('is typed and shown in minutes and seconds', () => {
    expect(validateEventGoalWizardForm(pace('4:30'))).toBeNull();
    expect(buildEventGoalWizardInput(pace('4:30')).targetValue).toBe(4.5);
    expect(formatGoalValue(4.5, '5k Pace (min/km)')).toBe('4:30');
    expect(formatGoalValue(4.5, 'Hours')).toBe('4.5');
  });

  it('is refused when it is no pace', () => {
    expect(validateEventGoalWizardForm(pace('4.30'))).toMatch(/mm:ss/);
    expect(validateEventGoalWizardForm(pace('4:75'))).toMatch(/mm:ss/);
  });
});
