import { useMutation, useQuery, useQueryClient, type QueryClient } from '@tanstack/react-query';

import { fetchPlannedForActivityGlance } from '@/src/features/activity/api';
import {
  ACTIVE_PLAN_QUERY_KEY,
  invalidatePlannedWorkoutCaches,
  PLAN_WEEK_SESSIONS_QUERY_KEY,
} from '@/src/features/activity/plannedCaches';
import { localDateFromYmd } from '@/src/lib/date';

import {
  abandonPlan,
  adaptPlan,
  createPlanBlock,
  createPlannedWorkout,
  deletePlanBlock,
  deletePlannedWorkout,
  fetchActivePlan,
  generateAiWeek,
  generateTrainingBlock,
  generateWeekStructures,
  generateWorkoutStructure,
  movePlannedWorkout,
  patchPlanBlock,
  patchPlanWeek,
  patchPlannedWorkout,
  reorderPlanBlocks,
  replanStructure,
  waitForPlanJob,
  type PlanActivation,
  type PlannedWorkoutPatchInput,
  type PlannedWorkoutWriteInput,
} from './api';
import { mapActivePlanShell } from './mapActivePlan';
import type {
  BlockCreateInput,
  BlockPatchInput,
  PlanAdaptationType,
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
 */
export async function refreshWhilePlanFills(
  queryClient: QueryClient,
  { jobId, jobIds }: PlanActivation,
): Promise<void> {
  // Older servers name only the first of the jobs, so the others can't be followed.
  let followed = jobIds != null;
  for (const id of jobIds ?? (jobId ? [jobId] : [])) {
    try {
      await waitForPlanJob(id, { pollMs: PLAN_FILL_POLL_MS, timeoutMs: PLAN_FILL_TIMEOUT_MS });
    } catch {
      followed = false;
    }
    await invalidatePlannedWorkoutCaches(queryClient);
  }
  if (followed) return;
  for (const ms of PLAN_FILL_REFRESH_AFTER_MS) {
    await new Promise((resolve) => setTimeout(resolve, ms));
    await invalidatePlannedWorkoutCaches(queryClient);
  }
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
  return useQuery({
    queryKey: ACTIVE_PLAN_QUERY_KEY,
    queryFn: fetchActivePlan,
    select: (data) => ({
      raw: data,
      shell: mapActivePlanShell(data.plan, { hasUsableData: options.hasUsableData }),
    }),
  });
}

export function useAdaptPlanMutation() {
  const queryClient = useQueryClient();
  return useMutation({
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
    mutationFn: (planId: string) => abandonPlan(planId),
    onSuccess: async () => {
      await invalidatePlannedWorkoutCaches(queryClient);
    },
  });
}

export function useReplanStructureMutation() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ planId, blocks }: { planId: string; blocks: ReplanBlockInput[] }) =>
      replanStructure(planId, blocks),
    onSuccess: async () => {
      await invalidatePlannedWorkoutCaches(queryClient);
    },
  });
}

export function usePatchWeekMutation() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ weekId, input }: { weekId: string; input: WeekTuneInput }) =>
      patchPlanWeek(weekId, input),
    onSuccess: async () => {
      await invalidatePlannedWorkoutCaches(queryClient);
    },
  });
}

export function useMovePlannedMutation() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ id, date }: { id: string; date: string }) => movePlannedWorkout(id, date),
    onSuccess: async (_data, vars) => {
      await invalidatePlannedWorkoutCaches(queryClient, vars.id);
    },
  });
}

export function useCreatePlannedWorkoutMutation() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: PlannedWorkoutWriteInput) => createPlannedWorkout(input),
    onSuccess: async () => {
      await invalidatePlannedWorkoutCaches(queryClient);
    },
  });
}

export function usePatchPlannedWorkoutMutation() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ id, input }: { id: string; input: PlannedWorkoutPatchInput }) =>
      patchPlannedWorkout(id, input),
    onSuccess: async (_data, vars) => {
      await invalidatePlannedWorkoutCaches(queryClient, vars.id);
    },
  });
}

export function useDeletePlannedWorkoutMutation() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => deletePlannedWorkout(id),
    onSuccess: async (_data, id) => {
      await invalidatePlannedWorkoutCaches(queryClient, id);
    },
  });
}

export function useGenerateStructureMutation() {
  const queryClient = useQueryClient();
  return useMutation({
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
    mutationFn: ({ blockId, signal }: { blockId: string; signal?: AbortSignal }) =>
      generateTrainingBlock(blockId, { signal }),
    onSuccess: async () => {
      await invalidatePlannedWorkoutCaches(queryClient);
    },
  });
}

export function useBlockMutations() {
  const queryClient = useQueryClient();
  const invalidate = async () => invalidatePlannedWorkoutCaches(queryClient);

  const create = useMutation({
    mutationFn: ({ planId, input }: { planId: string; input: BlockCreateInput }) =>
      createPlanBlock(planId, input),
    onSuccess: invalidate,
  });
  const patch = useMutation({
    mutationFn: ({
      planId,
      blockId,
      input,
    }: {
      planId: string;
      blockId: string;
      input: BlockPatchInput;
    }) => patchPlanBlock(planId, blockId, input),
    onSuccess: invalidate,
  });
  const remove = useMutation({
    mutationFn: ({ planId, blockId }: { planId: string; blockId: string }) =>
      deletePlanBlock(planId, blockId),
    onSuccess: invalidate,
  });
  const reorder = useMutation({
    mutationFn: ({ planId, blocks }: { planId: string; blocks: { id: string; order: number }[] }) =>
      reorderPlanBlocks(planId, blocks),
    onSuccess: invalidate,
  });

  return { create, patch, remove, reorder };
}
