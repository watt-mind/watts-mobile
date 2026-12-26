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
  convertGoalValues,
  formatGoalValue,
  goalMetricLabel,
  STORED_GOAL_UNITS,
} from '../eventGoalWizardModel';

describe('eventGoalWizard', () => {
  it('requires event selection for EVENT goals unless stub allowed', () => {
    const form = emptyEventGoalWizardForm('EVENT');
    form.title = 'A race';
    form.targetDate = '2026-10-15';
    expect(validateEventGoalWizardForm(form)?.message).toMatch(/event/i);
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
      expect(validateEventGoalWizardForm(bodyCompForm('78', 'abc'))).toEqual({
        field: 'targetValue',
        message: 'Target value must be a number.',
      });
      expect(validateEventGoalWizardForm(bodyCompForm('abc', '72'))?.message).toBe(
        'Start value must be a number.',
      );
      expect(validateEventGoalWizardForm(bodyCompForm('1,2,3', '72'))?.message).toBe(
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
      eventType: '',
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

const MILES_AND_POUNDS = { weightUnits: 'Pounds', distanceUnits: 'Miles' } as const;

describe('a race type', () => {
  const form = { ...emptyEventGoalWizardForm('EVENT'), title: 'My race', targetDate: '2027-05-01' };

  it('is sent only when the athlete picked one', () => {
    const input = buildEventGoalWizardInput({ ...form, eventIds: ['e1'] }, [
      { id: 'e1', title: 'My race', dateKey: '2027-05-01' },
    ]);
    expect(input).not.toHaveProperty('eventType');
    expect(input.aiContext).not.toMatch(/Race Type/);
    expect(buildEventGoalWizardInput(form).eventData?.subType).toBeUndefined();
    expect(buildEventGoalWizardInput({ ...form, eventType: 'Gravel' }).eventType).toBe('Gravel');
  });

  it('is marked as chosen when it differs from that of the event', () => {
    const events = [
      { id: 'e1', title: 'My race', dateKey: '2027-05-01', subType: 'Gravel' },
      { id: 'e2', title: 'Club race', dateKey: '2027-05-01' },
    ];
    const prefilled = applyPrimaryEventToForm(form, events, ['e1']);
    expect(prefilled.eventType).toBe('Gravel');
    expect(buildEventGoalWizardInput(prefilled, events)).not.toHaveProperty('raceTypeChosen');

    const picked = { ...prefilled, eventType: 'Marathon' };
    expect(buildEventGoalWizardInput(picked, events)).toMatchObject({
      eventType: 'Marathon',
      raceTypeChosen: true,
    });
    const untyped = { ...picked, eventIds: ['e2'] };
    expect(buildEventGoalWizardInput(untyped, events).raceTypeChosen).toBe(true);
    const cleared = { ...prefilled, eventType: '' };
    expect(buildEventGoalWizardInput(cleared, events)).not.toHaveProperty('raceTypeChosen');
  });

  it('belongs to an event, and no field is to blame when that is missing', () => {
    expect(validateEventGoalWizardForm(form)).toEqual({
      message: 'Select at least one upcoming event for an event goal.',
    });
  });
});

describe('a weight goal in pounds', () => {
  const form = {
    ...emptyEventGoalWizardForm('BODY_COMPOSITION'),
    title: 'Race weight',
    targetDate: '2026-12-01',
    startValue: '140',
    targetValue: '133',
  };
  const units = MILES_AND_POUNDS;

  it('is stored in kilograms and shown in pounds', () => {
    const input = buildEventGoalWizardInput(form, [], units);
    expect(input.startValue).toBeCloseTo(63.503, 3);
    expect(input.targetValue).toBeCloseTo(60.328, 3);
    expect(formatGoalValue(input.targetValue!, input, units)).toBe('133 lbs');
    expect(formatGoalValue(60, { type: 'PERFORMANCE', metric: 'weight' }, STORED_GOAL_UNITS)).toBe(
      '60 kg',
    );
    expect(goalMetricLabel(input, units)).toBe('Weight');
  });

  it('says which weights are possible in pounds', () => {
    expect(validateEventGoalWizardForm(form, { units })).toBeNull();
    expect(validateEventGoalWizardForm({ ...form, targetValue: '1330' }, { units })).toEqual({
      field: 'targetValue',
      message: 'Weight: enter a value from 44.1 to 771.6 lbs.',
    });
  });

  it('keeps what was typed before the units were known', () => {
    const typed = { ...form, startValue: '', targetValue: '60' };
    expect(convertGoalValues(typed, STORED_GOAL_UNITS, units)).toMatchObject({
      startValue: '',
      targetValue: '132.3',
    });
  });
});

it('refuses a deadline in the past and more than fits in a week', () => {
  const form = {
    ...emptyEventGoalWizardForm('CONSISTENCY'),
    title: 'Ride more',
    targetDate: '2026-12-01',
    targetValue: '200',
  };
  expect(validateEventGoalWizardForm(form, { today: '2026-12-02' })?.field).toBe('targetDate');
  expect(validateEventGoalWizardForm(form)?.message).toBe('Enter a value of at most 168.');
  expect(validateEventGoalWizardForm({ ...form, targetValue: '0' })?.message).toBe(
    'Enter a value above zero.',
  );
});

describe('a pace goal', () => {
  const paceGoal = { type: 'PERFORMANCE', metric: '5k Pace (min/km)' };

  it('is typed and shown per mile for athletes who use miles', () => {
    const input = buildEventGoalWizardInput(pace('8:03'), [], MILES_AND_POUNDS);
    expect(input.metric).toBe('5k Pace (min/km)');
    expect(input.targetValue).toBeCloseTo(5.002, 3);
    expect(formatGoalValue(input.targetValue!, input, MILES_AND_POUNDS)).toBe('8:03/mi');
    expect(goalMetricLabel(input, MILES_AND_POUNDS)).toBe('5k Pace (min/mi)');
    expect(goalMetricLabel(input, STORED_GOAL_UNITS)).toBe('5k Pace (min/km)');
  });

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
    expect(formatGoalValue(4.5, paceGoal, STORED_GOAL_UNITS)).toBe('4:30/km');
    expect(formatGoalValue(4.5, { type: 'CONSISTENCY', metric: 'Hours' }, STORED_GOAL_UNITS)).toBe(
      '4.5',
    );
  });

  it('is refused when it is no pace', () => {
    expect(validateEventGoalWizardForm(pace('4.30'))?.message).toMatch(/mm:ss/);
    expect(validateEventGoalWizardForm(pace('4:75'))?.message).toMatch(/mm:ss/);
  });
});

it('asks for the weekly target of a consistency goal', () => {
  const form = {
    ...emptyEventGoalWizardForm('CONSISTENCY'),
    title: 'Ride more',
    targetDate: '2026-12-01',
  };
  expect(validateEventGoalWizardForm(form)).toEqual({
    field: 'targetValue',
    message: 'Enter a target per week.',
  });
});
