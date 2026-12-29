import { type QueryClient, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Alert } from 'react-native';

import { ApiError, friendlyError, httpStatus, isReachabilityError } from '@/src/api/errors';
import { fetchPlannedForActivityGlance, fetchPlannedWorkout } from '@/src/features/activity/api';
import {
  ACTIVE_PLAN_QUERY_KEY,
  confirmPlannedChange,
  confirmPlannedCreated,
  invalidatePlannedWorkoutCaches,
  PLAN_WEEK_SESSIONS_QUERY_KEY,
} from '@/src/features/activity/plannedCaches';
import { useAthleteProfileQuery } from '@/src/features/profile/useProfile';
import { changedFields, uncertainEntry, useEntryWithId } from '@/src/hooks/useEntryWithId';
import { useLocalToday } from '@/src/hooks/useLocalToday';
import { t } from '@/src/i18n';
import { confirmWrite, matchesFields } from '@/src/lib/confirmWrite';
import { localDateFromYmd, localDateKey } from '@/src/lib/date';

import {
  abandonPlan,
  adaptPlan,
  createPlanBlock,
  createPlannedWorkout,
  deletePlanBlock,
  deletePlannedWorkout,
  fetchActivePlan,
  followPlanJob,
  generateAiWeek,
  generateTrainingBlock,
  generateWeekStructures,
  generateWorkoutStructure,
  patchPlanBlock,
  patchPlannedWorkout,
  patchPlanWeek,
  type PlanActivation,
  type PlannedWorkoutPatchInput,
  type PlannedWorkoutWriteInput,
  reorderPlanBlocks,
  replanStructure,
  startTrainingBlock,
} from './api';
import { mapActivePlanShell } from './mapActivePlan';
import type {
  ActivePlanApi,
  ActivePlanResponse,
  BlockCreateInput,
  BlockPatchInput,
  PlanAdaptationType,
  PlanBlockApi,
  ReplanBlockInput,
  WeekTuneInput,
} from './types';

export { ACTIVE_PLAN_QUERY_KEY, PLAN_WEEK_SESSIONS_QUERY_KEY };

const PLAN_FILL_POLL_MS = 5_000;
const PLAN_FILL_TIMEOUT_MS = 15 * 60_000;
/** When to look again if the job can't be followed. */
const PLAN_FILL_REFRESH_AFTER_MS = [20_000, 40_000, 60_000, 120_000];

/**
 * An activated plan gets its workouts, and new weeks, from a job per block that goes on after the
 * athlete has left the generator. Refresh the plan everywhere once each ends, however it ends.
 * `onJobsEnded` gets the jobs that failed.
 */
export async function refreshWhilePlanFills(
  queryClient: QueryClient,
  { jobId, jobIds }: PlanActivation,
  onJobsEnded?: (failedJobIds: string[]) => void,
): Promise<void> {
  const ids = jobIds ?? (jobId ? [jobId] : []);
  // The jobs may wait for each other at the server.
  const timeoutMs = PLAN_FILL_TIMEOUT_MS * ids.length;
  let pending: ReturnType<typeof setTimeout> | undefined;
  const outcomes = await Promise.all(
    ids.map(async (id) => {
      const outcome = await followPlanJob(id, { pollMs: PLAN_FILL_POLL_MS, timeoutMs });
      pending ??= setTimeout(() => {
        pending = undefined;
        void invalidatePlannedWorkoutCaches(queryClient);
      }, 200);
      return outcome;
    }),
  );
  if (pending !== undefined) clearTimeout(pending);
  if (ids.length) await invalidatePlannedWorkoutCaches(queryClient);
  onJobsEnded?.(ids.filter((_, index) => outcomes[index] === 'failed'));
  // Older servers name only the first of the jobs, so the others can't be followed.
  if (jobIds && !outcomes.includes('unknown')) return;
  for (const ms of PLAN_FILL_REFRESH_AFTER_MS) {
    await new Promise((resolve) => setTimeout(resolve, ms));
    await invalidatePlannedWorkoutCaches(queryClient);
  }
}

/**
 * Keeps an activated plan up to date. Once all jobs have ended, offers to start the blocks again
 * that the server could not queue or whose job failed.
 */
export function followActivation(
  queryClient: QueryClient,
  activation: PlanActivation,
  error?: unknown,
): void {
  const { blockJobs = [], failedBlockIds = [] } = activation;
  void refreshWhilePlanFills(queryClient, activation, (failedJobIds) => {
    const blockIds = [
      ...failedBlockIds,
      ...blockJobs.filter((job) => failedJobIds.includes(job.jobId)).map((job) => job.blockId),
    ];
    if (blockIds.length > 0) void offerBlocks(queryClient, blockIds, error);
  });
}

