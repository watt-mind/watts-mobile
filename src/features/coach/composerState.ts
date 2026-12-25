import type { QuotaInfo } from '@/src/features/subscriptions/quota';

import { hasSameAttachments, type OutgoingMessage } from './outgoingMessage';
import type { PendingAttachment } from './types';

export type FailedSend = OutgoingMessage & {
  /** The server took the message, and only its reply was lost. */
  accepted: boolean;
  error: string | null;
  /** Shown next to the composer, which holds something else by now. */
  isAside: boolean;
};

export type Composer = {
  input: string;
  attachments: PendingAttachment[];
  /**
   * Messages whose request failed, until the history shows that they arrived. Also a discussion
   * for which no chat could be created.
   */
  failures: FailedSend[];
  /** The message that left the composer last, until the athlete changes the composer. */
  restorableId: string | null;
};

export const EMPTY_COMPOSER: Composer = {
  input: '',
  attachments: [],
  failures: [],
  restorableId: null,
};

/** A chat offers one discussion at most to be started again: the last one that failed. */
export function noteFailure(composer: Composer, failed: FailedSend): Composer {
  const others = composer.failures.filter(
    (item) => item.id !== failed.id && !(failed.discussion && item.discussion),
  );
  return { ...composer, failures: [...others, failed] };
}

/**
 * Gives back a message that did not go out: whole, and only into a composer that the athlete has
 * left alone since. Otherwise it waits next to the composer.
 */
export function returnToComposer(composer: Composer, failed: FailedSend): Composer {
  if (failed.discussion) return noteFailure(composer, failed);
  if (composer.restorableId !== failed.id) {
    return noteFailure(composer, { ...failed, isAside: true });
  }
  return {
    ...noteFailure(composer, { ...failed, isAside: false }),
    input: failed.text,
    attachments: failed.attachments,
  };
}

/** Ends the wait for these messages and takes back what was returned of them. */
export function dropFailures(composer: Composer, dropped: FailedSend[]): Composer {
  const next = {
    ...composer,
    failures: composer.failures.filter((item) => !dropped.includes(item)),
  };
  for (const failed of dropped) {
    if (failed.accepted || failed.isAside || failed.discussion) continue;
    if (next.input === failed.text && hasSameAttachments(next.attachments, failed.attachments)) {
      next.input = '';
      next.attachments = [];
    }
  }
  return next;
}

/** The two pieces of feedback the composer shows under the message list. */
export type ComposerFeedback = {
  sendError: string | null;
  sendQuota: QuotaInfo | null;
};

/**
 * Feedback state to apply when a new send starts.
 *
 * Both the failure text AND the quota card belong to the *previous* attempt.
 * The quota card used to survive a successful send (only a room switch cleared
 * it), so an athlete who upgraded or waited out the reset kept staring at
 * "you've hit your limit" while the coach replied above it (CW-494d).
 */
export function feedbackOnSendStart(): ComposerFeedback {
  return { sendError: null, sendQuota: null };
}
