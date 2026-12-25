import type { CoachUIMessage } from './types';

/**
 * Decision logic for the reply-polling fallback.
 *
 * Polling is the only way a reply arrives when the WebSocket cannot connect
 * (blocked `wss:`, a self-hosted instance without `/api/websocket`, captive
 * wifi). The hook owns the timers; every "should we still be polling?" call
 * routes through here so the sequencing is testable without a fake transport.
 */

export type TurnPollingSignals = {
  roomId: string | null;
  /** A turn of the chat is in a non-terminal status. */
  hasActiveTurn: boolean;
  /** A send/approval/retry happened and the server has not confirmed it yet. */
  awaitingTurnStart: boolean;
  /** Assistant messages currently in the thread. */
  assistantCount: number;
  /** Assistant count captured when the current grace window was armed. */
  assistantBaseline: number;
  /** Epoch ms until which polling is forced (0 when no window is armed). */
  pollGraceUntil: number;
  now: number;
};

/** Count assistant messages — the baseline unit for "did a new reply land?". */
export function countAssistantMessages(messages: CoachUIMessage[]): number {
  return messages.reduce(
    (total, message) => (message?.role === 'assistant' ? total + 1 : total),
    0,
  );
}

/**
 * True once an assistant message exists that was not there when the grace
 * window was armed.
 *
 * `hasAssistant` on its own is NOT evidence that the reply we are waiting for
 * arrived: every chat past its first exchange already has one. Treating it as
 * evidence is what killed the fallback in ongoing chats (CW-488).
 */
export function hasFreshAssistantReply(
  signals: Pick<TurnPollingSignals, 'assistantCount' | 'assistantBaseline'>,
): boolean {
  return signals.assistantCount > signals.assistantBaseline;
}

/**
 * Should the turn poll timer be running?
 *
 * An active turn or a pending turn start always polls. Otherwise the grace
 * window is authoritative: while it is open we keep polling unless a *new*
 * assistant reply has already landed (which ends the wait early and keeps the
 * per-turn request count where it was before CW-488).
 */
export function shouldPollTurn(signals: TurnPollingSignals): boolean {
  if (!signals.roomId) return false;
  if (signals.hasActiveTurn) return true;
  if (signals.awaitingTurnStart) return true;
  if (signals.now < signals.pollGraceUntil && !hasFreshAssistantReply(signals)) return true;
  return false;
}

/** Inverse of {@link shouldPollTurn}, for the stop check inside a poll tick. */
export function shouldStopTurnPolling(signals: TurnPollingSignals): boolean {
  return !shouldPollTurn(signals);
}

/** After this long without an active turn on the server, no reply is coming. */
export const AWAIT_TURN_LIMIT_MS = 30_000;

/** After this long the wait for the start of a turn ends, also when the server cannot be asked. */
export const AWAIT_TURN_HARD_LIMIT_MS = 150_000;

const POLL_INTERVAL_MS = 1500;
const SLOW_POLL_INTERVAL_MS = 5000;

/** The pause before the next poll. `waitedMs` is how long the start of a turn has been awaited. */
export function pollDelayMs(waitedMs: number, isServerReachable: boolean): number {
  return isServerReachable && waitedMs <= AWAIT_TURN_LIMIT_MS
    ? POLL_INTERVAL_MS
    : SLOW_POLL_INTERVAL_MS;
}
