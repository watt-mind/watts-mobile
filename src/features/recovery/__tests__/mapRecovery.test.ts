import { describe, expect, it } from 'vitest';

import {
  applyTimePreset,
  eventTimeError,
  clampDescription,
  filterActiveToday,
  formFromRecoveryItem,
  fromLocalDateTimeValue,
  isLocalTimestampValid,
  parseRecoveryContextList,
  recoveryHistory,
  recoveryItemHref,
  recoveryItemOption,
  recoveryItemTitle,
  toJourneyPayload,
} from '../mapRecovery';
import { optionById, severityValueFromPreset } from '../taxonomy';
import type { RecoveryContextItem } from '../types';

describe('taxonomy map', () => {
  it('maps illness to FATIGUE + WELLNESS_CHECK', () => {
    const option = optionById('illness');
    expect(option.category).toBe('FATIGUE');
    expect(option.eventType).toBe('WELLNESS_CHECK');
  });

  it('maps general note to RECOVERY_NOTE', () => {
    const option = optionById('note');
    expect(option.eventType).toBe('RECOVERY_NOTE');
  });

  it('uses web severity presets', () => {
    expect(severityValueFromPreset('mild')).toBe(3);
    expect(severityValueFromPreset('moderate')).toBe(6);
    expect(severityValueFromPreset('severe')).toBe(9);
  });
});

describe('toJourneyPayload', () => {
  it('builds ISO payload from form values', () => {
    const payload = toJourneyPayload({
      optionId: 'illness',
      severityPreset: 'moderate',
      timePreset: 'custom',
      localTimestamp: '2026-07-19T08:30',
      description: '  fever overnight  ',
    });

    expect(payload.category).toBe('FATIGUE');
    expect(payload.eventType).toBe('WELLNESS_CHECK');
    expect(payload.severity).toBe(6);
    expect(payload.description).toBe('fever overnight');
    expect(payload.timestamp).toMatch(/^\d{4}-\d{2}-\d{2}T/);
  });

  it('omits empty description', () => {
    const payload = toJourneyPayload({
      optionId: 'fatigue',
      severityPreset: 'mild',
      timePreset: 'now',
      localTimestamp: applyTimePreset('now'),
      description: '   ',
    });
    expect(payload.description).toBeUndefined();
  });

  it('throws instead of silently defaulting to now when the custom timestamp is invalid', () => {
    expect(() =>
      toJourneyPayload({
        optionId: 'fatigue',
        severityPreset: 'mild',
        timePreset: 'custom',
        localTimestamp: 'not-a-date',
        description: '',
      }),
    ).toThrow();

    expect(() =>
      toJourneyPayload({
        optionId: 'fatigue',
        severityPreset: 'mild',
        timePreset: 'custom',
        // Calendar-invalid: February has no 30th day.
        localTimestamp: '2026-02-30T10:00',
        description: '',
      }),
    ).toThrow();
  });
});

describe('fromLocalDateTimeValue / isLocalTimestampValid', () => {
  it('parses a well-formed local datetime', () => {
    const parsed = fromLocalDateTimeValue('2026-07-19T08:30');
    expect(parsed).not.toBeNull();
    expect(parsed?.getFullYear()).toBe(2026);
    expect(parsed?.getMonth()).toBe(6);
    expect(parsed?.getDate()).toBe(19);
    expect(parsed?.getHours()).toBe(8);
    expect(parsed?.getMinutes()).toBe(30);
    expect(isLocalTimestampValid('2026-07-19T08:30')).toBe(true);
  });

  it('rejects free-text / malformed input instead of defaulting to now', () => {
    expect(fromLocalDateTimeValue('whenever')).toBeNull();
    expect(fromLocalDateTimeValue('')).toBeNull();
    expect(fromLocalDateTimeValue('07/19/2026 8:30am')).toBeNull();
    expect(isLocalTimestampValid('whenever')).toBe(false);
  });

  it('rejects calendar-invalid dates', () => {
    expect(fromLocalDateTimeValue('2026-02-30T10:00')).toBeNull();
    expect(fromLocalDateTimeValue('2026-13-01T00:00')).toBeNull();
    expect(fromLocalDateTimeValue('2026-07-19T25:00')).toBeNull();
  });
});

describe('clampDescription', () => {
  it('trims and caps at 500', () => {
    const long = `${'a'.repeat(510)}`;
    expect(clampDescription(long).length).toBe(500);
  });
});

