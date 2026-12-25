import { answeredApprovalIds, isActiveTurnStatus, isTerminalTurnStatus } from './mapMessages';
import type { CoachUIMessage, StoredChatMessage } from './types';

type TurnRow = CoachUIMessage | StoredChatMessage;

/** One request of the athlete, a question or the answer to an approval, and what came of it. */
export type ChatTurn = {
  /** Null while the server has not named the turn. */
  turnId: string | null;
  rows: TurnRow[];
  status: string | null;
};

/** The turn we wait for: by its id, by the message or by the approval that starts it. */
export type AwaitedTurn = { turnId?: string; messageId?: string; approvalId?: string };

const statusOf = (row: TurnRow | undefined) => row?.metadata?.turnStatus ?? null;

function turnStatus(rows: TurnRow[]): string | null {
  const answer = rows.findLast((row) => row.role === 'assistant');
  // The question keeps its status until the next load, so a finished answer counts first.
  if (isTerminalTurnStatus(statusOf(answer))) return statusOf(answer);
  const active = rows.find((row) => isActiveTurnStatus(statusOf(row)));
  return statusOf(active ?? rows.findLast((row) => statusOf(row)));
}

/** A message being sent has no date yet and is the newest. */
function timeOf(row: TurnRow): number {
  const time = row.createdAt ? new Date(row.createdAt).getTime() : NaN;
  return Number.isNaN(time) ? Infinity : time;
}

/**
 * The turns of a chat in the order the athlete started them. A late answer belongs to its own
 * turn. `approvalAnswers` are the tool rows of the history, which have no bubble.
 */
export function readTurns(
  messages: TurnRow[],
  approvalAnswers: StoredChatMessage[] = [],
): ChatTurn[] {
  const rows = [...messages, ...approvalAnswers].sort((a, b) =>
    timeOf(a) === timeOf(b) ? 0 : timeOf(a) - timeOf(b),
  );
  const rowsByTurn = new Map<string, TurnRow[]>();
  for (const row of rows) {
    const key = row.metadata?.turnId || row.id;
    rowsByTurn.set(key, [...(rowsByTurn.get(key) ?? []), row]);
  }
  return [...rowsByTurn.values()].map((turnRows) => ({
    turnId: turnRows[0]?.metadata?.turnId || null,
    rows: turnRows,
    status: turnStatus(turnRows),
  }));
}

export function activeTurns(turns: ChatTurn[]): ChatTurn[] {
  return turns.filter((turn) => isActiveTurnStatus(turn.status));
}

/** From here on the status of the turn itself tells whether there is something to wait for. */
export function isTurnKnown(turns: ChatTurn[], awaited: AwaitedTurn): boolean {
  return turns.some(
    ({ turnId, rows }) =>
      turnId !== null &&
      (turnId === awaited.turnId ||
        rows.some((row) => row.id === awaited.messageId) ||
        (awaited.approvalId !== undefined &&
          answeredApprovalIds(rows).includes(awaited.approvalId))),
  );
}

/**
 * Older servers keep the status a message was sent with when its turn is gone. Once the server
 * reports no active turn, such messages must not keep the chat waiting.
 */
export function dropStaleStatus<T extends TurnRow>(rows: T[], staleTurns: ChatTurn[]): T[] {
  const staleIds = new Set(staleTurns.flatMap((turn) => turn.rows.map((row) => row.id)));
  const isStale = (row: T) => staleIds.has(row.id) && isActiveTurnStatus(statusOf(row));
  if (!rows.some(isStale)) return rows;
  return rows.map((row) =>
    isStale(row) ? { ...row, metadata: { ...row.metadata, turnStatus: null } } : row,
  );
}
