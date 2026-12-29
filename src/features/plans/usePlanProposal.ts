import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';

import {
  invalidatePlannedWorkoutCaches,
  PLAN_PROPOSAL_QUERY_KEY,
} from '@/src/features/activity/plannedCaches';
import { useAthleteToday } from '@/src/features/profile/useAthleteToday';
import { confirmSave, refreshQueries } from '@/src/query/refreshQueries';

import { answerPlanProposal, fetchPlanProposal, type PlanProposalAnswer } from './planProposal';

export function usePlanProposalQuery() {
  const today = useAthleteToday();
  return useQuery({
    queryKey: [...PLAN_PROPOSAL_QUERY_KEY, today] as const,
    queryFn: fetchPlanProposal,
  });
}

export function useAnswerPlanProposal() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ id, answer }: { id: string; answer: PlanProposalAnswer }) =>
      answerPlanProposal(id, answer),
    onSuccess: (proposal, { answer }) => {
      const showAnswered = () =>
        queryClient.setQueriesData({ queryKey: PLAN_PROPOSAL_QUERY_KEY }, proposal);
      void (answer === 'dismiss'
        ? confirmSave(queryClient, [PLAN_PROPOSAL_QUERY_KEY], showAnswered)
        : invalidatePlannedWorkoutCaches(queryClient, undefined, showAnswered));
    },
    // The plan may have changed, or the answer got through and only its confirmation was lost.
    onError: (_error, { answer }) => {
      void (answer === 'dismiss'
        ? refreshQueries(queryClient, PLAN_PROPOSAL_QUERY_KEY)
        : invalidatePlannedWorkoutCaches(queryClient));
    },
  });
}
