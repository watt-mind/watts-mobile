import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';

import { syncWatchWorkouts } from '@/src/features/watch/watchSync';
import { changedFields, useEntryWithId } from '@/src/hooks/useEntryWithId';

import { createGoal, fetchGoals, patchGoal } from './api';
import { GOALS_LIST_KEY, seedCreatedGoal } from './goalCache';
import {
  mapGoalDetail,
  mapGoalGlance,
  pickGoalById,
  pickPrimaryGoal,
  sortGoalsForList,
} from './mapGoals';
import type { CreateGoalInput } from './types';

export { GOALS_LIST_KEY } from './goalCache';

export function useCreateGoalMutation() {
  const queryClient = useQueryClient();
  const submit = useEntryWithId(
    'goal',
    (input: CreateGoalInput, id) => createGoal({ ...input, id }),
    {
      related: (a, b) => a.title === b.title,
      async resolve(id, original, input, check) {
        const goals = await fetchGoals();
        check();
        if (!goals.some((goal) => goal.id === id)) return undefined;
        const patch = changedFields(original, input);
        // The server takes this only as true.
        if (!patch.raceTypeChosen) delete patch.raceTypeChosen;
        return patchGoal(id, patch as Partial<CreateGoalInput>);
      },
    },
  );
  return useMutation({
    mutationFn: submit,
    onSuccess: (created, input) => {
      const race =
        input.type === 'EVENT' || !!input.eventData || !!input.eventId || !!input.eventIds?.length;
      if (race) void syncWatchWorkouts();
      seedCreatedGoal(queryClient, created, race);
    },
  });
}

export function useGoalsQuery(options?: { enabled?: boolean }) {
  return useQuery({
    queryKey: GOALS_LIST_KEY,
    queryFn: fetchGoals,
    enabled: options?.enabled ?? true,
    select: (goals) => sortGoalsForList(goals).map(mapGoalGlance),
  });
}

/** Athlete teaser: coach-wattz primary ordering (priority desc, oldest createdAt). */
export function usePrimaryGoalQuery(options?: { enabled?: boolean }) {
  return useQuery({
    queryKey: GOALS_LIST_KEY,
    queryFn: fetchGoals,
    enabled: options?.enabled ?? true,
    select: (goals) => {
      const primary = pickPrimaryGoal(goals);
      return primary ? mapGoalGlance(primary) : null;
    },
  });
}

export function useGoalDetailQuery(id: string | undefined) {
  return useQuery({
    queryKey: GOALS_LIST_KEY,
    queryFn: fetchGoals,
    enabled: Boolean(id),
    select: (goals) => {
      const raw = pickGoalById(goals, id);
      return raw ? mapGoalDetail(raw) : null;
    },
  });
}
