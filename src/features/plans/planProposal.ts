import { apiFetch } from '@/src/api/client';
import { ApiError } from '@/src/api/errors';

/** What the server suggests to change (coach `server/utils/plan-proposal-rules.ts`). */
export type PlanProposalChange = {
  workoutId: string;
  title: string;
  /** Calendar day, `YYYY-MM-DD`. */
  date: string;
} & (
  | { action: 'MOVE'; to: string }
  | { action: 'SKIP' }
  | { action: 'SHORTEN'; fromSec: number; toSec: number }
);

export type PlanProposal = {
  id: string;
  kind: 'MISSED' | 'UNWELL' | 'LOW_WEEK';
  /** ACCEPTED ones come back while they can be undone. */
  status: 'OPEN' | 'ACCEPTED';
  changes: PlanProposalChange[];
};

export type PlanProposalAnswer = 'accept' | 'dismiss' | 'undo';

const KINDS = ['MISSED', 'UNWELL', 'LOW_WEEK'];
const STATUSES = ['OPEN', 'ACCEPTED'];
const ACTIONS = ['MOVE', 'SKIP', 'SHORTEN'];

/** Null also for a suggestion of a newer server: nobody should accept what the card can't show. */
export function mapPlanProposal(json: unknown): PlanProposal | null {
  const proposal = (json as { proposal?: PlanProposal | null } | null)?.proposal;
  if (!proposal?.id || !Array.isArray(proposal.changes) || !proposal.changes.length) return null;
  const known =
    KINDS.includes(proposal.kind) &&
    STATUSES.includes(proposal.status) &&
    proposal.changes.every(({ action }) => ACTIONS.includes(action));
  return known ? proposal : null;
}

export async function fetchPlanProposal(): Promise<PlanProposal | null> {
  const response = await apiFetch('/api/plan-proposals/current');
  // Older servers have no suggestions.
  if (response.status === 404) return null;
  if (!response.ok) {
    throw new ApiError(`Failed to load the plan suggestion (${response.status})`, response.status);
  }
  return mapPlanProposal(await response.json());
}

/** Resolves to the suggestion as it stands after the answer. */
export async function answerPlanProposal(
  id: string,
  answer: PlanProposalAnswer,
): Promise<PlanProposal | null> {
  const response = await apiFetch(`/api/plan-proposals/${encodeURIComponent(id)}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ answer }),
  });
  if (!response.ok) {
    throw new ApiError(`Plan suggestion ${answer} failed (${response.status})`, response.status);
  }
  return mapPlanProposal(await response.json());
}
