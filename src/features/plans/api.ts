import { apiFetch } from '@/src/api/client';
import { ApiError, httpStatus } from '@/src/api/errors';
import { t } from '@/src/i18n';
import { ymdToLocalEndOfDayIso, ymdToLocalStartOfDayIso, ymdToWireDate } from '@/src/lib/wireDate';

import { type JobPollOptions, pollUntilDone } from './jobPoller';
import type {
  ActivePlanApi,
  ActivePlanResponse,
  BlockCreateInput,
  BlockPatchInput,
  PlanAdaptationType,
  PlanInitializeInput,
  PlanInitializeResult,
  PlannedWorkoutPreview,
  ReplanBlockInput,
  WeekTuneInput,
} from './types';

const PLAN_JOB_FAILURE = new Set([
  'FAILURE',
  'FAILED',
  'CANCELED',
  'CANCELLED',
  'TIMED_OUT',
  'ABORTED',
  'CRASHED',
  'SYSTEM_FAILURE',
]);

/** A generation job that ended without the wanted result; its message is for the athlete. */
class PlanJobError extends ApiError {
  readonly userFacing = true;

  constructor(message: string, body?: unknown) {
    super(message, 500, body);
    this.name = 'PlanJobError';
  }
}

/** The server refused because the athlete's plans changed; its message is for the athlete. */
export class PlanConflictError extends ApiError {
  readonly userFacing = true;

  constructor(message: string, body?: unknown) {
    super(message, 409, body);
    this.name = 'PlanConflictError';
  }

  /** The plan that got in the way; older servers leave it out. */
  get newerPlanId(): string | undefined {
    return (this.body as { data?: { newerPlanId?: string } } | undefined)?.data?.newerPlanId;
  }
}

function planJobMessage(reason: string | undefined): string {
  switch (reason) {
    case 'NO_WORKOUTS_GENERATED':
      return t('No workouts were generated. Check your training days, then try again.');
    case 'QUOTA_EXCEEDED':
      return t('Limit reached — try again later');
    case 'PLAN_ENDED':
      return t('This plan has ended.');
    default:
      return t('The generation didn’t finish. Try again.');
  }
}

async function readErrorBody(response: Response): Promise<unknown> {
  try {
    return await response.json();
  } catch {
    return undefined;
  }
}

function errorMessage(body: unknown, fallback: string): string {
  if (typeof body === 'object' && body !== null && ('message' in body || 'statusMessage' in body)) {
    return String(
      (body as { message?: string; statusMessage?: string }).message ||
        (body as { statusMessage?: string }).statusMessage ||
        fallback,
    );
  }
  return fallback;
}

export type AvailabilitySlot = {
  name: string;
  startTime: string;
  duration: number;
  activityTypes: string[];
  gymAccess?: boolean;
  bikeAccess?: boolean;
  indoorOnly?: boolean;
};

export type AvailabilityDay = {
  dayOfWeek: number;
  morning?: boolean;
  afternoon?: boolean;
  evening?: boolean;
  /** Required for week gen — empty slots are treated as rest days on the server. */
  slots?: AvailabilitySlot[] | null;
};

export async function fetchAvailability(): Promise<AvailabilityDay[]> {
  const response = await apiFetch('/api/availability');
  if (!response.ok) {
    const body = await readErrorBody(response);
    throw new ApiError(
      errorMessage(body, `Failed to load availability (${response.status})`),
      response.status,
      body,
    );
  }
  const days = (await response.json()) as AvailabilityDay[] | null;
  return Array.isArray(days) ? days : [];
}

let lastDraftChange: Promise<unknown> = Promise.resolve();

/**
 * Creating a plan replaces the draft, and goes on at the server after Cancel or after the screen
 * is closed. So these changes run one after the other, and the last one asked for wins.
 */
export function changeDraft<T>(change: () => Promise<T>): Promise<T> {
  const result = lastDraftChange.then(change);
  lastDraftChange = result.catch(() => undefined);
  return result;
}

