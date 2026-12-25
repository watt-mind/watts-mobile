import { describe, expect, it } from 'vitest';

import {
  confidenceBucket,
  confidenceFilledCount,
  fatigueSentimentFromLabel,
  formatDuration,
  heroToneForAction,
  mapRecommendationDetail,
  mapTodayPayload,
  normalizeConfidence,
  recoverySentimentFromLabel,
  recoverySentimentFromNumber,
  recoverySentimentFromValue,
  unfinishedAnalysis,
} from '../mapTodayPayload';
import type { ActivityRecommendationApi } from '../types';

describe('heroToneForAction', () => {
  it('maps known actions to train, rest, or modify', () => {
    expect(heroToneForAction('proceed')).toBe('train');
    expect(heroToneForAction('train')).toBe('train');
    expect(heroToneForAction('rest')).toBe('rest');
    expect(heroToneForAction('modify')).toBe('modify');
    expect(heroToneForAction('reduce_intensity')).toBe('modify');
  });

  it('falls back to train for unknown or empty actions', () => {
    expect(heroToneForAction(null)).toBe('train');
    expect(heroToneForAction(undefined)).toBe('train');
    expect(heroToneForAction('')).toBe('train');
    expect(heroToneForAction('surprise_me')).toBe('train');
  });
});

describe('confidence helpers', () => {
  it('normalizes unit and percent confidence', () => {
    expect(normalizeConfidence(null)).toBeNull();
    expect(normalizeConfidence(0.82)).toBe(0.82);
    expect(normalizeConfidence(85)).toBe(0.85);
    expect(normalizeConfidence(0)).toBe(0);
    expect(normalizeConfidence(100)).toBe(1);
  });

  it('buckets confidence for the three-dot indicator', () => {
    expect(confidenceBucket(null)).toBeNull();
    expect(confidenceBucket(0.2)).toBe('low');
    expect(confidenceBucket(0.44)).toBe('low');
    expect(confidenceBucket(0.45)).toBe('medium');
    expect(confidenceBucket(0.74)).toBe('medium');
    expect(confidenceBucket(0.75)).toBe('high');
    expect(confidenceBucket(85)).toBe('high');
  });

  it('maps buckets to filled-dot counts', () => {
    expect(confidenceFilledCount(null)).toBeNull();
    expect(confidenceFilledCount(0.3)).toBe(1);
    expect(confidenceFilledCount(0.5)).toBe(2);
    expect(confidenceFilledCount(0.9)).toBe(3);
  });
});

describe('mapTodayPayload', () => {
  it('maps null to an empty today view', () => {
    const view = mapTodayPayload(null);
    expect(view.recommendationId).toBeNull();
    expect(view.canAccept).toBe(false);
    expect(view.actionLabel).toBe('No recommendation yet');
  });

  it('maps a pending recommendation with modifications as acceptable', () => {
    const raw: ActivityRecommendationApi = {
      id: 'rec-1',
      recommendation: 'modify',
      reasoning: 'Legs need freshness',
      confidence: 0.82,
      userAccepted: false,
      analysisJson: {
        suggested_modifications: {
          description: 'Cut intervals by 20%',
          new_type: 'Ride',
        },
        recovery_context: {
          sleepScore: 78,
          hrv: 62,
          readiness: 7,
        },
      },
      plannedWorkout: {
        id: 'pw-1',
        title: 'Sweet Spot',
        type: 'Ride',
        durationSec: 5400,
        tss: 85,
        structuredWorkout: { steps: [{}, {}, {}] },
      },
    };

    const view = mapTodayPayload(raw);
    expect(view.recommendationId).toBe('rec-1');
    expect(view.actionLabel).toBe('Modify workout');
    expect(view.canAccept).toBe(true);
    expect(view.modificationSummary).toBe('Cut intervals by 20%');
    expect(view.plannedWorkout?.title).toBe('Sweet Spot');
    expect(view.plannedWorkout?.structureSummary).toBe('3 structured steps');
    expect(view.recovery.sleepLabel).toBe('78');
    expect(view.recovery.hrvLabel).toBe('62');
    expect(view.recovery.feelLabel).toBe('7');
    expect(view.recovery.sleepSentiment).toBe('good');
    expect(view.recovery.hrvSentiment).toBe('ok');
    expect(view.recovery.feelSentiment).toBe('good');
  });

  it('maps recovery_analysis labels and readiness into the glance strip', () => {
    const view = mapTodayPayload({
      id: 'rec-ra',
      recommendation: 'rest',
      analysisJson: {
        recovery_analysis: {
          sleep_quality: 'poor',
          hrv_status: 'green',
          fatigue_level: 'elevated',
          readiness_score: 4,
        },
      },
    });
    expect(view.recovery.sleepLabel).toBe('poor');
    expect(view.recovery.hrvLabel).toBe('green');
    expect(view.recovery.feelLabel).toBe('4');
    expect(view.recovery.sleepSentiment).toBe('poor');
    expect(view.recovery.hrvSentiment).toBe('good');
    expect(view.recovery.feelSentiment).toBe('poor');
  });

  it('disables accept when already accepted', () => {
    const view = mapTodayPayload({
      id: 'rec-2',
      recommendation: 'proceed',
      userAccepted: true,
      analysisJson: {
        suggested_modifications: { description: 'Keep as planned' },
      },
    });
    expect(view.canAccept).toBe(false);
    expect(view.userAccepted).toBe(true);
  });
});

