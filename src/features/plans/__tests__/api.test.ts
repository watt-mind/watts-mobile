import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  activatePlan,
  extractFirstWeekPreview,
  followPlanJob,
  generateFirstWeekPreview,
  initializePlan,
  PlanConflictError,
} from '../api';
import type { PlanInitializeResult } from '../types';

const { apiFetch } = vi.hoisted(() => ({ apiFetch: vi.fn() }));

vi.mock('@/src/api/client', () => ({ apiFetch }));

const initialized: PlanInitializeResult = {
  planId: 'plan-1',
  plan: {
    id: 'plan-1',
    blocks: [{ id: 'block-1', weeks: [{ id: 'week-1', workouts: [] }] }],
  },
};

describe('plan preview', () => {
  beforeEach(() => {
    apiFetch.mockReset();
    vi.useFakeTimers();
  });

  afterEach(() => vi.useRealTimers());

  it('requests a real generated week and polls the draft plan', async () => {
    apiFetch
      .mockResolvedValueOnce(new Response(JSON.stringify({ jobId: 'run-1' }), { status: 200 }))
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            id: 'plan-1',
            blocks: [
              {
                id: 'block-1',
                weeks: [
                  {
                    id: 'generated-week',
                    workouts: [
                      {
                        id: 'workout-1',
                        title: 'Aerobic ride',
                        date: '2026-07-22T00:00:00.000Z',
                        durationSec: 3600,
                      },
                    ],
                  },
                ],
              },
            ],
          }),
          { status: 200 },
        ),
      );

    const resultPromise = generateFirstWeekPreview(initialized, { pollMs: 1, timeoutMs: 100 });
    await vi.advanceTimersByTimeAsync(1);
    const result = await resultPromise;

    expect(result).toMatchObject([{ id: 'workout-1', duration: 60 }]);
    expect(apiFetch).toHaveBeenNthCalledWith(1, '/api/plans/generate-ai-week', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ blockId: 'block-1', weekId: 'week-1', preview: true }),
    });
    expect(apiFetch).toHaveBeenNthCalledWith(2, '/api/plans/plan-1');
  });

  it('maps durationSec from server plan detail responses', () => {
    const preview = extractFirstWeekPreview({
      ...initialized,
      plan: {
        ...initialized.plan!,
        blocks: [{ weeks: [{ workouts: [{ title: 'Run', durationSec: 2700 }] }] }],
      },
    });
    expect(preview[0]?.duration).toBe(45);
  });
});

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });
const sent = () => apiFetch.mock.calls.map(([, init]) => JSON.parse(init.body));

describe('a preview job that ends without workouts', () => {
  beforeEach(() => {
    apiFetch.mockReset();
    vi.useFakeTimers();
  });

  afterEach(() => vi.useRealTimers());

  async function previewError(status: object) {
    apiFetch.mockImplementation(async (path: string) => {
      if (path === '/api/plans/generate-ai-week') return json({ jobId: 'run-1' });
      return json(path.startsWith('/api/plans/status') ? status : initialized.plan);
    });
    const result = generateFirstWeekPreview(initialized, { pollMs: 10 }).catch((err) => err);
    await vi.advanceTimersByTimeAsync(50);
    return Promise.race([result, Promise.resolve('still polling')]);
  }

  it('reports a failed job at once', async () => {
    expect(await previewError({ status: 'FAILED' })).toBeInstanceOf(Error);
  });

  it('reports a finished job that left the week empty', async () => {
    const error = await previewError({ status: 'COMPLETED', completed: true });
    expect(error).toMatchObject({ message: expect.stringMatching(/No workouts were generated/) });
  });
});

describe('a preview of a plan that was activated in the meantime', () => {
  beforeEach(() => apiFetch.mockReset());

  it('is not requested when the plan says so, whatever the server would do', async () => {
    const active = { planId: 'plan-1', plan: { ...initialized.plan!, status: 'ACTIVE' } };
    await expect(generateFirstWeekPreview(active)).rejects.toBeInstanceOf(PlanConflictError);
    expect(apiFetch).not.toHaveBeenCalled();
  });

  it('ends when the server refuses it', async () => {
    apiFetch.mockResolvedValue(json({}, 409));
    await expect(generateFirstWeekPreview(initialized)).rejects.toBeInstanceOf(PlanConflictError);
    expect(apiFetch).toHaveBeenCalledOnce();
  });
});

describe('followPlanJob', () => {
  const COMPLETED = { status: 'COMPLETED', completed: true };

  it.each([
    ['done', { ...COMPLETED, output: { success: true } }],
    ['failed', { ...COMPLETED, output: { success: false, reason: 'QUOTA_EXCEEDED' } }],
    ['failed', { status: 'CRASHED', completed: true }],
    ['unknown', { ...COMPLETED, output: { success: false, stale: true } }],
  ])('is %s after %o', async (outcome, status) => {
    apiFetch.mockResolvedValue(json(status));
    expect(await followPlanJob('run-1')).toBe(outcome);
  });

  it('goes on after a lost connection, but not when the job is not there', async () => {
    apiFetch.mockReset();
    apiFetch
      .mockRejectedValueOnce(new TypeError('Network request failed'))
      .mockResolvedValueOnce(json({}, 502))
      .mockResolvedValueOnce(json(COMPLETED));
    expect(await followPlanJob('run-1', { pollMs: 1 })).toBe('done');
    apiFetch.mockResolvedValue(json({}, 404));
    expect(await followPlanJob('run-1', { pollMs: 1 })).toBe('unknown');
  });
});

describe('initializePlan', () => {
  const input = {
    startDate: '2026-07-20',
    endDate: '2026-08-16',
    goalId: 'g1',
  } as Parameters<typeof initializePlan>[0];

  beforeEach(() => apiFetch.mockReset());

  it('sends calendar days, whatever the zone of the phone', async () => {
    apiFetch.mockResolvedValueOnce(json(initialized));
    await initializePlan(input);
    expect(sent()).toEqual([{ ...input, endDate: '2026-08-16T00:00:00.000Z' }]);
  });

  it('sends instants to a server that refuses a plain day', async () => {
    apiFetch.mockResolvedValueOnce(json({}, 400)).mockResolvedValueOnce(json(initialized));
    await initializePlan(input);
    expect(sent()[1]).toEqual({
      ...input,
      startDate: new Date(2026, 6, 20).toISOString(),
      endDate: new Date(2026, 7, 16, 23, 59, 59).toISOString(),
    });
  });
});

describe('activatePlan', () => {
  it('returns the job when the server names it, and works without a body', async () => {
    apiFetch.mockReset();
    apiFetch.mockResolvedValueOnce(json({ success: true, jobId: 'run-1' }));
    expect((await activatePlan('plan-1')).jobId).toBe('run-1');
    apiFetch.mockResolvedValueOnce(new Response(null, { status: 200 }));
    expect((await activatePlan('plan-1')).jobId).toBeUndefined();
  });
});