/** The athlete's plan that was generated but not activated yet, if there is one. */
export async function fetchDraftPlan(): Promise<PlanInitializeResult | null> {
  // What the server has until then is about to be replaced.
  await lastDraftChange;
  const response = await apiFetch('/api/plans');
  if (!response.ok) return null;
  const plans = (await response.json()) as
    { id: string; status?: string; isTemplate?: boolean }[] | null;
  const draft = Array.isArray(plans)
    ? plans.find((plan) => plan.status === 'DRAFT' && !plan.isTemplate)
    : undefined;
  return draft ? fetchPlan(draft.id) : null;
}

export async function saveAvailability(days: AvailabilityDay[]): Promise<void> {
  const response = await apiFetch('/api/availability', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ availability: days }),
  });
  if (!response.ok) {
    const body = await readErrorBody(response);
    throw new ApiError(
      errorMessage(body, `Failed to save availability (${response.status})`),
      response.status,
      body,
    );
  }
}

/** The server designs the season with AI before it answers. */
const INITIALIZE_TIMEOUT_MS = 120_000;

export async function initializePlan(input: PlanInitializeInput): Promise<PlanInitializeResult> {
  const send = (body: PlanInitializeInput) =>
    apiFetch('/api/plans/initialize', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
      timeoutMs: INITIALIZE_TIMEOUT_MS,
    });
  let response = await send({ ...input, endDate: ymdToWireDate(input.endDate) });
  if (response.status === 400) {
    // Older servers refuse a plain day and read the day from an instant instead.
    response = await send({
      ...input,
      startDate: ymdToLocalStartOfDayIso(input.startDate),
      endDate: ymdToLocalEndOfDayIso(input.endDate),
    });
  }
  if (!response.ok) {
    const body = await readErrorBody(response);
    if (response.status === 409) {
      throw new PlanConflictError(
        t('A newer plan was created in the meantime, so this one was not saved.'),
        body,
      );
    }
    throw new ApiError(
      errorMessage(body, `Failed to initialize plan (${response.status})`),
      response.status,
      body,
    );
  }
  return (await response.json()) as PlanInitializeResult;
}

/** The plan as the server has it now, in the shape `initializePlan` returns. */
export async function fetchPlan(planId: string): Promise<PlanInitializeResult> {
  const response = await apiFetch(`/api/plans/${encodeURIComponent(planId)}`);
  if (!response.ok) {
    const body = await readErrorBody(response);
    throw new ApiError(
      errorMessage(body, `Failed to refresh plan preview (${response.status})`),
      response.status,
      body,
    );
  }
  const plan = (await response.json()) as NonNullable<PlanInitializeResult['plan']>;
  return { planId, plan };
}

/**
 * The plan that got in the way of a new one: the one the server named, or, when it named none, the
 * newest of the athlete's draft and active plan. Null when that plan is gone by now.
 */
export async function fetchNewerPlan(planId?: string): Promise<PlanInitializeResult | null> {
  if (planId) {
    try {
      const named = await fetchPlan(planId);
      return named.plan?.status === 'DRAFT' || named.plan?.status === 'ACTIVE' ? named : null;
    } catch (err) {
      if (httpStatus(err) !== 404) throw err;
      return null;
    }
  }
  const [draft, { plan: active }] = await Promise.all([fetchDraftPlan(), fetchActivePlan()]);
  const isActiveNewer =
    active && (!draft || (active.createdAt ?? '') > (draft.plan?.createdAt ?? ''));
  return isActiveNewer ? { planId: active.id, plan: { id: active.id, status: 'ACTIVE' } } : draft;
}

function noLongerDraft(body?: unknown): PlanConflictError {
  return new PlanConflictError(t('This plan was discarded or replaced in the meantime.'), body);
}