describe('mapRecommendationDetail', () => {
  it('returns null for missing recommendation', () => {
    expect(mapRecommendationDetail(null)).toBeNull();
  });

  it('maps why, factors, original plan, and suggested changes', () => {
    const detail = mapRecommendationDetail({
      id: 'rec-detail',
      recommendation: 'rest',
      reasoning: 'Critically low sleep confirms rest.',
      confidence: 0.95,
      userAccepted: false,
      analysisJson: {
        key_factors: ['Planned rest day', 'Critically low sleep'],
        planned_workout: {
          original_title: 'Rest Day',
          original_duration_min: 0,
          original_tss: 0,
        },
        suggested_modifications: {
          new_title: 'Easy spin',
          new_duration_min: 45,
          new_tss: 30,
          description: 'Keep it easy',
        },
      },
    });

    expect(detail?.actionLabel).toBe('Rest day');
    expect(detail?.confidencePercent).toBe(95);
    expect(detail?.reasoning).toBe('Critically low sleep confirms rest.');
    expect(detail?.keyFactors).toEqual(['Planned rest day', 'Critically low sleep']);
    expect(detail?.recoveryAnalysis).toBeNull();
    expect(detail?.drivers.map((d) => d.value)).toEqual([
      'Planned rest day',
      'Critically low sleep',
    ]);
    expect(detail?.originalPlan).toEqual({
      title: 'Rest Day',
      durationMin: 0,
      tss: 0,
    });
    expect(detail?.suggestedChanges?.title).toBe('Easy spin');
    expect(detail?.canAccept).toBe(true);
  });

  it('maps recovery_analysis into detail drivers', () => {
    const detail = mapRecommendationDetail({
      id: 'rec-drivers',
      recommendation: 'rest',
      reasoning: 'Recovery calls for rest.',
      analysisJson: {
        recovery_analysis: {
          sleep_quality: 'poor',
          hrv_status: 'green',
          fatigue_level: 'elevated',
          readiness_score: 3,
        },
        key_factors: ['Planned rest day'],
      },
    });
    expect(detail?.recoveryAnalysis?.sleep_quality).toBe('poor');
    expect(detail?.drivers.map((d) => `${d.label ?? ''} ${d.value}`.trim())).toEqual([
      'Sleep quality poor',
      'HRV status green',
      'Fatigue elevated',
      'Readiness 3',
      'Planned rest day',
    ]);
  });

  it('falls back to linked planned workout for original plan', () => {
    const detail = mapRecommendationDetail({
      id: 'rec-fallback',
      recommendation: 'proceed',
      plannedWorkout: {
        id: 'pw-1',
        title: 'Endurance',
        durationSec: 3600,
        tss: 55,
      },
    });
    expect(detail?.originalPlan).toEqual({
      title: 'Endurance',
      durationMin: 60,
      tss: 55,
    });
  });
});

describe('formatDuration', () => {
  it('formats minutes and hours', () => {
    expect(formatDuration(null)).toBeNull();
    expect(formatDuration(1800)).toBe('30 min');
    expect(formatDuration(5400)).toBe('1h 30m');
    expect(formatDuration(7200)).toBe('2h');
  });
});

describe('recovery sentiment helpers', () => {
  it('maps status words to good/ok/poor', () => {
    expect(recoverySentimentFromLabel('green')).toBe('good');
    expect(recoverySentimentFromLabel('Excellent recovery')).toBe('good');
    expect(recoverySentimentFromLabel('moderate')).toBe('ok');
    expect(recoverySentimentFromLabel('yellow')).toBe('ok');
    expect(recoverySentimentFromLabel('poor')).toBe('poor');
    expect(recoverySentimentFromLabel('under-recovered')).toBe('poor');
    expect(recoverySentimentFromLabel('7.5h')).toBeNull();
    expect(recoverySentimentFromLabel(null)).toBeNull();
  });

  it('buckets numeric scores on 0–10 and 0–100 scales', () => {
    expect(recoverySentimentFromNumber(8)).toBe('good');
    expect(recoverySentimentFromNumber(5.5)).toBe('ok');
    expect(recoverySentimentFromNumber(3)).toBe('poor');
    expect(recoverySentimentFromNumber(82)).toBe('good');
    expect(recoverySentimentFromNumber(60)).toBe('ok');
    expect(recoverySentimentFromNumber(40)).toBe('poor');
    expect(recoverySentimentFromNumber(null)).toBeNull();
  });

  it('accepts numeric strings and mixed values', () => {
    expect(recoverySentimentFromValue('78')).toBe('good');
    expect(recoverySentimentFromValue('green')).toBe('good');
    expect(recoverySentimentFromValue(6)).toBe('ok');
    expect(recoverySentimentFromValue(null)).toBeNull();
  });

  it('inverts fatigue wording for feel', () => {
    expect(fatigueSentimentFromLabel('high')).toBe('poor');
    expect(fatigueSentimentFromLabel('elevated')).toBe('poor');
    expect(fatigueSentimentFromLabel('low')).toBe('good');
    expect(fatigueSentimentFromLabel('moderate')).toBe('ok');
  });
});

