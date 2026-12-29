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
      async resolve(id, versions, input, check) {
        const goals = await fetchGoals();
        check();
        const saved = goals.find((goal) => goal.id === id);
        if (!saved) return undefined;
        const patch = changedFields(versions, input);
        // The server only takes the race type over to the event together with this.
        delete patch.raceTypeChosen;
        if ('eventType' in patch || (patch.eventIds && input.raceTypeChosen)) {
          patch.eventType = input.eventType ?? null;
          if (input.eventType) patch.raceTypeChosen = true;
        }
        // With a new metric the server replaces a typed start value unless it gets it again.
        if (input.startValue != null && ('metric' in patch || 'startValue' in patch)) {
          patch.startValue = input.startValue;
          patch.currentValue = input.currentValue ?? input.startValue;
        }
        if (patch.eventIds === null) {
          // Null would keep the events chosen before. Empty would add the new race a second time.
          const chosen = versions.flatMap((sent) => sent.eventIds ?? []);
          if (saved.events?.some((event) => chosen.includes(event.id))) patch.eventIds = [];
          else delete patch.eventIds;
        }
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