/** The draft under review as the server has it now; refused with a conflict when it is gone. */
export async function refetchDraft(planId: string): Promise<PlanInitializeResult> {
  try {
    return await fetchPlan(planId);
  } catch (err) {
    throw httpStatus(err) === 404 ? noLongerDraft() : err;
  }
}

async function requestWeekPreview(blockId: string, weekId: string): Promise<{ jobId?: string }> {
  const response = await apiFetch('/api/plans/generate-ai-week', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ blockId, weekId, preview: true }),
  });
  if (!response.ok) {
    const body = await readErrorBody(response);
    if (response.status === 409) throw noLongerDraft(body);
    throw new ApiError(
      errorMessage(body, `Failed to generate plan preview (${response.status})`),
      response.status,
      body,
    );
  }
  return ((await readErrorBody(response)) ?? {}) as { jobId?: string };
}

function throwIfAborted(signal?: AbortSignal): void {
  if (signal?.aborted) throw new DOMException('Aborted', 'AbortError');
}

function delay(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(new DOMException('Aborted', 'AbortError'));
      return;
    }
    const timer = setTimeout(() => resolve(), ms);
    signal?.addEventListener(
      'abort',
      () => {
        clearTimeout(timer);
        reject(new DOMException('Aborted', 'AbortError'));
      },
      { once: true },
    );
  });
}

/** Older servers would generate live workouts for a plan that was activated in the meantime. */
function assertDraft({ plan }: PlanInitializeResult): void {
  if (plan?.status && plan.status !== 'DRAFT') throw noLongerDraft();
}

/** Generate the draft's first real training week and poll until its workouts are persisted. */
export async function generateFirstWeekPreview(
  initialized: PlanInitializeResult,
  options: { timeoutMs?: number; pollMs?: number; signal?: AbortSignal } = {},
): Promise<PlannedWorkoutPreview[]> {
  throwIfAborted(options.signal);
  assertDraft(initialized);
  const existing = extractFirstWeekPreview(initialized);
  if (existing.length > 0) return existing;

  const blockId = initialized.plan?.blocks?.[0]?.id;
  const weekId = initialized.plan?.blocks?.[0]?.weeks?.[0]?.id;
  if (!blockId || !weekId) {
    throw new ApiError(t('The draft plan did not include a previewable first week'), 422);
  }

  const { jobId } = await requestWeekPreview(blockId, weekId);

  const timeoutMs = options.timeoutMs ?? 180_000;
  const pollMs = options.pollMs ?? 2_000;
  const deadline = Date.now() + timeoutMs;
  let jobDone = false;
  while (Date.now() < deadline) {
    await delay(pollMs, options.signal);
    const refreshed = await fetchPlan(initialized.planId);
    throwIfAborted(options.signal);
    assertDraft(refreshed);
    const preview = extractFirstWeekPreview(refreshed);
    if (preview.length > 0) return preview;
    if (jobDone) throw new PlanJobError(planJobMessage('NO_WORKOUTS_GENERATED'));
    if (jobId) jobDone = await isPlanJobDone(jobId);
  }

  throw new ApiError(t('Plan preview is still generating — try again shortly'), 408);
}

/** The jobs that fill an activated plan with workouts, as far as the server names them. */
export type PlanActivation = {
  /** The first block's job. */
  jobId?: string;
  /** One job per block, in order; older servers leave it out. */
  jobIds?: string[];
  /** Blocks whose job could not be started; older servers leave it out. */
  failedBlockIds?: string[];
  /** Which block each job is for; older servers leave it out. */
  blockJobs?: { blockId: string; jobId: string }[];
};

export async function activatePlan(planId: string, startDate?: string): Promise<PlanActivation> {
  const response = await apiFetch(`/api/plans/${encodeURIComponent(planId)}/activate`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(startDate ? { startDate } : {}),
  });
  if (!response.ok) {
    const body = await readErrorBody(response);
    // A draft that a new one replaced is not there any more.
    if (response.status === 409 || response.status === 404) throw noLongerDraft(body);
    throw new ApiError(
      errorMessage(body, `Failed to activate plan (${response.status})`),
      response.status,
      body,
    );
  }
  return ((await readErrorBody(response)) ?? {}) as PlanActivation;
}