/** The jobs take minutes: by now the athlete may have another plan, or have filled the blocks. */
async function stillMissing(blockIds: string[]): Promise<string[]> {
  try {
    const { plan } = await fetchActivePlan();
    return blockIds.filter((id) => {
      const block = plan?.blocks?.find((candidate) => candidate.id === id);
      if (!block) return false;
      return !block.weeks?.length || block.weeks.some((week) => !week.workouts?.length);
    });
  } catch (err) {
    // Signed out, for example.
    return (httpStatus(err) ?? 500) < 500 ? [] : blockIds;
  }
}

async function offerBlocks(
  queryClient: QueryClient,
  failedBlockIds: string[],
  error: unknown,
): Promise<void> {
  const blockIds = await stillMissing(failedBlockIds);
  if (blockIds.length === 0) return;
  const message = t(
    'Your plan is active, but the workouts of some phases couldn’t be generated. Do you want to try again?',
  );
  Alert.alert(
    t('Some phases have no workouts yet'),
    error ? friendlyError(error, message) : message,
    [
      { text: t('Not now'), style: 'cancel' },
      {
        text: t('Generate phase workouts'),
        onPress: () => void startBlocks(queryClient, blockIds),
      },
    ],
  );
}

async function startBlocks(queryClient: QueryClient, blockIds: string[]): Promise<void> {
  const blockJobs: { blockId: string; jobId: string }[] = [];
  const failedBlockIds: string[] = [];
  let error: unknown;
  await Promise.all(
    blockIds.map(async (blockId) => {
      try {
        const { jobId } = await startTrainingBlock(blockId);
        if (jobId) blockJobs.push({ blockId, jobId });
      } catch (err) {
        failedBlockIds.push(blockId);
        error = err;
      }
    }),
  );
  const jobIds = blockJobs.map((job) => job.jobId);
  followActivation(queryClient, { jobIds, blockJobs, failedBlockIds }, error);
}

/** Planned sessions for a plan week range (past or future) — not Today’s upcoming window. */
export function usePlanWeekSessionsQuery(
  startDateKey: string | null | undefined,
  endDateKey: string | null | undefined,
) {
  const startKey = startDateKey ?? null;
  const endKey = endDateKey ?? startKey;
  return useQuery({
    queryKey: [...PLAN_WEEK_SESSIONS_QUERY_KEY, startKey, endKey] as const,
    enabled: Boolean(startKey),
    queryFn: () =>
      fetchPlannedForActivityGlance(localDateFromYmd(startKey!), localDateFromYmd(endKey!)),
  });
}

export function useActivePlanQuery(options: { hasUsableData?: boolean } = {}) {
  const todayKey = useLocalToday(useAthleteProfileQuery().data?.timezone);
  return useQuery({
    queryKey: ACTIVE_PLAN_QUERY_KEY,
    queryFn: fetchActivePlan,
    select: (data) => ({
      raw: data,
      shell: mapActivePlanShell(data.plan, { hasUsableData: options.hasUsableData, todayKey }),
    }),
  });
}

/** Shows a confirmed change of the active plan. The refresh brings the dates that move with it. */
function confirmActivePlan(
  queryClient: QueryClient,
  planId: string | undefined,
  change: (plan: ActivePlanApi) => ActivePlanApi | null,
): Promise<void> {
  return invalidatePlannedWorkoutCaches(queryClient, undefined, () =>
    queryClient.setQueryData<ActivePlanResponse>(ACTIVE_PLAN_QUERY_KEY, (active) =>
      active?.plan && (!planId || active.plan.id === planId)
        ? { ...active, plan: change(active.plan) }
        : active,
    ),
  );
}

function withBlocks(
  plan: ActivePlanApi,
  change: (blocks: PlanBlockApi[]) => PlanBlockApi[],
): ActivePlanApi {
  return { ...plan, blocks: plan.blocks && change(plan.blocks) };
}

function refreshUncertainPlan(client: QueryClient) {
  return (error: unknown) => {
    if (isReachabilityError(error)) void invalidatePlannedWorkoutCaches(client);
  };
}
function savePlanChange(
  write: () => Promise<unknown>,
  matches: (plan: ActivePlanApi | null) => boolean,
) {
  return confirmWrite(write, async () =>
    matches((await fetchActivePlan()).plan) ? { success: true } : undefined,
  );
}

