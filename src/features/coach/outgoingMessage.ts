import type { SessionDiscussContext } from './sessionDiscussStore';
import type { PendingAttachment } from './types';

export type OutgoingMessage = {
  id: string;
  text: string;
  attachments: PendingAttachment[];
  /** It started the chat, so the text went out with the coaching context in front. */
  seeded: boolean;
  /** Set for a prompt of the app, which never goes through the composer. */
  discussion: { session: SessionDiscussContext | null } | null;
};

/**
 * Holds the message being sent. `sendMessage` reports a failure only through `onError`, when the
 * composer is already empty.
 */
export function createOutgoingMessage(send: typeof globalThis.fetch) {
  let message: OutgoingMessage | null = null;
  let accepted = false;
  return {
    hold(next: OutgoingMessage) {
      message = next;
      accepted = false;
    },
    /** The message whose request failed, once. An accepted one only lost its reply. */
    take(): (OutgoingMessage & { accepted: boolean }) | null {
      const failed = message && { ...message, accepted };
      message = null;
      return failed;
    },
    fetch: (async (input, init) => {
      const response = await send(input, init);
      if (response.ok) accepted = true;
      return response;
    }) as typeof globalThis.fetch,
  };
}

export function hasSameAttachments(a: PendingAttachment[], b: PendingAttachment[]): boolean {
  return a.length === b.length && a.every((item, index) => item.id === b[index]?.id);
}

/** The athlete opens a workout anew each time, so its values may differ. */
export function isSameDiscussion(
  a: Pick<OutgoingMessage, 'text' | 'discussion'>,
  b: Pick<OutgoingMessage, 'text' | 'discussion'>,
): boolean {
  return (
    a.discussion !== null &&
    b.discussion !== null &&
    a.text === b.text &&
    a.discussion.session?.kind === b.discussion.session?.kind &&
    a.discussion.session?.id === b.discussion.session?.id
  );
}

/**
 * A lost connection doesn't tell whether the server has the message. It answers each message id
 * once, so the same message has to go out with the same id.
 */
export function isSameMessage(
  failed: OutgoingMessage & { accepted: boolean },
  next: Pick<OutgoingMessage, 'text' | 'attachments' | 'discussion'>,
): boolean {
  if (failed.accepted) return false;
  if (failed.discussion || next.discussion) return isSameDiscussion(failed, next);
  return failed.text === next.text && hasSameAttachments(failed.attachments, next.attachments);
}