export async function fetchUpcomingPlanned(limit = 7): Promise<PlannedWorkoutPreview[]> {
  const response = await apiFetch(`/api/planned-workouts?limit=${limit}`);
  if (!response.ok) return [];
  const json = await response.json();
  if (Array.isArray(json)) return json as PlannedWorkoutPreview[];
  if (
    json &&
    typeof json === 'object' &&
    Array.isArray((json as { workouts?: unknown }).workouts)
  ) {
    return (json as { workouts: PlannedWorkoutPreview[] }).workouts;
  }
  if (json && typeof json === 'object' && Array.isArray((json as { items?: unknown }).items)) {
    return (json as { items: PlannedWorkoutPreview[] }).items;
  }
  return [];
}

export function extractFirstWeekPreview(result: PlanInitializeResult): PlannedWorkoutPreview[] {
  const weeks = result.plan?.blocks?.[0]?.weeks ?? [];
  const first = weeks[0];
  if (!first?.workouts?.length) return [];
  return first.workouts.map((w) => ({
    id: w.id,
    title: w.title,
    type: w.type,
    date: w.date,
    duration: w.duration ?? (w.durationSec ? Math.round(w.durationSec / 60) : null),
  }));
}

export async function fetchActivePlan(): Promise<ActivePlanResponse> {
  const response = await apiFetch('/api/plans/active');
  if (!response.ok) {
    const body = await readErrorBody(response);
    throw new ApiError(
      errorMessage(body, `Failed to load active plan (${response.status})`),
      response.status,
      body,
    );
  }
  return (await response.json()) as ActivePlanResponse;
}

export async function fetchPlanDetail(planId: string): Promise<ActivePlanApi> {
  const response = await apiFetch(`/api/plans/${encodeURIComponent(planId)}`);
  if (!response.ok) {
    const body = await readErrorBody(response);
    throw new ApiError(
      errorMessage(body, `Failed to load plan (${response.status})`),
      response.status,
      body,
    );
  }
  return (await response.json()) as ActivePlanApi;
}

export async function adaptPlan(
  planId: string,
  adaptationType: PlanAdaptationType,
  options: JobPollOptions = {},
): Promise<{ jobId?: string }> {
  const response = await apiFetch('/api/plans/adapt', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ planId, adaptationType }),
  });
  if (!response.ok) {
    const body = await readErrorBody(response);
    throw new ApiError(
      errorMessage(body, `Failed to adapt plan (${response.status})`),
      response.status,
      body,
    );
  }
  const result = (await response.json()) as { jobId?: string };
  if (result.jobId) await waitForPlanJob(result.jobId, options);
  return result;
}

export async function abandonPlan(
  planId: string,
): Promise<{ success?: boolean; deletedWorkouts?: number }> {
  const response = await apiFetch(`/api/plans/${encodeURIComponent(planId)}/abandon`, {
    method: 'POST',
  });
  if (!response.ok) {
    const body = await readErrorBody(response);
    throw new ApiError(
      errorMessage(body, `Failed to abandon plan (${response.status})`),
      response.status,
      body,
    );
  }
  return (await response.json()) as { success?: boolean; deletedWorkouts?: number };
}

export async function replanStructure(
  planId: string,
  blocks: ReplanBlockInput[],
): Promise<unknown> {
  const response = await apiFetch(`/api/plans/${encodeURIComponent(planId)}/replan-structure`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ blocks }),
  });
  if (!response.ok) {
    const body = await readErrorBody(response);
    throw new ApiError(
      errorMessage(body, `Failed to replan structure (${response.status})`),
      response.status,
      body,
    );
  }
  return response.json();
}