export function useAdaptPlanMutation() {
  const queryClient = useQueryClient();
  return useMutation({
    onError: refreshUncertainPlan(queryClient),
    mutationFn: ({
      planId,
      adaptationType,
      signal,
    }: {
      planId: string;
      adaptationType: PlanAdaptationType;
      signal?: AbortSignal;
    }) => adaptPlan(planId, adaptationType, { signal }),
    onSuccess: async () => {
      await invalidatePlannedWorkoutCaches(queryClient);
    },
  });
}

export function useAbandonPlanMutation() {
  const queryClient = useQueryClient();
  return useMutation({
    onError: refreshUncertainPlan(queryClient),
    mutationFn: (planId: string) =>
      savePlanChange(
        () => abandonPlan(planId),
        (plan) => plan === null,
      ),
    onSuccess: (_data, planId) => {
      void confirmActivePlan(queryClient, planId, () => null);
    },
  });
}

export function useReplanStructureMutation() {
  const queryClient = useQueryClient();
  return useMutation({
    onError: refreshUncertainPlan(queryClient),
    mutationFn: ({ planId, blocks }: { planId: string; blocks: ReplanBlockInput[] }) =>
      savePlanChange(
        () => replanStructure(planId, blocks),
        (plan) =>
          plan?.id === planId &&
          plan.blocks?.length === blocks.length &&
          blocks.every((block) =>
            matchesFields(
              plan.blocks?.find((b) => b.order === block.order),
              block,
            ),
          ),
      ),
    onSuccess: async () => {
      await invalidatePlannedWorkoutCaches(queryClient);
    },
  });
}

export function usePatchWeekMutation() {
  const queryClient = useQueryClient();
  return useMutation({
    onError: refreshUncertainPlan(queryClient),
    mutationFn: ({ weekId, input }: { weekId: string; input: WeekTuneInput }) =>
      savePlanChange(
        () => patchPlanWeek(weekId, input),
        (plan) =>
          !!plan?.blocks?.some((block) =>
            block.weeks?.some((week) => week.id === weekId && matchesFields(week, input)),
          ),
      ),
    onSuccess: (_data, { weekId, input }) => {
      // An omitted target was not saved. JSON leaves these out in the same way.
      const saved = JSON.parse(JSON.stringify(input)) as WeekTuneInput;
      void confirmActivePlan(queryClient, undefined, (plan) =>
        withBlocks(plan, (blocks) =>
          blocks.map((block) => ({
            ...block,
            weeks: block.weeks?.map((week) => (week.id === weekId ? { ...week, ...saved } : week)),
          })),
        ),
      );
    },
  });
}

function confirmEdit(
  client: QueryClient,
  id: string,
  input: PlannedWorkoutPatchInput,
  response: Awaited<ReturnType<typeof patchPlannedWorkout>>,
) {
  const { sourceDate, ...changes } = input;
  const status = response?.workout?.completionStatus;
  const reopened = changes.date && sourceDate !== changes.date && status === 'PENDING';
  void confirmPlannedChange(
    client,
    id,
    reopened ? { ...changes, completionStatus: 'PENDING' } : changes,
    ['EVENT', 'RACE_A', 'RACE_B', 'RACE_C'].includes(response?.workout?.category ?? ''),
  );
}

async function saveScheduleEdit(id: string, input: PlannedWorkoutPatchInput) {
  try {
    return await patchPlannedWorkout(id, input);
  } catch (error) {
    if (!(httpStatus(error) === 409 || isReachabilityError(error))) throw error;
    const stored = await fetchPlannedWorkout(id).catch(() => null);
    if (!stored || (input.date && localDateKey(stored.date as string | undefined) !== input.date))
      throw error;
    // A move may have arrived before a newer edit. Only the athlete can authorize overwriting it.
    if (
      Object.entries(input).some(
        ([field, value]) =>
          field !== 'sourceDate' &&
          field !== 'date' &&
          value !== undefined &&
          stored[field] !== value,
      )
    ) {
      // Without a move that shows that the edit arrived, it most likely did not.
      if (!input.date) throw error;
      throw new ApiError(
        'This session has changed. Check the current schedule and try again.',
        409,
      );
    }
    return { workout: stored as { completionStatus?: string | null; category?: string | null } };
  }
}

