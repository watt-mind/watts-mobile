import { parseQuotaError, type QuotaInfo } from '@/src/features/subscriptions/quota';
import { t } from '@/src/i18n';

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

/** The last turn, if it ended without a proper answer. Earlier ones were retried or left behind. */
export function findRecoverableTurn(
  messages: CoachUIMessage[],
): { turnId: string; status: string; failure: TurnFailure | null } | null {
  const last = messages[messages.length - 1];
  const { turnId, turnStatus } = last?.metadata || {};
  if (!last || !turnId || (turnStatus !== 'FAILED' && turnStatus !== 'INTERRUPTED')) return null;
  const hasAnswer = last.role === 'assistant' && !shouldHideAssistantBubble(last);
  return {
    turnId,
    status: turnStatus,
    // An interrupted answer says so itself.
    failure:
      turnStatus === 'INTERRUPTED' && hasAnswer ? null : describeTurnFailure(last.metadata || {}),
  };
}