export async function patchPlanWeek(weekId: string, input: WeekTuneInput): Promise<unknown> {
  const response = await apiFetch(`/api/plans/weeks/${encodeURIComponent(weekId)}`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(input),
  });
  if (!response.ok) {
    const body = await readErrorBody(response);
    throw new ApiError(
      errorMessage(body, `Failed to update week (${response.status})`),
      response.status,
      body,
    );
  }
  return response.json();
}

export async function createPlanBlock(planId: string, input: BlockCreateInput): Promise<unknown> {
  const response = await apiFetch(`/api/plans/${encodeURIComponent(planId)}/blocks`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(input),
  });
  if (!response.ok) {
    const body = await readErrorBody(response);
    throw new ApiError(
      errorMessage(body, `Failed to add block (${response.status})`),
      response.status,
      body,
    );
  }
  return response.json();
}

export async function patchPlanBlock(
  planId: string,
  blockId: string,
  input: BlockPatchInput,
): Promise<unknown> {
  const response = await apiFetch(
    `/api/plans/${encodeURIComponent(planId)}/blocks/${encodeURIComponent(blockId)}`,
    {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(input),
    },
  );
  if (!response.ok) {
    const body = await readErrorBody(response);
    throw new ApiError(
      errorMessage(body, `Failed to update block (${response.status})`),
      response.status,
      body,
    );
  }
  return response.json();
}

export async function deletePlanBlock(planId: string, blockId: string): Promise<void> {
  const response = await apiFetch(
    `/api/plans/${encodeURIComponent(planId)}/blocks/${encodeURIComponent(blockId)}`,
    { method: 'DELETE' },
  );
  if (!response.ok) {
    const body = await readErrorBody(response);
    throw new ApiError(
      errorMessage(body, `Failed to delete block (${response.status})`),
      response.status,
      body,
    );
  }
}

export async function reorderPlanBlocks(
  planId: string,
  blocks: { id: string; order: number }[],
): Promise<void> {
  const response = await apiFetch(`/api/plans/${encodeURIComponent(planId)}/blocks/reorder`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ blocks }),
  });
  if (!response.ok) {
    const body = await readErrorBody(response);
    throw new ApiError(
      errorMessage(body, `Failed to reorder blocks (${response.status})`),
      response.status,
      body,
    );
  }
}

export async function generateAiWeek(
  blockId: string,
  weekId: string,
  instructions?: string,
  options: JobPollOptions = {},
): Promise<{ jobId?: string }> {
  const response = await apiFetch('/api/plans/generate-ai-week', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      blockId,
      weekId,
      ...(instructions?.trim() ? { instructions: instructions.trim() } : {}),
    }),
  });
  if (!response.ok) {
    const body = await readErrorBody(response);
    throw new ApiError(
      errorMessage(body, `Failed to generate week (${response.status})`),
      response.status,
      body,
    );
  }
  const result = (await response.json()) as { jobId?: string };
  if (result.jobId) await waitForPlanJob(result.jobId, options);
  return result;
}

/** Starts the generation of a block's workouts, without waiting for its end. */
export async function startTrainingBlock(blockId: string): Promise<{ jobId?: string }> {
  const response = await apiFetch('/api/plans/generate-block', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ blockId }),
  });
  if (!response.ok) {
    const body = await readErrorBody(response);
    throw new ApiError(
      errorMessage(body, `Failed to generate block (${response.status})`),
      response.status,
      body,
    );
  }
  return (await response.json()) as { jobId?: string };
}

export async function generateTrainingBlock(
  blockId: string,
  options: JobPollOptions = {},
): Promise<{ jobId?: string }> {
  const result = await startTrainingBlock(blockId);
  if (result.jobId) await waitForPlanJob(result.jobId, options);
  return result;
}