export function useMovePlannedMutation() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ id, date, sourceDate }: { id: string; date: string; sourceDate: string }) =>
      saveScheduleEdit(id, { date, sourceDate }),
    onSuccess: (data, { id, ...input }) => confirmEdit(queryClient, id, input, data),
    onError: (error, { id }) => {
      if ([404, 409, 410].includes(httpStatus(error) ?? 0) || isReachabilityError(error))
        void invalidatePlannedWorkoutCaches(queryClient, id);
    },
  });
}

export function useCreatePlannedWorkoutMutation() {
  const queryClient = useQueryClient();
  const submit = useEntryWithId(
    'workout',
    (input: PlannedWorkoutWriteInput, id) => createPlannedWorkout({ ...input, id }),
    {
      related: (a, b) => a.title === b.title,
      async resolve(id, original, input, check) {
        const stored = await fetchPlannedWorkout(id).catch((error) => {
          if (httpStatus(error) !== 404) throw error;
        });
        check();
        if (!stored) return;
        const sourceDate = localDateKey(stored.date as string);
        if (!sourceDate) throw uncertainEntry();
        return saveScheduleEdit(id, { ...changedFields(original, input), sourceDate });
      },
    },
  );
  return useMutation({
    mutationFn: submit,
    onSuccess: (created) => {
      void confirmPlannedCreated(queryClient, created);
    },
  });
}

export function usePatchPlannedWorkoutMutation() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ id, input }: { id: string; input: PlannedWorkoutPatchInput }) =>
      saveScheduleEdit(id, input),
    onSuccess: (data, { id, input }) => confirmEdit(queryClient, id, input, data),
    onError: (error, { id }) => {
      if ([404, 409, 410].includes(httpStatus(error) ?? 0) || isReachabilityError(error))
        void invalidatePlannedWorkoutCaches(queryClient, id);
    },
  });
}

export function useDeletePlannedWorkoutMutation() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (id: string) =>
      confirmWrite(
        async () => {
          await deletePlannedWorkout(id);
          return true;
        },
        async () => {
          try {
            await fetchPlannedWorkout(id);
          } catch (error) {
            if ([404, 410].includes(httpStatus(error) ?? 0)) return true;
          }
          return undefined;
        },
      ),
    onError: (error, id) => {
      if (isReachabilityError(error) || httpStatus(error) === 404)
        void invalidatePlannedWorkoutCaches(queryClient, id);
    },
    onSuccess: (_data, id) => {
      void confirmPlannedChange(queryClient, id, null);
    },
  });
}

export function useGenerateStructureMutation() {
  const queryClient = useQueryClient();
  return useMutation({
    onError: refreshUncertainPlan(queryClient),
    mutationFn: ({
      plannedWorkoutId,
      signal,
    }: {
      plannedWorkoutId: string;
      signal?: AbortSignal;
    }) => generateWorkoutStructure(plannedWorkoutId, { signal }),
    onSuccess: async (_data, vars) => {
      await invalidatePlannedWorkoutCaches(queryClient, vars.plannedWorkoutId);
    },
  });
}

export function useGenerateWeekStructuresMutation() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({
      ids,
      onProgress,
      signal,
    }: {
      ids: string[];
      onProgress?: (done: number, total: number) => void;
      signal?: AbortSignal;
    }) => generateWeekStructures(ids, onProgress, { signal }),
    // Partial batch success still needs a refresh even when the mutation throws.
    onSettled: async () => {
      await invalidatePlannedWorkoutCaches(queryClient);
    },
  });
}

export function useGenerateAiWeekMutation() {
  const queryClient = useQueryClient();
  return useMutation({
    onError: refreshUncertainPlan(queryClient),
    mutationFn: ({
      blockId,
      weekId,
      instructions,
      signal,
    }: {
      blockId: string;
      weekId: string;
      instructions?: string;
      signal?: AbortSignal;
    }) => generateAiWeek(blockId, weekId, instructions, { signal }),
    onSuccess: async () => {
      await invalidatePlannedWorkoutCaches(queryClient);
    },
  });
}

export function useGenerateBlockMutation() {
  const queryClient = useQueryClient();
  return useMutation({
    onError: refreshUncertainPlan(queryClient),
    mutationFn: ({ blockId, signal }: { blockId: string; signal?: AbortSignal }) =>
      generateTrainingBlock(blockId, { signal }),
    onSuccess: async () => {
      await invalidatePlannedWorkoutCaches(queryClient);
    },
  });
}

