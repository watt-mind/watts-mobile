import type { SessionDiscussContext } from './sessionDiscussStore';
import type { PendingAttachment } from './types';

export type UndeliveredMessage = {
  text: string;
  attachments: PendingAttachment[];
  /** It started the chat, so the text went out with the coaching context in front. */
  seeded: boolean;
  /** The workout the athlete came from, which a second try has to mention again. */
  session: SessionDiscussContext | null;
};

/**
 * Holds the message being sent until the server has accepted it. `sendMessage` reports a
 * failure only through `onError`, when the composer is already empty.
 */
export function createUndeliveredMessage(send: typeof globalThis.fetch) {
  let message: UndeliveredMessage | null = null;
  let refused = false;
  return {
    hold(next: UndeliveredMessage) {
      message = next;
      refused = false;
    },
    /** The message that never arrived, once. A reply that breaks off later returns nothing. */
    take(): (UndeliveredMessage & { refused: boolean }) | null {
      const lost = message && { ...message, refused };
      message = null;
      return lost;
    },
    fetch: (async (input, init) => {
      const response = await send(input, init);
      if (response.ok) message = null;
      else refused = true;
      return response;
    }) as typeof globalThis.fetch,
  };
}

/**
 * After a timeout or a lost connection the server may have the message all the same: it keeps
 * the id the app gave it. Offline there is no telling, but then it was hardly sent.
 */
export async function hasArrived(
  messageId: string | undefined,
  loadMessages: () => Promise<{ id: string }[]>,
): Promise<boolean> {
  if (!messageId) return false;
  try {
    return (await loadMessages()).some((message) => message.id === messageId);
  } catch {
    return false;
  }
}
