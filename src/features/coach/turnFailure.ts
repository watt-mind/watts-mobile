import { parseQuotaError, type QuotaInfo } from '@/src/features/subscriptions/quota';
import { t } from '@/src/i18n';

import type { ChatTurn } from './chatTurns';
import { answeredApprovalIds, shouldHideAssistantBubble } from './mapMessages';
import {
  CHAT_QUOTA_FAILURE_CODE,
  type ChatMessageMetadata,
  type CoachUIMessage,
  type FailedApproval,
  type StoredChatMessage,
} from './types';

export type TurnFailure = { message: string | null; quota: QuotaInfo | null };

/** The server stopped while it was saving something, so asking again could save it twice. */
function mayHaveSavedChange(metadata: ChatMessageMetadata): boolean {
  return (
    metadata.turnFailureCode === 'chat_uncertain_change' ||
    metadata.turnFailureCode === 'chat_interrupted_change_unknown' ||
    /may (already be saved|have completed)/i.test(metadata.turnFailureReason || '')
  );
}

export const uncertainChangeMessage = () =>
  t(
    'This response stopped while saving a change, so the change may already be saved. Check your data, then send a new message if it is missing.',
  );

export const unfinishedAnswerMessage = () =>
  t('The coach could not finish this answer. Please try again.');

const failureMetadata = (turn: ChatTurn): ChatMessageMetadata =>
  turn.rows.findLast((row) => row.metadata?.turnFailureCode || row.metadata?.turnFailureReason)
    ?.metadata ?? {};

const hasVisibleAnswer = (turn: ChatTurn) =>
  turn.rows.some(
    (row) => row.role === 'assistant' && !shouldHideAssistantBubble(row as CoachUIMessage),
  );

export function describeTurnFailure(metadata: ChatMessageMetadata): TurnFailure {
  const reason = metadata.turnFailureReason || '';
  if (metadata.turnFailureCode === CHAT_QUOTA_FAILURE_CODE || /quota exceeded/i.test(reason)) {
    return {
      message: null,
      quota: parseQuotaError({ status: 429, body: metadata.turnFailureQuota }, 'COACH_CHAT'),
    };
  }
  return {
    message: mayHaveSavedChange(metadata) ? uncertainChangeMessage() : unfinishedAnswerMessage(),
    quota: null,
  };
}

/**
 * The turn the athlete started last, if it ended without a proper answer. Earlier ones were
 * retried or left behind. `turnId` is null when the server would refuse to run the turn again.
 */
export function findRecoverableTurn(
  turns: ChatTurn[],
): { turnId: string | null; status: string; failure: TurnFailure | null } | null {
  const last = turns[turns.length - 1];
  if (!last?.turnId || (last.status !== 'FAILED' && last.status !== 'INTERRUPTED')) return null;
  const metadata = failureMetadata(last);
  const isUncertain = mayHaveSavedChange(metadata);
  return {
    turnId: isUncertain ? null : last.turnId,
    status: last.status,
    // An interrupted answer says so itself.
    failure:
      last.status === 'INTERRUPTED' && hasVisibleAnswer(last) && !isUncertain
        ? null
        : describeTurnFailure(metadata),
  };
}

/** Whether the turn holds a yes to the approval. Once its action has run, a result replaces it. */
const isApproved = (turn: ChatTurn, approvalId: string) =>
  turn.rows
    .flatMap((row) => (row as StoredChatMessage).parts ?? [])
    .some(
      (part) =>
        part?.type === 'tool-approval-response' &&
        Boolean(part.approved) &&
        (part.toolCallId === approvalId || part.approvalId === approvalId),
    );

/**
 * Approvals whose turn failed without telling the athlete, while the chat went on. The failure of
 * the last turn is shown by `findRecoverableTurn`, which can also run it again.
 */
export function findFailedApprovals(turns: ChatTurn[]): FailedApproval[] {
  // A retry answers the same approval in a later turn, which then counts.
  const turnByApproval = new Map<string, ChatTurn>();
  for (const turn of turns) {
    for (const approvalId of answeredApprovalIds(turn.rows)) turnByApproval.set(approvalId, turn);
  }
  const last = turns[turns.length - 1];
  return [...turnByApproval].flatMap(([approvalId, turn]) => {
    if (turn === last || (turn.status !== 'FAILED' && turn.status !== 'INTERRUPTED')) return [];
    if (!isApproved(turn, approvalId)) return [];
    const isUncertain = mayHaveSavedChange(failureMetadata(turn));
    if (!isUncertain && hasVisibleAnswer(turn)) return [];
    return [{ approvalId, message: isUncertain ? uncertainChangeMessage() : null }];
  });
}