export function useBlockMutations() {
  const queryClient = useQueryClient();
  // Awaited: a change moves the dates of the other blocks, which only the refresh knows.
  const confirm = (planId: string, change: (blocks: PlanBlockApi[]) => PlanBlockApi[]) =>
    confirmActivePlan(queryClient, planId, (plan) => withBlocks(plan, change));

  type NewBlock = { planId: string; input: BlockCreateInput; previous: string[] };
  const findBlock = async (id: string, { planId, input, previous }: NewBlock) => {
    const { plan } = await fetchActivePlan();
    if (plan?.id !== planId) throw uncertainEntry();
    // Older servers ignore creationId. An existing identical block cannot be the receipt.
    const exact = plan.blocks?.find((block) => block.id === id);
    if (exact) return exact;
    const matches =
      plan.blocks?.filter((block) => !previous.includes(block.id) && matchesFields(block, input)) ??
      [];
    if (matches.length > 1) throw uncertainEntry();
    return matches[0];
  };
  const submitBlock = useEntryWithId(
    'block',
    (entry: NewBlock, id) =>
      confirmWrite(
        () => createPlanBlock(entry.planId, { ...entry.input, creationId: id }),
        () => findBlock(id, entry),
      ),
    {
      key: ({ planId, input }) => [planId, input],
      verifyRetry: true,
      related: (a, b) => a.planId === b.planId,
      async resolve(id, original, entry, check) {
        if (entry.planId !== original.planId) throw uncertainEntry();
        const block = await findBlock(id, original);
        check();
        if (!block) return;
        const patch = changedFields(original.input, entry.input);
        if (Object.keys(patch).length) await patchPlanBlock(entry.planId, block.id, patch);
        return { ...block, ...patch };
      },
    },
  );
  const create = useMutation({
    onError: refreshUncertainPlan(queryClient),
    mutationFn: ({ planId, input }: { planId: string; input: BlockCreateInput }) =>
      submitBlock({
        planId,
        input,
        previous:
          queryClient
            .getQueryData<ActivePlanResponse>(ACTIVE_PLAN_QUERY_KEY)
            ?.plan?.blocks?.map((b) => b.id) ?? [],
      }),
    onSuccess: (created, { planId }) => {
      const added = created as PlanBlockApi | null;
      return confirm(planId, (blocks) =>
        added?.id ? [...blocks.filter(({ id }) => id !== added.id), added] : blocks,
      );
    },
  });
  const patch = useMutation({
    onError: refreshUncertainPlan(queryClient),
    mutationFn: ({
      planId,
      blockId,
      input,
    }: {
      planId: string;
      blockId: string;
      input: BlockPatchInput;
    }) =>
      savePlanChange(
        () => patchPlanBlock(planId, blockId, input),
        (plan) =>
          plan?.id === planId &&
          matchesFields(
            plan.blocks?.find((b) => b.id === blockId),
            input,
          ),
      ),
    onSuccess: (_data, { planId, blockId, input }) =>
      confirm(planId, (blocks) =>
        blocks.map((block) => (block.id === blockId ? { ...block, ...input } : block)),
      ),
  });
  const remove = useMutation({
    onError: refreshUncertainPlan(queryClient),
    mutationFn: ({ planId, blockId }: { planId: string; blockId: string }) =>
      savePlanChange(
        () => deletePlanBlock(planId, blockId),
        (plan) =>
          plan?.id === planId && !!plan.blocks && !plan.blocks.some((b) => b.id === blockId),
      ),
    onSuccess: (_data, { planId, blockId }) =>
      confirm(planId, (blocks) => blocks.filter((block) => block.id !== blockId)),
  });
  const reorder = useMutation({
    onError: refreshUncertainPlan(queryClient),
    mutationFn: ({ planId, blocks }: { planId: string; blocks: { id: string; order: number }[] }) =>
      savePlanChange(
        () => reorderPlanBlocks(planId, blocks),
        (plan) =>
          plan?.id === planId &&
          blocks.every((block) =>
            matchesFields(
              plan.blocks?.find((b) => b.id === block.id),
              block,
            ),
          ),
      ),
    onSuccess: (_data, { planId, blocks: orders }) =>
      confirm(planId, (blocks) => {
        const order = new Map(orders.map((item) => [item.id, item.order]));
        return blocks
          .map((block) => ({ ...block, order: order.get(block.id) ?? block.order }))
          .sort((a, b) => (a.order ?? 0) - (b.order ?? 0));
      }),
  });

  return { create, patch, remove, reorder };
}