describe('filterActiveToday', () => {
  const journey: RecoveryContextItem = {
    id: '1',
    sourceRecordId: 'src-1',
    kind: 'journey_event',
    sourceType: 'manual_event',
    label: 'Fatigue',
    description: null,
    severity: 6,
    // Point-in-time: UTC date is Jul 19, but local (device TZ) may be Jul 20.
    startAt: '2026-07-19T23:30:00.000Z',
    endAt: '2026-07-19T23:30:00.000Z',
    editable: true,
    deletable: true,
    origin: 'Manual',
    category: 'FATIGUE',
  };

  const wellness: RecoveryContextItem = {
    id: '2',
    sourceRecordId: 'src-2',
    kind: 'wellness',
    sourceType: 'imported',
    label: 'Illness',
    description: null,
    severity: null,
    startAt: '2026-07-18T00:00:00.000Z',
    endAt: '2026-07-20T00:00:00.000Z',
    editable: false,
    deletable: false,
    origin: 'Imported',
    category: 'illness',
  };

  it('moves symptom instants but keeps date-only wellness on the recorded day', () => {
    const late = { ...journey, startAt: '2026-07-20T23:15:00Z' };
    expect(filterActiveToday([late, wellness], '2026-07-21', 'Europe/Berlin')).toEqual([late]);
    expect(filterActiveToday([late, wellness], '2026-07-20', 'America/Denver')).toEqual([
      late,
      wellness,
    ]);
    expect(fromLocalDateTimeValue('2026-03-29T02:15', 'Europe/Berlin')).toBeNull();
    expect(applyTimePreset('yesterday', new Date(late.startAt), 'Europe/Berlin')).toBe(
      '2026-07-20T09:00',
    );
  });
  it('includes wellness ranges by UTC calendar day', () => {
    expect(filterActiveToday([wellness], '2026-07-19')).toHaveLength(1);
    expect(filterActiveToday([wellness], '2026-07-21')).toHaveLength(0);
  });

  it('includes journey events on their local calendar day', () => {
    const localDay = new Date(journey.startAt);
    const y = localDay.getFullYear();
    const m = String(localDay.getMonth() + 1).padStart(2, '0');
    const d = String(localDay.getDate()).padStart(2, '0');
    const todayLocal = `${y}-${m}-${d}`;
    expect(filterActiveToday([journey], todayLocal)).toHaveLength(1);
  });

  it('excludes journey events on other local days', () => {
    expect(filterActiveToday([journey], '2099-01-01')).toHaveLength(0);
  });
});

describe('recoveryItemOption', () => {
  const serverItem = (over: Partial<RecoveryContextItem>): RecoveryContextItem => ({
    id: 'evt-1',
    sourceRecordId: 'rec-1',
    kind: 'journey_event',
    sourceType: 'manual_event',
    label: 'Recovery context',
    description: null,
    severity: 5,
    startAt: '2026-07-19T08:00:00.000Z',
    endAt: '2026-07-19T08:00:00.000Z',
    editable: true,
    deletable: true,
    origin: 'Manual',
    category: null,
    ...over,
  });

  it('resolves GI issues from category + eventType, not the free-text label', () => {
    const option = recoveryItemOption(
      serverItem({
        label: 'Stomach trouble on the long ride',
        category: 'GI_DISTRESS',
        metadata: { eventType: 'SYMPTOM' },
      }),
    );
    expect(option.id).toBe('gi');
    expect(option.icon).toBe('flower');
    expect(option.id).not.toBe('illness');
  });

  it('resolves cramping without matching on the label', () => {
    const option = recoveryItemOption(
      serverItem({
        label: 'Calf cramps in the final hour',
        category: 'CRAMPING',
        metadata: { eventType: 'SYMPTOM' },
      }),
    );
    expect(option.id).toBe('cramping');
    expect(option.id).not.toBe('illness');
  });

  it('resolves mood from a wellness check', () => {
    const option = recoveryItemOption(
      serverItem({
        label: 'Feeling stressed about work',
        category: 'MOOD',
        metadata: { eventType: 'WELLNESS_CHECK' },
      }),
    );
    expect(option.id).toBe('mood');
    expect(option.id).not.toBe('illness');
  });

  it('falls back to the category match when eventType is missing', () => {
    const option = recoveryItemOption(serverItem({ label: 'Bad night', category: 'SLEEP' }));
    expect(option.id).toBe('sleep');
  });

  it('ignores a non-string metadata.eventType', () => {
    const option = recoveryItemOption(
      serverItem({ label: 'Dizzy spells', category: 'DIZZINESS', metadata: { eventType: 42 } }),
    );
    expect(option.id).toBe('dizziness');
  });

  it('returns a stable option when category is null and metadata is absent', () => {
    const option = recoveryItemOption(serverItem({ label: 'Unknown context', category: null }));
    expect(option).toBeDefined();
    expect(option.id).toBe('illness');
    expect(option.icon).toBeTruthy();
  });

  it('agrees with formFromRecoveryItem — one lookup path', () => {
    const item = serverItem({
      label: 'Hungry, underfueled',
      category: 'HUNGER',
      metadata: { eventType: 'SYMPTOM' },
    });
    expect(formFromRecoveryItem(item).optionId).toBe(recoveryItemOption(item).id);
    expect(recoveryItemOption(item).id).toBe('hunger');
  });
});

describe('parseRecoveryContextList', () => {
  it('parses valid rows and drops junk', () => {
    const items = parseRecoveryContextList([
      {
        id: 'a',
        sourceRecordId: 's',
        kind: 'journey_event',
        sourceType: 'manual_event',
        label: 'Illness',
        description: null,
        severity: 3,
        startAt: '2026-07-19T00:00:00.000Z',
        endAt: '2026-07-19T23:59:59.000Z',
        editable: true,
        deletable: true,
        origin: 'Manual',
        category: 'FATIGUE',
        metadata: { eventType: 'WELLNESS_CHECK' },
      },
      { nope: true },
    ]);
    expect(items).toHaveLength(1);
    expect(formFromRecoveryItem(items[0]!).optionId).toBe('illness');
  });
});

