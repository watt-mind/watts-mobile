import { parseQuotaError, type QuotaInfo } from '@/src/features/subscriptions/quota';
import { t } from '@/src/i18n';

import type { ChatTurn } from './chatTurns';
import { shouldHideAssistantBubble } from './mapMessages';
import { CHAT_QUOTA_FAILURE_CODE, type ChatMessageMetadata, type CoachUIMessage } from './types';

export type TurnFailure = { message: string | null; quota: QuotaInfo | null };

/** The server stopped while it was saving something, so asking again could save it twice. */
function mayHaveSavedChange(metadata: ChatMessageMetadata): boolean {
  return (
    metadata.turnFailureCode === 'chat_uncertain_change' ||
    metadata.turnFailureCode === 'chat_interrupted_change_unknown' ||
    /may (already be saved|have completed)/i.test(metadata.turnFailureReason || '')
  );
}

export function describeTurnFailure(metadata: ChatMessageMetadata): TurnFailure {
  const reason = metadata.turnFailureReason || '';
  if (metadata.turnFailureCode === CHAT_QUOTA_FAILURE_CODE || /quota exceeded/i.test(reason)) {
    return {
      message: null,
      quota: parseQuotaError({ status: 429, message: reason }, 'COACH_CHAT'),
    };
  }
  return {
    message: mayHaveSavedChange(metadata)
      ? t(
          'This response stopped while saving a change, so the change may already be saved. Check your data, then send a new message if it is missing.',
        )
      : t('The coach could not finish this answer. Please try again.'),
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
  const metadata =
    last.rows.findLast((row) => row.metadata?.turnFailureCode || row.metadata?.turnFailureReason)
      ?.metadata ?? {};
  const isUncertain = mayHaveSavedChange(metadata);
  const hasAnswer = last.rows.some(
    (row) => row.role === 'assistant' && !shouldHideAssistantBubble(row as CoachUIMessage),
  );
  return {
    turnId: isUncertain ? null : last.turnId,
    status: last.status,
    // An interrupted answer says so itself.
    failure:
      last.status === 'INTERRUPTED' && hasAnswer && !isUncertain
        ? null
        : describeTurnFailure(metadata),
  };
}