describe('unfinished analysis', () => {
  const placeholder = { id: 'rec-1', recommendation: 'proceed', reasoning: 'Pending' };

  it.each(['PENDING', 'PROCESSING', 'FAILED'])('shows no advice while it is %s', (status) => {
    const raw = { ...placeholder, status } as ActivityRecommendationApi;
    expect(mapTodayPayload(raw)).toMatchObject({
      recommendationId: null,
      action: null,
      rationale: null,
      canAccept: false,
    });
    expect(mapRecommendationDetail(raw)).toBeNull();
  });

  it('shows a finished one, also from servers that send no status', () => {
    for (const status of ['COMPLETED', undefined]) {
      const raw = { ...placeholder, status } as ActivityRecommendationApi;
      expect(mapTodayPayload(raw).action).toBe('proceed');
    }
  });
});

describe('unfinishedAnalysis', () => {
  const now = Date.parse('2026-12-24T08:10:00Z');
  const at = (status: string, createdAt: string) =>
    unfinishedAnalysis({ id: 'rec-1', status, createdAt } as ActivityRecommendationApi, now);

  it('tells a running analysis from one that failed or died', () => {
    expect(at('PROCESSING', '2026-12-24T08:09:00Z')).toBe('running');
    expect(at('PROCESSING', '2026-12-24T07:00:00Z')).toBe('failed');
    expect(at('FAILED', '2026-12-24T08:09:00Z')).toBe('failed');
    expect(at('COMPLETED', '2026-12-24T08:09:00Z')).toBeNull();
    expect(unfinishedAnalysis(null, now)).toBeNull();
  });
});

it('shows dismissed advice as none, not as an analysis under way', () => {
  const raw = {
    id: 'rec-1',
    status: 'DISMISSED',
    recommendation: null,
    createdAt: new Date().toISOString(),
    plannedWorkout: { id: 'p1', title: 'Tempo ride' },
  } as ActivityRecommendationApi;
  expect(unfinishedAnalysis(raw)).toBeNull();
  expect(mapTodayPayload(raw)).toMatchObject({
    recommendationId: null,
    actionLabel: 'No recommendation yet',
    plannedWorkout: { id: 'p1' },
  });
});

describe('a recommendation whose workout moved to another day', () => {
  const advice = (plannedDate: string) =>
    ({
      id: 'r1',
      date: '2026-07-19T00:00:00.000Z',
      status: 'COMPLETED',
      recommendation: 'modify',
      reasoning: 'Take it easy.',
      analysisJson: { suggested_modifications: { description: 'Shorter' } },
      plannedWorkout: { id: 'p1', title: 'Long ride', date: plannedDate },
    }) as unknown as ActivityRecommendationApi;

  it('neither shows it as today’s session nor offers to change it', () => {
    const moved = mapTodayPayload(advice('2026-07-21T00:00:00.000Z'));
    expect(moved.plannedWorkout).toBeNull();
    expect(moved.canAccept).toBe(false);
    expect(mapRecommendationDetail(advice('2026-07-21T00:00:00.000Z'))?.canAccept).toBe(false);
  });

  it('keeps both while the workout is on the same day', () => {
    const same = mapTodayPayload(advice('2026-07-19T00:00:00.000Z'));
    expect(same.plannedWorkout?.id).toBe('p1');
    expect(same.canAccept).toBe(true);
  });
});

describe('a recommendation whose workout is already settled', () => {
  const advice = (settled: object): ActivityRecommendationApi => ({
    id: 'r1',
    status: 'COMPLETED',
    recommendation: 'modify',
    analysisJson: { suggested_modifications: { description: 'Shorter' } },
    plannedWorkout: { id: 'p1', title: 'Long ride', ...settled },
  });

  it.each([
    ['Skipped', { completionStatus: 'SKIPPED' }],
    ['Completed', { completionStatus: 'COMPLETED' }],
    ['Completed', { completed: true, completionStatus: 'PENDING' }],
  ])('shows it as %s and offers no change', (label, settled) => {
    const view = mapTodayPayload(advice(settled));
    expect(view).toMatchObject({ canAccept: false, modificationSummary: null });
    expect(view.plannedWorkout?.settledLabel).toBe(label);
    expect(mapRecommendationDetail(advice(settled))?.canAccept).toBe(false);
  });

  it('offers the change while it is still to do', () => {
    const view = mapTodayPayload(advice({ completionStatus: 'PENDING', completed: false }));
    expect(view.canAccept).toBe(true);
    expect(view.plannedWorkout?.settledLabel).toBeNull();
  });
});