export async function generateWorkoutStructure(
  plannedWorkoutId: string,
  options: JobPollOptions = {},
): Promise<{ jobId?: string }> {
  const response = await apiFetch(
    `/api/workouts/planned/${encodeURIComponent(plannedWorkoutId)}/generate-structure`,
    { method: 'POST' },
  );
  if (!response.ok) {
    const body = await readErrorBody(response);
    throw new ApiError(
      errorMessage(body, `Failed to generate structure (${response.status})`),
      response.status,
      body,
    );
  }
  const result = (await response.json()) as { jobId?: string; taskId?: string };
  const jobId = result.jobId ?? result.taskId;
  if (jobId) await waitForPlanJob(jobId, options);
  return { jobId };
}

/** Client-side batch (web PlanDashboard pattern) — generate structure for many sessions. */
export async function generateWeekStructures(
  plannedWorkoutIds: string[],
  onProgress?: (done: number, total: number) => void,
  options: { signal?: AbortSignal } = {},
): Promise<{ succeeded: number; failed: number }> {
  const ids = plannedWorkoutIds.filter(Boolean);
  const total = ids.length;
  if (total === 0) return { succeeded: 0, failed: 0 };
  const batchSize = 3;
  let done = 0;
  let succeeded = 0;
  let failed = 0;
  let firstError: Error | null = null;

  for (let i = 0; i < ids.length; i += batchSize) {
    if (options.signal?.aborted) {
      throw new DOMException('Aborted', 'AbortError');
    }
    const batch = ids.slice(i, i + batchSize);
    const results = await Promise.allSettled(
      batch.map((id) => generateWorkoutStructure(id, { signal: options.signal })),
    );
    for (const result of results) {
      done += 1;
      onProgress?.(done, total);
      if (result.status === 'rejected') {
        failed += 1;
        if (!firstError) {
          firstError =
            result.reason instanceof Error
              ? result.reason
              : new Error('Failed to generate structure');
        }
      } else {
        succeeded += 1;
      }
    }
  }

  // Always finish the batch so partial successes can refresh; surface failure after.
  if (failed > 0) {
    if (succeeded === 0 && firstError) throw firstError;
    throw new Error(
      `Generated structure for ${succeeded} of ${total} sessions${
        firstError?.message ? ` — ${firstError.message}` : ''
      }`,
    );
  }
  return { succeeded, failed };
}

export type PlannedWorkoutWriteInput = {
  date: string;
  title: string;
  type: string;
  durationSec: number;
  tss?: number | null;
  description?: string | null;
  trainingWeekId?: string;
};

export type PlannedWorkoutPatchInput = {
  sourceDate?: string;
  date?: string;
  title?: string;
  type?: string;
  durationSec?: number;
  tss?: number | null;
  description?: string | null;
};

/** Create a planned workout (Bearer workout:write). Defaults to athlete-managed on server. */
export async function createPlannedWorkout(
  input: PlannedWorkoutWriteInput & { id?: string },
): Promise<unknown> {
  const response = await apiFetch('/api/planned-workouts', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      creationId: input.id,
      date: input.date,
      title: input.title,
      type: input.type,
      durationSec: input.durationSec,
      ...(input.tss != null ? { tss: input.tss } : {}),
      ...(input.description != null ? { description: input.description } : {}),
      ...(input.trainingWeekId ? { trainingWeekId: input.trainingWeekId } : {}),
    }),
  });
  if (!response.ok) {
    const body = await readErrorBody(response);
    throw new ApiError(
      errorMessage(body, `Failed to create workout (${response.status})`),
      response.status,
      body,
    );
  }
  return response.json();
}

/**
 * Patch planned workout fields (content edits re-tag managedBy to USER on server).
 *
 * The body is sparse on purpose: every key present is written server-side, and a `null`
 * value CLEARS that field. Callers must therefore only include fields the athlete actually
 * saw and changed — never fill absent context with defaults or `null` (CW-486). Keys whose
 * value is `undefined` are dropped here so a partially-built input cannot clobber data.
 */