describe('editing an event', () => {
  const item: RecoveryContextItem = {
    id: 'journey:1',
    sourceRecordId: '1',
    kind: 'journey_event',
    sourceType: 'manual_event',
    label: 'Sleep 10/10',
    description: 'Logged manually',
    severity: 10,
    startAt: '2026-07-19T06:30:42.123Z',
    endAt: '2026-07-19T06:30:42.123Z',
    editable: true,
    deletable: true,
    origin: 'Logged manually',
    category: 'SLEEP',
    metadata: { eventType: 'SYMPTOM' },
  };

  it('sends fields that were left alone as they were', () => {
    const form = formFromRecoveryItem(item);
    expect(form.description).toBe('');
    expect(toJourneyPayload({ ...form, description: 'Hot night' })).toEqual({
      timestamp: '2026-07-19T06:30:42.123Z',
      eventType: 'SYMPTOM',
      category: 'SLEEP',
      severity: 10,
      description: 'Hot night',
    });
  });

  it('sends what was changed, and an emptied description', () => {
    const form = formFromRecoveryItem({ ...item, description: 'Hot night' });
    const payload = toJourneyPayload({
      ...form,
      severityPreset: 'mild',
      optionId: 'mood',
      description: '',
    });
    expect(payload).toMatchObject({ severity: 3, category: 'MOOD', description: null });
  });

  it('opens a daily check-in on its own screen', () => {
    expect(recoveryItemHref(item)).toBe('/(app)/recovery-event?id=1');
    expect(recoveryItemHref({ ...item, kind: 'daily_checkin' })).toBe('/(app)/daily-checkin');
  });
});

describe('earlier today', () => {
  it.each([
    [new Date(2026, 6, 20, 15, 0), '2026-07-20T08:00'],
    [new Date(2026, 6, 20, 6, 30), '2026-07-20T05:30'],
    [new Date(2026, 6, 20, 0, 20), '2026-07-20T00:00'],
  ])('at %s is %s', (now, expected) => {
    expect(applyTimePreset('earlier-today', now)).toBe(expected);
  });
});

describe('what the server words in English', () => {
  const event = {
    id: 'recovery:journey:e1',
    sourceRecordId: 'e1',
    kind: 'journey_event',
    sourceType: 'manual_event',
    label: 'Illness 9/10',
    description: 'Logged manually',
    severity: 9,
    startAt: '2026-07-20T08:00:00.000Z',
    endAt: '2026-07-20T08:00:00.000Z',
    origin: 'Logged manually',
    category: 'FATIGUE',
    metadata: { eventType: 'WELLNESS_CHECK' },
  };
  const checkin = {
    ...event,
    id: 'recovery:checkin:c1',
    sourceRecordId: 'c1',
    kind: 'daily_checkin',
    sourceType: 'daily_checkin',
    label: 'Daily check-in',
    description: 'Submitted via daily check-in',
    severity: null,
    category: null,
  };

  it('names the severity once and leaves out the default text', () => {
    const [item] = parseRecoveryContextList([event]);
    expect(recoveryItemTitle(item!)).toBe(`${optionById('illness').title} · 9/10`);
    expect(item!.description).toBeNull();
  });

  it('leaves out a coach check-in that nobody answered', () => {
    const questions = [{ text: 'Slept well?', answer: null }];
    expect(parseRecoveryContextList([checkin])).toEqual([]);
    expect(parseRecoveryContextList([{ ...checkin, rawAnswerSummary: questions }])).toEqual([]);
  });

  it('shows the answers of a coach check-in', () => {
    const questions = [{ text: 'Slept well?', answer: 'YES' }];
    const [item] = parseRecoveryContextList([
      { ...checkin, rawAnswerSummary: questions, userNotes: 'Tired' },
    ]);
    expect(item!.description).toMatch(/^Slept well\?: yes · Tired$/i);
  });

  it('lists past events newest first, without check-ins', () => {
    const older = { ...event, id: 'x', sourceRecordId: 'e0', startAt: '2026-06-01T08:00:00.000Z' };
    const answered = { ...checkin, userNotes: 'Tired', rawAnswerSummary: [] };
    const items = parseRecoveryContextList([older, answered, event]);
    expect(recoveryHistory(items).map((item) => item.sourceRecordId)).toEqual(['e1', 'e0']);
  });
});

describe('eventTimeError', () => {
  const now = new Date(2026, 6, 20, 12, 0);

  it('takes a time as it is typed', () => {
    expect(eventTimeError({ localTimestamp: '2026-07-20T7:30' }, now)).toBeNull();
  });

  it('explains what is wrong', () => {
    expect(eventTimeError({ localTimestamp: '2026-07-20Tnoonish' }, now)).toContain('7:30');
    expect(eventTimeError({ localTimestamp: '2026-07-20T12:01' }, now)).toContain('future');
  });
});