export async function patchPlannedWorkout(
  plannedWorkoutId: string,
  input: PlannedWorkoutPatchInput,
): Promise<{ workout?: { completionStatus?: string | null; category?: string | null } }> {
  const body = Object.fromEntries(
    Object.entries(input).filter(([, value]) => value !== undefined),
  ) as PlannedWorkoutPatchInput;
  const response = await apiFetch(`/api/planned-workouts/${encodeURIComponent(plannedWorkoutId)}`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  if (!response.ok) {
    const body = await readErrorBody(response);
    throw new ApiError(
      errorMessage(body, `Failed to update workout (${response.status})`),
      response.status,
      body,
    );
  }
  return response.json();
}

/** Hard-delete a planned workout (not soft-deletable — no honest undo). */
export async function deletePlannedWorkout(plannedWorkoutId: string): Promise<void> {
  const response = await apiFetch(`/api/planned-workouts/${encodeURIComponent(plannedWorkoutId)}`, {
    method: 'DELETE',
  });
  if (!response.ok) {
    const body = await readErrorBody(response);
    throw new ApiError(
      errorMessage(body, `Failed to delete workout (${response.status})`),
      response.status,
      body,
    );
  }
}

/** Move a planned workout by patching its date (YYYY-MM-DD or ISO). */
export async function movePlannedWorkout(
  plannedWorkoutId: string,
  date: string,
  sourceDate: string,
) {
  return patchPlannedWorkout(plannedWorkoutId, { date, sourceDate });
}

type PlanJobStatus = {
  status?: string;
  completed?: boolean;
  /** What the job returned: it can end normally without having done its work. */
  output?: { success?: boolean; reason?: string; stale?: boolean } | null;
};

export async function fetchPlanJobStatus(jobId: string): Promise<PlanJobStatus> {
  const response = await apiFetch(`/api/plans/status?jobId=${encodeURIComponent(jobId)}`);
  if (!response.ok) {
    const body = await readErrorBody(response);
    throw new ApiError(
      errorMessage(body, `Failed to check plan job (${response.status})`),
      response.status,
      body,
    );
  }
  return (await response.json()) as PlanJobStatus;
}

/** Whether a job ended well; throws `PlanJobError` when it ended otherwise. */
async function checkPlanJob(jobId: string): Promise<boolean> {
  const job = await fetchPlanJobStatus(jobId);
  // Older servers name some failures in `status` without calling the job completed.
  if (PLAN_JOB_FAILURE.has((job.status ?? '').toUpperCase())) {
    throw new PlanJobError(planJobMessage(undefined), job);
  }
  if (!job.completed) return false;
  if (job.output?.success === false) {
    throw new PlanJobError(planJobMessage(job.output.reason), job);
  }
  return true;
}

/** Like `checkPlanJob`, for callers with another way to see the result. */
async function isPlanJobDone(jobId: string): Promise<boolean> {
  try {
    return await checkPlanJob(jobId);
  } catch (err) {
    if (err instanceof PlanJobError) throw err;
    return false;
  }
}

/** Poll Trigger.dev plan jobs until terminal success (or throw on failure/timeout). */
export async function waitForPlanJob(jobId: string, options: JobPollOptions = {}): Promise<void> {
  await pollUntilDone(async () => ({ done: await checkPlanJob(jobId) }), options);
}

/**
 * Follow a job in the background to its end; a lost connection does not end the wait. 'unknown'
 * when it can't be followed (any longer), or when a newer job took over its work.
 */
export async function followPlanJob(
  jobId: string,
  options: JobPollOptions = {},
): Promise<'done' | 'failed' | 'unknown'> {
  try {
    await pollUntilDone(async () => {
      try {
        return { done: await checkPlanJob(jobId) };
      } catch (err) {
        if (err instanceof PlanJobError || (httpStatus(err) ?? 500) < 500) throw err;
        return { done: false };
      }
    }, options);
    return 'done';
  } catch (err) {
    if (!(err instanceof PlanJobError)) return 'unknown';
    return (err.body as PlanJobStatus | undefined)?.output?.stale ? 'unknown' : 'failed';
  }
}
