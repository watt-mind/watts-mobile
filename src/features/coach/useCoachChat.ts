import { getAuthSessionGeneration, isAuthSessionCurrent } from '@/src/auth/authSessionGeneration';
import { useChat } from '@ai-sdk/react';
import { useQueryClient } from '@tanstack/react-query';
import { DefaultChatTransport, generateId } from 'ai';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';

import { friendlyError } from '@/src/api/errors';
import { getInstanceUrl } from '@/src/config/instance';
import { currentProfileDay } from '@/src/features/profile/profileDay';
import { filterActiveToday } from '@/src/features/recovery/mapRecovery';
import type { RecoveryContextItem } from '@/src/features/recovery/types';
import { RECOVERY_CONTEXT_KEY } from '@/src/features/recovery/useRecovery';
import { parseQuotaError, type QuotaInfo } from '@/src/features/subscriptions/quota';
import type { TodayViewModel } from '@/src/features/today/types';
import { todayQueryKey } from '@/src/features/today/useToday';
import { t } from '@/src/i18n';

import {
  createChatRoom,
  fetchChatMessages,
  fetchChatRooms,
  fetchRoomState,
  fetchWebsocketToken,
  resumeChatTurn,
  retryChatTurn,
  submitChatToolApproval,
  uploadChatImage,
  websocketUrlFromInstance,
} from './api';
import { captureChatPhoto, pickChatImagesFromLibrary } from './attachments';
import { CHAT_ROOMS_QUERY_KEY, chatMessagesQueryKey } from './chatQueryKeys';
import {
  activeTurns,
  type AwaitedTurn,
  dropStaleStatus,
  isTurnKnown,
  readTurns,
} from './chatTurns';
import { coachChatFetch, resolveChatMessagesApiUrl } from './coachFetch';
import {
  type Composer,
  dropFailures,
  EMPTY_COMPOSER,
  type FailedSend,
  feedbackOnSendStart,
  noteFailure,
  returnToComposer,
} from './composerState';
import {
  answeredApprovalIds,
  applyAssistantTextDelta,
  applyTurnStatus,
  displayMessageText,
  extractPendingApprovals,
  hydrateCoachMessages,
  isActiveTurnStatus,
  isTerminalTurnStatus,
  markFailedApprovals,
  mergeLoadedMessages,
  messageText,
  restartTurn,
  upsertChatMessage,
  visibleCoachMessages,
} from './mapMessages';
import {
  coalescePendingLoad,
  type MessageLoadRequest,
  resolveFollowUpLoad,
  shouldApplyMessageLoad,
} from './messageLoadCoalesce';
import { createOutgoingMessage, isSameDiscussion, isSameMessage } from './outgoingMessage';
import { buildCoachSeedContext, buildSessionCoachSeedContext, withSeedPrefix } from './seedContext';
import type { SessionDiscussContext } from './sessionDiscussStore';
import { decideSessionOpen, findRoomById } from './sessionPolicy';
import { shouldApplyStreamCallback } from './streamGeneration';
import { classifyApprovalFailure, isQuotaRefusal } from './toolApproval';
import { refreshToolChanges } from './toolChanges';
import {
  findFailedApprovals,
  findRecoverableTurn,
  uncertainChangeMessage,
  unfinishedAnswerMessage,
} from './turnFailure';
import {
  AWAIT_TURN_HARD_LIMIT_MS,
  AWAIT_TURN_LIMIT_MS,
  countAssistantMessages,
  pollDelayMs,
  shouldPollTurn,
  shouldStopTurnPolling,
} from './turnPolling';
import type {
  ChatRoomSummary,
  CoachUIMessage,
  PendingAttachment,
  StoredChatMessage,
} from './types';
import { nextReconnectDelayMs, shouldGiveUpReconnect, WS_CONNECT_TIMEOUT_MS } from './wsReconnect';

const POLL_GRACE_MS = 15000;
const WS_PING_MS = 30000;

const lostApprovalMessage = () =>
  t('Lost connection while confirming — checking whether it went through.');

export type UseCoachChatOptions = {
  targetRoomId?: string | null;
};

type UseCoachChatResult = {
  roomId: string | null;
  roomName: string | null;
  isReadOnly: boolean;
  rooms: ChatRoomSummary[];
  roomsLoading: boolean;
  roomListOpen: boolean;
  setRoomListOpen: (open: boolean) => void;
  messages: CoachUIMessage[];
  displayMessages: CoachUIMessage[];
  input: string;
  setInput: (value: string) => void;
  pendingAttachments: PendingAttachment[];
  loading: boolean;
  sending: boolean;
  streaming: boolean;
  awaitingReply: boolean;
  isRealtimeConnected: boolean;
  usingPollFallback: boolean;
  /** Realtime gave up after repeated failures — replies arrive by polling. */
  realtimeUnavailable: boolean;
  error: string | null;
  sendError: string | null;
  /** Set when the reply was blocked by a plan limit rather than a failure. */
  sendQuota: QuotaInfo | null;
  notice: string | null;
  /** Approvals already submitted this session — their cards must stay hidden. */
  submittedApprovalIds: string[];
  send: (text?: string) => Promise<void>;
  applyStarter: (text: string) => void;
  resumeTurn: () => Promise<void>;
  retryTurn: () => Promise<void>;
  recoverableTurnId: string | null;
  recoverableStatus: string | null;
  loadOlder: () => Promise<void>;
  refresh: () => Promise<void>;
  selectRoom: (roomId: string) => Promise<void>;
  /** Resolves to the id of the new room, or to null if it could not be created. */
  createRoom: () => Promise<string | null>;
  /**
   * Sends a prompt on its own, without the draft in the composer, in a chat without messages.
   */
  startDiscussion: (prompt: string, session: SessionDiscussContext | null) => Promise<void>;
  /** A discussion that did not go out, to be started again. */
  failedDiscussion: { prompt: string; session: SessionDiscussContext | null } | null;
  /** Messages that did not go out and that the composer has no room for. */
  unsentMessages: FailedSend[];
  retryUnsent: (message: FailedSend) => Promise<void>;
  removeUnsent: (id: string) => void;
  refreshRooms: () => Promise<void>;
  attachFromLibrary: () => Promise<void>;
  attachFromCamera: () => Promise<void>;
  removeAttachment: (id: string) => void;
  submitToolApproval: (approval: {
    approvalId: string;
    approved: boolean;
    reason?: string;
  }) => Promise<void>;
};

export function useCoachChat(options: UseCoachChatOptions = {}): UseCoachChatResult {
  const queryClient = useQueryClient();
  const session = useRef(getAuthSessionGeneration()).current;
  const refreshRoomTools = useCallback(
    async (room: string) => {
      if (!isAuthSessionCurrent(session)) return;
      const rows = await fetchChatMessages(room).catch(() => null);
      if (rows && isAuthSessionCurrent(session)) refreshToolChanges(queryClient, room, rows);
    },
    [queryClient, session],
  );
  const targetRoomId = options.targetRoomId ?? null;

  const [roomId, setRoomId] = useState<string | null>(null);
  const [roomName, setRoomName] = useState<string | null>(null);
  const [isReadOnly, setIsReadOnly] = useState(false);
  const [rooms, setRooms] = useState<ChatRoomSummary[]>([]);
  const [roomsLoading, setRoomsLoading] = useState(false);
  const [roomListOpen, setRoomListOpen] = useState(false);
  const [composer, setComposer] = useState(EMPTY_COMPOSER);
  const { input, attachments: pendingAttachments } = composer;
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [sendError, setSendError] = useState<string | null>(null);
  const [sendQuota, setSendQuota] = useState<QuotaInfo | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [awaitedTurn, setAwaitedTurn] = useState<AwaitedTurn | null>(null);
  /** The answers to approvals in the history. They have no bubble, but turns of their own. */
  const [approvalAnswers, setApprovalAnswers] = useState<StoredChatMessage[]>([]);
  const [isRealtimeConnected, setIsRealtimeConnected] = useState(false);
  const [usingPollFallback, setUsingPollFallback] = useState(false);
  const [realtimeUnavailable, setRealtimeUnavailable] = useState(false);
  const [submittedApprovalIds, setSubmittedApprovalIds] = useState<string[]>([]);
  const [apiUrl, setApiUrl] = useState<string | null>(null);
  const [seedUsed, setSeedUsed] = useState(false);

  const roomIdRef = useRef<string | null>(null);
  const awaitedTurnRef = useRef<AwaitedTurn | null>(null);
  const approvalAnswersRef = useRef<StoredChatMessage[]>([]);
  const awaitingSince = useRef(0);
  const isReadOnlyRef = useRef(false);
  const recoveryInFlight = useRef(false);
  const [recovering, setRecovering] = useState(false);
  const messagesRef = useRef<CoachUIMessage[]>([]);
  const [outgoing] = useState(() =>
    createOutgoingMessage(coachChatFetch as unknown as typeof globalThis.fetch),
  );
  const composerRef = useRef(composer);
  /** What was not sent, by chat. The open one is in `composer`. Ends with the session. */
  const drafts = useRef(new Map<string, Composer>());
  const activeRef = useRef(true);
  const seedUsedRef = useRef(false);
  const wsRef = useRef<WebSocket | null>(null);
  const wsReconnectTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const wsPingTimer = useRef<ReturnType<typeof setInterval> | null>(null);
  const wsConnectTimeout = useRef<ReturnType<typeof setTimeout> | null>(null);
  /** Consecutive failed connect attempts; reset the moment auth succeeds. */
  const wsFailureCount = useRef(0);
  const pollTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const pollGraceUntil = useRef(0);
  // Assistant-message count captured when the grace window was armed. A reply
  // has landed only when the live count exceeds it — "the thread contains an
  // assistant message" is true in every ongoing chat and is not evidence.
  const assistantBaseline = useRef(0);
  const loadInFlight = useRef(false);
  /** A visible load is under way, or its silent follow-up is: the skeleton stays until both end. */
  const visibleLoad = useRef(false);
  const pendingLoad = useRef<MessageLoadRequest | null>(null);
  const loadGeneration = useRef(0);
  // Bumped on every room switch; guards useChat's onFinish/onError against
  // acting on a stream started for a room that is no longer active.
  const roomGeneration = useRef(0);
  /** Room generation with a send under way, so a second tap can't start another. */
  const sendLock = useRef<number | null>(null);
  /** The same for a discussion whose chat is being created. */
  const discussionLock = useRef<number | null>(null);
  const [preparingSend, setPreparingSend] = useState(false);
  const sendGeneration = useRef(0);
  const setMessagesRef = useRef<(messages: CoachUIMessage[]) => void>(() => {});
  const restartTurnPollingRef = useRef<(options?: { forceForMs?: number }) => void>(() => {});
  const loadMessagesRef = useRef<(id: string, options?: { silent?: boolean }) => Promise<boolean>>(
    async () => false,
  );
  const isRealtimeConnectedRef = useRef(false);
  const approvalInFlight = useRef(new Set<string>());
  /** Approvals sent without a reply: the server may or may not have them. */
  const unconfirmedApprovals = useRef(new Map<string, { roomId: string; lostAt: number }>());
  /** Sent again with the same id, an approval can't count twice. */
  const approvalMessageIds = useRef(new Map<string, string>());
  const bootstrappedForTarget = useRef<string | null | undefined>(undefined);
  const bootstrapRef = useRef<() => Promise<void>>(async () => {});

  useEffect(() => {
    roomIdRef.current = roomId;
  }, [roomId]);

  /** Set on the ref too: a chat can be left or settled before the next render. */
  const updateComposer = useCallback((change: (current: Composer) => Composer) => {
    composerRef.current = change(composerRef.current);
    setComposer(composerRef.current);
  }, []);
  /** A change by the athlete. From then on, the composer is theirs. */
  const editComposer = useCallback(
    (change: (current: Composer) => Partial<Composer>) =>
      updateComposer((current) => ({ ...current, ...change(current), restorableId: null })),
    [updateComposer],
  );
  const setInput = useCallback(
    (value: string) => editComposer(() => ({ input: value })),
    [editComposer],
  );

  /**
   * Set on the ref and the state together: `send()` calls `restartTurnPolling()` in the same
   * tick, before a render could sync the ref (CW-488).
   */
  const setAwaitingTurn = useCallback((turn: AwaitedTurn | null) => {
    awaitedTurnRef.current = turn;
    if (turn) awaitingSince.current = Date.now();
    setAwaitedTurn(turn);
  }, []);

  const readCurrentTurns = useCallback(
    () => readTurns(messagesRef.current, approvalAnswersRef.current),
    [],
  );
  const isAwaitingTurnStart = useCallback(
    () =>
      awaitedTurnRef.current !== null && !isTurnKnown(readCurrentTurns(), awaitedTurnRef.current),
    [readCurrentTurns],
  );
  /** Whether only the server can tell how a request of the open chat ended. */
  const needsServer = useCallback(
    () =>
      isAwaitingTurnStart() ||
      (Date.now() - awaitingSince.current <= AWAIT_TURN_HARD_LIMIT_MS &&
        [...unconfirmedApprovals.current.values()].some(
          (lost) => lost.roomId === roomIdRef.current,
        )),
    [isAwaitingTurnStart],
  );
  const updateApprovalAnswers = useCallback((rows: StoredChatMessage[]) => {
    approvalAnswersRef.current = rows;
    setApprovalAnswers(rows);
  }, []);

  useEffect(() => {
    seedUsedRef.current = seedUsed;
  }, [seedUsed]);

  useEffect(() => {
    isRealtimeConnectedRef.current = isRealtimeConnected;
  }, [isRealtimeConnected]);

  useEffect(() => {
    activeRef.current = true;
    return () => {
      activeRef.current = false;
    };
  }, []);

  const resolveApiUrl = useCallback(async () => {
    try {
      const url = await resolveChatMessagesApiUrl();
      if (activeRef.current) {
        setApiUrl(url);
      }
      return url;
    } catch (err) {
      if (activeRef.current) {
        setError(friendlyError(err, t('Could not resolve chat API')));
      }
      return null;
    }
  }, []);

  useEffect(() => {
    let cancelled = false;
    void resolveChatMessagesApiUrl()
      .then((url) => {
        if (!cancelled && activeRef.current) {
          setApiUrl(url);
        }
      })
      .catch((err) => {
        if (!cancelled && activeRef.current) {
          setError(friendlyError(err, t('Could not resolve chat API')));
        }
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const transport = useMemo(
    () =>
      new DefaultChatTransport({
        api: apiUrl || 'http://127.0.0.1/api/chat/messages',
        fetch: outgoing.fetch,
        headers: () => ({
          Accept: 'text/event-stream, application/json',
        }),
      }),
    [apiUrl, outgoing],
  );

  const returnMessage = useCallback(
    (failed: FailedSend) => {
      // It must not stay in the chat as sent.
      const kept = messagesRef.current.filter((message) => message.id !== failed.id);
      messagesRef.current = kept;
      setMessagesRef.current(kept);
      if (failed.seeded) setSeedUsed(false);
      updateComposer((current) => returnToComposer(current, failed));
    },
    [updateComposer],
  );

  const handleSendFailure = useCallback(
    (err: unknown) => {
      const quota = parseQuotaError(err, 'COACH_CHAT');
      const sendFailure = quota ? null : friendlyError(err, t('Failed to send message'));
      setSendQuota(quota);
      setSendError(sendFailure);
      const failed = outgoing.take();
      if (!failed) {
        setAwaitingTurn(null);
        return;
      }
      const failure = { ...failed, error: sendFailure, isAside: false };
      updateComposer((current) => noteFailure(current, failure));
      // The server has it: the answer comes with the history, only its stream broke off.
      if (failed.accepted && !quota) return;
      setAwaitingTurn(null);
      if (failed.accepted) return;

      returnMessage(failure);
      // It may have arrived all the same. The history tells, see `settleFailedSends`.
      if (!quota) restartTurnPollingRef.current({ forceForMs: POLL_GRACE_MS });
    },
    [outgoing, returnMessage, setAwaitingTurn, updateComposer],
  );

  const { messages, setMessages, sendMessage, stop, status, clearError } = useChat<CoachUIMessage>({
    transport,
    onData: (part) => {
      if (!shouldApplyStreamCallback(sendGeneration.current, roomGeneration.current)) return;
      const turnId =
        part.type === 'data-chat-turn' && (part.data as { turnId?: string } | null)?.turnId;
      if (turnId && isAwaitingTurnStart()) {
        setAwaitingTurn({ ...awaitedTurnRef.current, turnId });
      }
    },
    onFinish: ({ message }) => {
      // A stale callback from a room we've since switched away from — ignore it
      // so it can't resurrect the composer/typing state or write into the new
      // room's messages.
      if (!shouldApplyStreamCallback(sendGeneration.current, roomGeneration.current)) return;
      // Usually the stream only confirms that the turn is queued. Its answer arrives later.
      if (message.role === 'assistant' && messageText(message).trim()) setAwaitingTurn(null);
      const id = roomIdRef.current;
      if (id) {
        // The silent reload re-runs restartTurnPolling with fresh messages, so a
        // follow-up turn (e.g. a tool continuation) still starts the timer,
        // without polling for 15s after every ordinary reply.
        void loadMessagesRef.current(id, { silent: true });
        restartTurnPollingRef.current();
      }
    },
    onError: (err) => {
      if (!shouldApplyStreamCallback(sendGeneration.current, roomGeneration.current)) return;
      handleSendFailure(err);
    },
  });

  useEffect(() => {
    messagesRef.current = messages;
  }, [messages]);

  useEffect(() => {
    setMessagesRef.current = setMessages;
  }, [setMessages]);

  const stopTurnPolling = useCallback(() => {
    if (pollTimer.current) {
      clearTimeout(pollTimer.current);
      pollTimer.current = null;
    }
  }, []);

  /** Ends the wait for a turn that never showed up. */
  const giveUpWaiting = useCallback(() => {
    const awaited = awaitedTurnRef.current;
    setAwaitingTurn(null);
    if (sendLock.current !== null) void stop();
    // Older servers can keep a message without naming its turn. Only a loaded message has a date.
    const isDelivered =
      messagesRef.current.some((row) => row.id === awaited?.messageId && row.createdAt) ||
      (awaited?.approvalId !== undefined &&
        answeredApprovalIds(approvalAnswersRef.current).includes(awaited.approvalId));
    if (isDelivered) return;
    if (awaited?.approvalId) {
      // The history can still tell, which ends the warning.
      if (roomIdRef.current && !unconfirmedApprovals.current.has(awaited.approvalId)) {
        unconfirmedApprovals.current.set(awaited.approvalId, {
          roomId: roomIdRef.current,
          lostAt: Date.now(),
        });
      }
      setSendError(uncertainChangeMessage());
      return;
    }
    const error = unfinishedAnswerMessage();
    setSendError(error);
    const sent =
      composerRef.current.failures.find((item) => item.id === awaited?.messageId) ??
      outgoing.take();
    if (!sent || sent.id !== awaited?.messageId) return;
    // Not counted as accepted, so that it goes out again with the same id.
    returnMessage({ ...sent, accepted: false, error, isAside: false });
    restartTurnPollingRef.current({ forceForMs: POLL_GRACE_MS });
  }, [outgoing, returnMessage, setAwaitingTurn, stop]);

  /** Takes back the errors and the drafts of messages that the server has after all. */
  const settleFailedSends = useCallback(
    (rows: StoredChatMessage[]) => {
      const arrived = composerRef.current.failures.filter((failed) =>
        rows.some((row) => row.id === failed.id),
      );
      if (arrived.length === 0) return;
      setSendError((current) =>
        arrived.some((failed) => failed.error === current) ? null : current,
      );
      updateComposer((current) => dropFailures(current, arrived));
    },
    [updateComposer],
  );

  /**
   * Approvals whose reply was lost, against a history that was requested at `requestedAt`. The
   * server saves an answer before it acts on it. So when the history still has none after a while,
   * the approval never arrived and can be offered again.
   */
  const settleApprovals = useCallback(
    (id: string, rows: StoredChatMessage[], loaded: CoachUIMessage[], requestedAt: number) => {
      const answered = answeredApprovalIds(rows);
      const pending = loaded.flatMap(extractPendingApprovals).map((item) => item.toolCallId);
      const checking = lostApprovalMessage();
      const isOpen = (error: string | null) =>
        error === checking || error === uncertainChangeMessage();
      for (const [approvalId, lost] of unconfirmedApprovals.current) {
        if (lost.roomId !== id) continue;
        if (answered.includes(approvalId)) {
          unconfirmedApprovals.current.delete(approvalId);
          setSendError((current) => (isOpen(current) ? null : current));
        } else if (
          !approvalInFlight.current.has(approvalId) &&
          requestedAt - lost.lostAt > AWAIT_TURN_LIMIT_MS
        ) {
          unconfirmedApprovals.current.delete(approvalId);
          if (!pending.includes(approvalId)) continue;
          setSubmittedApprovalIds((prev) => prev.filter((item) => item !== approvalId));
          if (awaitedTurnRef.current?.approvalId === approvalId) setAwaitingTurn(null);
          setSendError((current) => (isOpen(current) ? t('Tool approval failed') : current));
        }
      }
    },
    [setAwaitingTurn],
  );

  // The server expands a row into parts. Tool rows count and are valid cursors even
  // when hydration hides them from the list.
  const history = useRef<{
    room: string;
    rows: StoredChatMessage[];
    more: boolean;
    loading: boolean;
  } | null>(null);
  const loadOlder = useCallback(async () => {
    const page = history.current;
    if (!page?.more || page.loading || page.room !== roomIdRef.current) return;
    const before = page.rows[0]?.id;
    if (!before) return;
    const generation = roomGeneration.current;
    history.current = { ...page, loading: true };
    try {
      const older = await fetchChatMessages(page.room, before);
      const latest = history.current;
      if (
        !activeRef.current ||
        generation !== roomGeneration.current ||
        roomIdRef.current !== page.room ||
        latest?.rows[0]?.id !== before
      )
        return;
      const known = new Set(latest.rows.map((row) => row.id));
      const added = older.filter((row) => !known.has(row.id));
      const rows = [...added, ...latest.rows];
      history.current = { ...latest, rows, more: older.length >= 50 && added.length > 0 };
      queryClient.setQueryData(chatMessagesQueryKey(page.room), rows);
      const current = messagesRef.current;
      const visible = new Set(current.map((row) => row.id));
      const prefix = hydrateCoachMessages(rows).filter(
        (row) => !visible.has(row.id) && !known.has(row.id),
      );
      messagesRef.current = [...prefix, ...current];
      setMessagesRef.current(messagesRef.current);
      updateApprovalAnswers(rows.filter((row) => row.role === 'tool'));
    } catch (err) {
      if (generation === roomGeneration.current)
        setNotice(friendlyError(err, t('Something went wrong')));
    } finally {
      if (generation === roomGeneration.current && history.current)
        history.current = { ...history.current, loading: false };
    }
  }, [queryClient, updateApprovalAnswers]);

  /** Resolves to true once this call has put the server's messages on the screen. */
  const loadMessages = useCallback(
    async (id: string, options?: { silent?: boolean }): Promise<boolean> => {
      if (!activeRef.current) return false;
      const silent = options?.silent ?? false;
      const request: MessageLoadRequest = { roomId: id, silent };

      if (loadInFlight.current) {
        pendingLoad.current = coalescePendingLoad(pendingLoad.current, request, roomIdRef.current);
        if (!silent) {
          visibleLoad.current = true;
          setLoading(true);
        }
        return false;
      }

      loadInFlight.current = true;
      const targetId = id;
      const targetSilent = silent;
      // Clear any coalesce entry for this start; later requests re-queue via pendingLoad.
      if (pendingLoad.current?.roomId === targetId) {
        pendingLoad.current = null;
      }
      const generation = ++loadGeneration.current;

      try {
        if (!targetSilent) {
          visibleLoad.current = true;
          setLoading(true);
        }
        const requestedAt = Date.now();
        let newest = await fetchChatMessages(targetId);
        // Reconnect may have missed more than one page. Bridge the gap before merging.
        const previous = history.current;
        if (previous?.room === targetId && previous.rows.length) {
          const ids = new Set(previous.rows.map((row) => row.id));
          let full = newest.length >= 50;
          while (
            full &&
            newest[0] &&
            !newest.some((row) => ids.has(row.id)) &&
            activeRef.current &&
            roomIdRef.current === targetId &&
            loadGeneration.current === generation
          ) {
            const older = await fetchChatMessages(targetId, newest[0].id);
            if (!older.length || older[0]?.id === newest[0].id) break;
            newest = [...older, ...newest];
            full = older.length >= 50;
          }
        }
        if (!isAuthSessionCurrent(session)) return false;
        refreshToolChanges(queryClient, targetId, newest);
        if (
          !shouldApplyMessageLoad({
            isActive: activeRef.current,
            requestGeneration: generation,
            currentGeneration: loadGeneration.current,
            requestedRoomId: targetId,
            activeRoomId: roomIdRef.current,
          })
        ) {
          return false;
        }
        const page =
          history.current?.room === targetId
            ? history.current
            : { room: targetId, rows: [], more: false, loading: false };
        const first = page.rows.findIndex((row) => row.id === newest[0]?.id);
        const prefix = newest.length >= 50 && first > 0 ? page.rows.slice(0, first) : [];
        const loaded = [...prefix, ...newest];
        history.current = {
          ...page,
          rows: loaded,
          more: prefix.length ? page.more : newest.length >= 50,
        };

        queryClient.setQueryData(chatMessagesQueryKey(targetId), loaded);
        const transformed = hydrateCoachMessages(loaded);
        const merged = mergeLoadedMessages(messagesRef.current, transformed);
        messagesRef.current = merged;
        setMessagesRef.current(merged);
        updateApprovalAnswers(loaded.filter((row) => row.role === 'tool'));
        settleFailedSends(loaded);
        settleApprovals(targetId, loaded, transformed, requestedAt);
        if (transformed.length > 0) {
          setSeedUsed(true);
        }
        setError(null);
        restartTurnPollingRef.current();
        return true;
      } catch (err) {
        if (
          !shouldApplyMessageLoad({
            isActive: activeRef.current,
            requestGeneration: generation,
            currentGeneration: loadGeneration.current,
            requestedRoomId: targetId,
            activeRoomId: roomIdRef.current,
          })
        ) {
          return false;
        }
        const cached = queryClient.getQueryData<StoredChatMessage[]>(
          chatMessagesQueryKey(targetId),
        );
        if (cached && cached.length > 0 && (!targetSilent || messagesRef.current.length === 0)) {
          history.current = {
            room: targetId,
            rows: cached,
            loading: false,
            more: cached.length >= 50,
          };
          const transformed = hydrateCoachMessages(cached);
          messagesRef.current = transformed;
          setMessagesRef.current(transformed);
          updateApprovalAnswers(cached.filter((row) => row.role === 'tool'));
          if (transformed.length > 0) setSeedUsed(true);
          setError(null);
          setNotice(t('You’re offline — showing last saved chat'));
        } else if (!targetSilent) {
          setError(friendlyError(err, t('Failed to load messages')));
        }
        return false;
      } finally {
        loadInFlight.current = false;
        const followUp = resolveFollowUpLoad({
          pending: pendingLoad.current,
          activeRoomId: roomIdRef.current,
          completedRoomId: targetId,
        });
        if (followUp) {
          pendingLoad.current = null;
          void loadMessagesRef.current(followUp.roomId, { silent: followUp.silent });
        } else if (visibleLoad.current) {
          visibleLoad.current = false;
          setLoading(false);
        }
      }
    },
    [queryClient, session, settleApprovals, settleFailedSends, updateApprovalAnswers],
  );

  useEffect(() => {
    loadMessagesRef.current = loadMessages;
  }, [loadMessages]);

  const restartTurnPolling = useCallback(
    (options?: { forceForMs?: number }) => {
      if (!activeRef.current) return;
      if (options?.forceForMs && options.forceForMs > 0) {
        pollGraceUntil.current = Date.now() + options.forceForMs;
        // Snapshot what "already replied" looks like right now, so the reply we
        // are about to wait for is distinguishable from the previous one.
        assistantBaseline.current = countAssistantMessages(messagesRef.current);
      }

      stopTurnPolling();

      const id = roomIdRef.current;
      if (
        !shouldPollTurn({
          roomId: id,
          hasActiveTurn: activeTurns(readCurrentTurns()).length > 0,
          awaitingTurnStart: needsServer(),
          assistantCount: countAssistantMessages(messagesRef.current),
          assistantBaseline: assistantBaseline.current,
          pollGraceUntil: pollGraceUntil.current,
          now: Date.now(),
        })
      ) {
        setUsingPollFallback(false);
        return;
      }

      setUsingPollFallback(!isRealtimeConnectedRef.current);

      const poll = async (timer: ReturnType<typeof setTimeout>) => {
        if (!activeRef.current || !roomIdRef.current) {
          stopTurnPolling();
          return;
        }

        const currentId = roomIdRef.current;
        const generation = roomGeneration.current;
        const activeBefore = activeTurns(readCurrentTurns());

        // Without the state of the room, the messages themselves show how far the turn is.
        const roomState = await fetchRoomState(currentId).catch(() => null);
        const serverIsIdle = roomState !== null && !isActiveTurnStatus(roomState.activeTurnStatus);
        const activeIds = new Set(activeBefore.map((turn) => turn.turnId));
        const isUnsettled = () => needsServer() || composerRef.current.failures.length > 0;
        let isLoaded = false;
        if (!serverIsIdle || isUnsettled() || activeTurns(readCurrentTurns()).length > 0) {
          isLoaded = await loadMessagesRef.current(currentId, { silent: true });
          if (serverIsIdle && isLoaded && roomGeneration.current === generation) {
            const stale = activeTurns(readCurrentTurns()).filter((turn) =>
              activeIds.has(turn.turnId),
            );
            if (stale.length > 0) {
              messagesRef.current = dropStaleStatus(messagesRef.current, stale);
              setMessagesRef.current(messagesRef.current);
              updateApprovalAnswers(dropStaleStatus(approvalAnswersRef.current, stale));
            }
          }
        }
        if (roomGeneration.current === generation && isAwaitingTurnStart()) {
          const waitedMs = Date.now() - awaitingSince.current;
          const isInFlight =
            sendLock.current !== null ||
            approvalInFlight.current.has(awaitedTurnRef.current?.approvalId ?? '');
          const isMissing = serverIsIdle && isLoaded && !isInFlight;
          if (waitedMs > (isMissing ? AWAIT_TURN_LIMIT_MS : AWAIT_TURN_HARD_LIMIT_MS)) {
            giveUpWaiting();
          }
        }

        if (
          shouldStopTurnPolling({
            roomId: roomIdRef.current,
            hasActiveTurn: activeTurns(readCurrentTurns()).length > 0,
            awaitingTurnStart: needsServer(),
            assistantCount: countAssistantMessages(messagesRef.current),
            assistantBaseline: assistantBaseline.current,
            pollGraceUntil: pollGraceUntil.current,
            now: Date.now(),
          })
        ) {
          stopTurnPolling();
          setUsingPollFallback(false);
        } else if (pollTimer.current === timer) {
          // A load that got through has started the next one already.
          schedule(roomState !== null || isLoaded);
        }
      };
      const schedule = (isServerReachable: boolean) => {
        const waitedMs = needsServer() ? Date.now() - awaitingSince.current : 0;
        const timer = setTimeout(() => void poll(timer), pollDelayMs(waitedMs, isServerReachable));
        pollTimer.current = timer;
      };
      schedule(true);
    },
    [
      giveUpWaiting,
      isAwaitingTurnStart,
      needsServer,
      readCurrentTurns,
      stopTurnPolling,
      updateApprovalAnswers,
    ],
  );

  const cleanupWebSocket = useCallback(() => {
    if (wsReconnectTimer.current) {
      clearTimeout(wsReconnectTimer.current);
      wsReconnectTimer.current = null;
    }
    if (wsConnectTimeout.current) {
      clearTimeout(wsConnectTimeout.current);
      wsConnectTimeout.current = null;
    }
    if (wsPingTimer.current) {
      clearInterval(wsPingTimer.current);
      wsPingTimer.current = null;
    }
    const socket = wsRef.current;
    wsRef.current = null;
    socket?.close();
    setIsRealtimeConnected(false);
  }, []);

  const connectWebSocketRef = useRef<() => Promise<void>>(async () => {});

  /** Count a failed attempt and schedule the next one, or give up. */
  const scheduleReconnect = useCallback(() => {
    if (!activeRef.current) return;
    if (wsReconnectTimer.current) clearTimeout(wsReconnectTimer.current);
    wsReconnectTimer.current = null;
    wsFailureCount.current += 1;
    if (shouldGiveUpReconnect(wsFailureCount.current)) {
      // Stop hammering the instance. Replies still arrive: every send arms the
      // poll fallback, and the state is surfaced so the UI can say so.
      setRealtimeUnavailable(true);
      return;
    }
    wsReconnectTimer.current = setTimeout(() => {
      wsReconnectTimer.current = null;
      if (activeRef.current) {
        void connectWebSocketRef.current();
      }
    }, nextReconnectDelayMs(wsFailureCount.current));
  }, []);

  const connectWebSocket = useCallback(async () => {
    if (!activeRef.current || wsRef.current) return;

    const instanceBaseUrl = await getInstanceUrl();
    if (!activeRef.current || wsRef.current) return;
    if (!instanceBaseUrl) {
      setUsingPollFallback(true);
      restartTurnPollingRef.current({ forceForMs: POLL_GRACE_MS });
      scheduleReconnect();
      return;
    }

    let socket: WebSocket;
    try {
      socket = new WebSocket(websocketUrlFromInstance(instanceBaseUrl));
    } catch {
      setUsingPollFallback(true);
      restartTurnPollingRef.current({ forceForMs: POLL_GRACE_MS });
      scheduleReconnect();
      return;
    }

    wsRef.current = socket;
    setIsRealtimeConnected(false);

    /** A timeout, an error and the close event can all report the end of the same socket. */
    const handleClosed = () => {
      if (wsRef.current !== socket) return;
      wsRef.current = null;
      setIsRealtimeConnected(false);
      if (wsPingTimer.current) {
        clearInterval(wsPingTimer.current);
        wsPingTimer.current = null;
      }
      if (wsConnectTimeout.current) {
        clearTimeout(wsConnectTimeout.current);
        wsConnectTimeout.current = null;
      }

      if (activeTurns(readCurrentTurns()).length > 0 || needsServer()) {
        setUsingPollFallback(true);
        restartTurnPollingRef.current({ forceForMs: POLL_GRACE_MS });
      }

      // Exponential backoff with a cap, and a hard stop after
      // WS_MAX_RECONNECT_ATTEMPTS consecutive failures (CW-494b).
      scheduleReconnect();
    };

    // A socket that never fires open/error/close (black-holed by a captive
    // portal or a proxy that accepts the TCP connection and then stalls) would
    // otherwise pin the chat in non-realtime mode for the whole session, since
    // connectWebSocket early-returns while wsRef is set.
    if (wsConnectTimeout.current) clearTimeout(wsConnectTimeout.current);
    wsConnectTimeout.current = setTimeout(() => {
      wsConnectTimeout.current = null;
      try {
        socket.close();
      } catch {
        // ignore
      }
      // close() on a stalled socket may never call back.
      handleClosed();
    }, WS_CONNECT_TIMEOUT_MS);

    socket.onopen = async () => {
      try {
        const token = await fetchWebsocketToken();
        if (wsRef.current !== socket) return;
        socket.send(JSON.stringify({ type: 'authenticate', token }));
        if (wsPingTimer.current) clearInterval(wsPingTimer.current);
        wsPingTimer.current = setInterval(() => {
          if (socket.readyState === WebSocket.OPEN) {
            socket.send('ping');
          }
        }, WS_PING_MS);
      } catch {
        if (wsRef.current !== socket) return;
        setUsingPollFallback(true);
        restartTurnPollingRef.current({ forceForMs: POLL_GRACE_MS });
        // onclose counts the failure and backs off — an instance with no
        // token endpoint must not be retried every 3s forever.
        socket.close();
      }
    };

    socket.onmessage = (event) => {
      if (wsRef.current !== socket) return;
      try {
        const data = JSON.parse(String(event.data)) as {
          type?: string;
          roomId?: string;
          turnId?: string;
          messageId?: string;
          textDelta?: string;
          textLength?: number;
          runId?: string;
          status?: string;
          failureReason?: string | null;
          quotaExceeded?: boolean;
          quota?: Record<string, unknown> | null;
          message?: StoredChatMessage;
        };

        if (data.type === 'authenticated') {
          wsFailureCount.current = 0;
          setRealtimeUnavailable(false);
          if (wsConnectTimeout.current) {
            clearTimeout(wsConnectTimeout.current);
            wsConnectTimeout.current = null;
          }
          setIsRealtimeConnected(true);
          setUsingPollFallback(false);
          const id = roomIdRef.current;
          if (id) void loadMessagesRef.current(id, { silent: true });
          return;
        }

        const currentRoom = roomIdRef.current;
        if (!isAuthSessionCurrent(session)) return;
        if (data.roomId && data.type === 'chat_message_upsert' && data.message)
          refreshToolChanges(queryClient, data.roomId, [data.message]);
        if (!currentRoom || data.roomId !== currentRoom) {
          if (
            data.roomId &&
            data.type === 'chat_turn_status' &&
            data.status &&
            isTerminalTurnStatus(data.status)
          )
            void refreshRoomTools(data.roomId);
          return;
        }

        if (
          data.type === 'chat_assistant_text_delta' &&
          typeof data.textDelta === 'string' &&
          data.messageId &&
          data.turnId
        ) {
          {
            const next = applyAssistantTextDelta(messagesRef.current, {
              messageId: data.messageId,
              turnId: data.turnId,
              textDelta: data.textDelta,
              textLength: data.textLength,
              runId: data.runId,
              status: data.status,
            });
            messagesRef.current = next;
            setMessagesRef.current(next);
          }
          return;
        }

        if (data.type === 'chat_message_upsert' && data.message) {
          {
            const next = upsertChatMessage(messagesRef.current, data.message);
            messagesRef.current = next;
            setMessagesRef.current(next);
          }
          if (
            data.message.role === 'assistant' &&
            isTerminalTurnStatus(data.message.metadata?.turnStatus)
          ) {
            void loadMessagesRef.current(currentRoom, { silent: true });
          }
          return;
        }

        if (data.type === 'chat_turn_status' && data.turnId) {
          if (data.status && isTerminalTurnStatus(data.status)) {
            const failure = {
              reason: data.failureReason,
              quotaExceeded: data.quotaExceeded,
              quota: data.quota,
            };
            const next = applyTurnStatus(messagesRef.current, data.turnId, data.status, failure);
            messagesRef.current = next;
            setMessagesRef.current(next);
            updateApprovalAnswers(
              applyTurnStatus(approvalAnswersRef.current, data.turnId, data.status, failure),
            );
            void loadMessagesRef.current(currentRoom, { silent: true });
          }
        }
      } catch {
        // ignore malformed frames
      }
    };

    socket.onclose = handleClosed;

    socket.onerror = () => {
      socket.close();
    };
  }, [
    needsServer,
    queryClient,
    readCurrentTurns,
    refreshRoomTools,
    scheduleReconnect,
    session,
    updateApprovalAnswers,
  ]);

  useEffect(() => {
    restartTurnPollingRef.current = restartTurnPolling;
    connectWebSocketRef.current = connectWebSocket;
  }, [restartTurnPolling, connectWebSocket]);

  const keepDraft = useCallback(
    (id: string) => {
      // A message on its way is cut off by the change of the chat and may not have arrived.
      const cutOff = outgoing.take();
      const kept =
        cutOff && !cutOff.accepted
          ? returnToComposer(composerRef.current, { ...cutOff, error: null, isAside: false })
          : composerRef.current;
      const failures = kept.failures.filter((failed) => !failed.accepted);
      if (kept.input || kept.attachments.length > 0 || failures.length > 0) {
        drafts.current.set(id, {
          ...kept,
          attachments: kept.attachments.map((item) => ({ ...item, uploading: false })),
          failures,
        });
      } else {
        drafts.current.delete(id);
      }
    },
    [outgoing],
  );

  const applyActiveRoom = useCallback(
    async (room: ChatRoomSummary, options?: { clearMessages?: boolean }) => {
      if (roomIdRef.current) keepDraft(roomIdRef.current);
      const draft = drafts.current.get(room.roomId) ?? EMPTY_COMPOSER;
      drafts.current.delete(room.roomId);
      // Stop any in-flight reply stream for the room we're leaving — otherwise
      // its late text-delta/onFinish/onError callbacks can keep writing into
      // the new room's messages, and the turn poll can never stop while
      // `awaiting` stays true (CW-165).
      void stop();
      roomGeneration.current += 1;
      stopTurnPolling();
      pollGraceUntil.current = 0;
      assistantBaseline.current = 0;
      setAwaitingTurn(null);
      awaitingSince.current = Date.now();
      updateApprovalAnswers([]);
      updateComposer(() => draft);
      clearError();

      setRoomId(room.roomId);
      setRoomName(room.roomName || 'Coach Watts');
      setIsReadOnly(Boolean(room.isReadOnly));
      isReadOnlyRef.current = Boolean(room.isReadOnly);
      roomIdRef.current = room.roomId;
      recoveryInFlight.current = false;
      setRecovering(false);
      history.current = null;
      // Invalidate any in-flight fetch for the previous room.
      loadGeneration.current += 1;
      setSeedUsed(false);
      seedUsedRef.current = false;
      setSendError(draft.failures.filter((failed) => failed.error).at(-1)?.error ?? null);
      setSendQuota(null);
      if (options?.clearMessages !== false) {
        // Update the ref synchronously too — setMessages/messagesRef sync
        // otherwise happens via a render-driven effect, leaving a brief window
        // where hasActiveTurn(messagesRef.current) still sees the old room's
        // messages (e.g. from restartTurnPolling running before that effect).
        messagesRef.current = [];
        setMessagesRef.current([]);
      }
      const generation = roomGeneration.current;
      await loadMessages(room.roomId);
      // They may still arrive, see `settleFailedSends`.
      if (composerRef.current.failures.length > 0 && roomGeneration.current === generation) {
        restartTurnPollingRef.current({ forceForMs: POLL_GRACE_MS });
      }
    },
    [
      clearError,
      keepDraft,
      loadMessages,
      setAwaitingTurn,
      stop,
      stopTurnPolling,
      updateApprovalAnswers,
      updateComposer,
    ],
  );

  const refreshRooms = useCallback(async () => {
    setRoomsLoading(true);
    try {
      const loaded = await fetchChatRooms();
      if (!activeRef.current) return;
      queryClient.setQueryData(CHAT_ROOMS_QUERY_KEY, loaded);
      setRooms(loaded);
    } catch {
      const cached = queryClient.getQueryData<ChatRoomSummary[]>(CHAT_ROOMS_QUERY_KEY);
      if (cached && activeRef.current) setRooms(cached);
    } finally {
      if (activeRef.current) setRoomsLoading(false);
    }
  }, [queryClient]);

  const selectRoom = useCallback(
    async (nextRoomId: string) => {
      // Close the sheet BEFORE any async work: flipping the pageSheet Modal's
      // `visible` while the owner re-renders mid-transition can orphan an empty,
      // undismissable sheet over the app (issue 060).
      setRoomListOpen(false);
      if (nextRoomId === roomIdRef.current) return;
      const room = rooms.find((item) => item.roomId === nextRoomId);
      if (!room) {
        const generation = roomGeneration.current;
        const loaded = await fetchChatRooms();
        setRooms(loaded);
        // The athlete opened another chat meanwhile.
        if (roomGeneration.current !== generation) return;
        const found = findRoomById(loaded, nextRoomId);
        if (!found) {
          setNotice(t('Chat not found. Opening a session instead.'));
          const decision = decideSessionOpen(loaded);
          if (decision.action === 'select') {
            await applyActiveRoom(decision.room);
          } else {
            const created = await createChatRoom();
            setRooms((prev) => [created, ...prev.filter((r) => r.roomId !== created.roomId)]);
            if (roomGeneration.current === generation) await applyActiveRoom(created);
          }
          return;
        }
        await applyActiveRoom(found);
        return;
      }
      await applyActiveRoom(room);
    },
    [applyActiveRoom, rooms],
  );

  const openNewRoom = useCallback(async () => {
    // Close the sheet before async work — see selectRoom / issue 060.
    setRoomListOpen(false);
    setSendError(null);
    const generation = roomGeneration.current;
    try {
      const created = await createChatRoom();
      setRooms((prev) => [created, ...prev.filter((r) => r.roomId !== created.roomId)]);
      // The athlete opened another chat meanwhile, so this one only joins the list.
      if (roomGeneration.current !== generation) return { roomId: created.roomId, error: null };
      await applyActiveRoom(created);
      setNotice(null);
      return { roomId: created.roomId, error: null };
    } catch (err) {
      const error = friendlyError(err, t('Failed to create chat'));
      if (roomGeneration.current === generation) setSendError(error);
      return { roomId: null, error };
    }
  }, [applyActiveRoom]);
  const createRoom = useCallback(async () => (await openNewRoom()).roomId, [openNewRoom]);

  useEffect(() => {
    let cancelled = false;

    async function bootstrap() {
      // Avoid re-bootstrapping the same target repeatedly (e.g. focus), but re-run when target changes.
      // A link without a room leaves the open one alone.
      if (roomIdRef.current && (!targetRoomId || bootstrappedForTarget.current === targetRoomId)) {
        bootstrappedForTarget.current = targetRoomId;
        return;
      }
      bootstrappedForTarget.current = targetRoomId;

      setLoading(true);
      setError(null);
      setNotice(null);
      try {
        const loadedRooms = await fetchChatRooms();
        if (cancelled || !activeRef.current) return;
        queryClient.setQueryData(CHAT_ROOMS_QUERY_KEY, loadedRooms);
        setRooms(loadedRooms);

        if (targetRoomId) {
          const targeted = findRoomById(loadedRooms, targetRoomId);
          if (targeted) {
            await applyActiveRoom(targeted);
            void connectWebSocket();
            return;
          }
          setNotice(t('Chat not found. Starting a session instead.'));
        }

        const decision = decideSessionOpen(loadedRooms);
        if (decision.action === 'select') {
          await applyActiveRoom(decision.room);
        } else {
          const created = await createChatRoom();
          if (cancelled || !activeRef.current) return;
          queryClient.setQueryData(CHAT_ROOMS_QUERY_KEY, (prev: ChatRoomSummary[] | undefined) => [
            created,
            ...(prev ?? loadedRooms).filter((r) => r.roomId !== created.roomId),
          ]);
          setRooms((prev) => [created, ...prev.filter((r) => r.roomId !== created.roomId)]);
          await applyActiveRoom(created);
        }
        void connectWebSocket();
      } catch (err) {
        if (cancelled || !activeRef.current) return;
        const cachedRooms = queryClient.getQueryData<ChatRoomSummary[]>(CHAT_ROOMS_QUERY_KEY);
        if (cachedRooms && cachedRooms.length > 0) {
          setRooms(cachedRooms);
          setNotice(t('You’re offline — showing last saved chat'));
          const targeted = targetRoomId ? findRoomById(cachedRooms, targetRoomId) : null;
          const decision = targeted
            ? { action: 'select' as const, room: targeted }
            : decideSessionOpen(cachedRooms);
          // Can't create rooms offline — reopen last cached room as a fallback.
          const room = decision.action === 'select' ? decision.room : cachedRooms[0];
          if (room) {
            await applyActiveRoom(room);
          } else {
            setError(friendlyError(err, t('Failed to open Coach chat')));
            setLoading(false);
          }
          return;
        }
        setError(friendlyError(err, t('Failed to open Coach chat')));
        setLoading(false);
      }
    }

    bootstrapRef.current = bootstrap;
    void bootstrap();

    return () => {
      cancelled = true;
    };
    // Intentionally re-run when deep-link room target changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [targetRoomId]);

  useEffect(() => {
    return () => {
      stopTurnPolling();
      cleanupWebSocket();
    };
  }, [cleanupWebSocket, stopTurnPolling]);

  const turns = useMemo(() => readTurns(messages, approvalAnswers), [approvalAnswers, messages]);
  const awaitingTurnStart = awaitedTurn !== null && !isTurnKnown(turns, awaitedTurn);
  const hasActiveTurn = activeTurns(turns).length > 0;
  const streaming = status === 'streaming' || hasActiveTurn || awaitingTurnStart;
  const sending = preparingSend || status === 'submitted' || status === 'streaming';

  const recoverable = useMemo(
    () => (recovering || awaitingTurnStart ? null : findRecoverableTurn(turns)),
    [awaitingTurnStart, recovering, turns],
  );

  const ensureAttachmentsUploaded = useCallback(async (): Promise<PendingAttachment[]> => {
    const next = [...pendingAttachments];
    const generation = roomGeneration.current;
    const publish = () => {
      // The room changed: these belong to the old one.
      if (roomGeneration.current !== generation) return;
      updateComposer((current) => ({ ...current, attachments: [...next] }));
    };
    for (let i = 0; i < next.length; i += 1) {
      const item = next[i];
      if (!item || item.uploadedUrl) continue;
      next[i] = { ...item, uploading: true, error: null };
      publish();
      try {
        const uploaded = await uploadChatImage({
          uri: item.localUri,
          mediaType: item.mediaType,
          filename: item.filename,
        });
        next[i] = {
          ...item,
          uploading: false,
          uploadedUrl: uploaded.url,
          filename: uploaded.filename || item.filename,
          error: null,
        };
      } catch (err) {
        next[i] = {
          ...item,
          uploading: false,
          error: friendlyError(err, t('Upload failed')),
        };
        publish();
        throw new Error(next[i]?.error || 'Upload failed');
      }
      publish();
      if (roomGeneration.current !== generation) break;
    }
    return next;
  }, [pendingAttachments, updateComposer]);

  const sendTurn = useCallback(
    async (
      rawText?: string,
      /** A prompt of the app: it goes out alone and leaves the draft in the composer. */
      discussion?: { session: SessionDiscussContext | null },
      /** Goes out again as it was, also without the draft. */
      unsent?: FailedSend,
    ) => {
      const isFromComposer = !discussion && !unsent;
      const text = unsent?.text ?? (rawText ?? input).trim();
      if (!roomIdRef.current || !apiUrl) return;
      if (isReadOnlyRef.current) {
        setSendError(t('This chat is read-only. Start a new chat to continue.'));
        return;
      }
      if (!text && !unsent && (discussion || pendingAttachments.length === 0)) return;
      // Checked on a ref: a second tap arrives before `sending` can re-render the button.
      const generation = roomGeneration.current;
      if (sendLock.current === generation) return;
      sendLock.current = generation;
      const releaseLock = () => {
        if (sendLock.current === generation) sendLock.current = null;
      };

      const freshFeedback = feedbackOnSendStart();
      setSendError(freshFeedback.sendError);
      setSendQuota(freshFeedback.sendQuota);
      clearError();

      let uploaded = unsent?.attachments ?? [];
      try {
        setPreparingSend(true);
        if (isFromComposer) uploaded = await ensureAttachmentsUploaded();
      } catch (err) {
        releaseLock();
        if (roomGeneration.current === generation) {
          setSendError(friendlyError(err, t('Failed to upload photo')));
        }
        return;
      } finally {
        setPreparingSend(false);
      }
      if (roomGeneration.current !== generation) {
        // The athlete moved to another chat during the upload; don't post this one there.
        releaseLock();
        return;
      }

      let outbound = text;
      const seeded = !seedUsedRef.current && messagesRef.current.length === 0;
      if (!seedUsedRef.current && messagesRef.current.length === 0 && text) {
        const session = discussion?.session;
        const sessionSeed = session ? buildSessionCoachSeedContext(session) : null;
        const { timeZone, day } = currentProfileDay(queryClient);
        const today = queryClient.getQueryData<TodayViewModel>(todayQueryKey(day));
        const recoveryWindow =
          queryClient.getQueryData<RecoveryContextItem[]>(RECOVERY_CONTEXT_KEY);
        const recovery = recoveryWindow
          ? filterActiveToday(recoveryWindow, day, timeZone)
          : undefined;
        const seed = sessionSeed || buildCoachSeedContext({ today, activeRecovery: recovery });
        outbound = withSeedPrefix(text, seed);
        setSeedUsed(true);
      } else if (!seedUsedRef.current && messagesRef.current.length === 0) {
        setSeedUsed(true);
      }

      const parts: Record<string, unknown>[] = [];
      if (outbound) {
        parts.push({ type: 'text', text: outbound });
      }
      for (const attachment of uploaded) {
        if (!attachment.uploadedUrl) continue;
        parts.push({
          type: 'file',
          url: attachment.uploadedUrl,
          mediaType: attachment.mediaType,
          filename: attachment.filename,
        });
      }

      const next = { text, attachments: uploaded, discussion: discussion ?? null };
      const messageId =
        unsent?.id ??
        composerRef.current.failures.find((failed) => isSameMessage(failed, next))?.id ??
        generateId();
      if (discussion) {
        // From here on, it belongs to this chat alone, whichever offered to start it again.
        for (const [id, draft] of drafts.current) {
          const failures = draft.failures.filter((failed) => !isSameDiscussion(failed, next));
          drafts.current.set(id, { ...draft, failures });
        }
      }
      updateComposer((current) => {
        const others = current.failures.filter((failed) => failed.id !== messageId);
        if (unsent) return { ...current, failures: others };
        if (discussion) {
          const failures = others.filter((failed) => !failed.discussion);
          return { ...current, failures };
        }
        const failures = others.filter((failed) => failed.isAside);
        return { ...EMPTY_COMPOSER, failures, restorableId: messageId };
      });
      setAwaitingTurn({ messageId });
      // Tag this stream with the room generation live right now, so a late
      // onFinish/onError firing after a room switch can recognize itself as
      // stale (see shouldApplyStreamCallback) instead of touching the new room.
      sendGeneration.current = roomGeneration.current;
      outgoing.hold({ ...next, id: messageId, seeded });
      restartTurnPolling({ forceForMs: POLL_GRACE_MS });

      // Named here: a chat that was just created may not have been rendered yet.
      const request = { body: { roomId: roomIdRef.current } };
      try {
        await sendMessage(
          { id: messageId, role: 'user', parts } as Parameters<typeof sendMessage>[0],
          request,
        );
      } catch (err) {
        if (roomGeneration.current === generation) handleSendFailure(err);
      } finally {
        releaseLock();
      }
    },
    [
      apiUrl,
      clearError,
      ensureAttachmentsUploaded,
      handleSendFailure,
      input,
      pendingAttachments.length,
      queryClient,
      restartTurnPolling,
      sendMessage,
      setAwaitingTurn,
      outgoing,
      updateComposer,
    ],
  );

  const send = useCallback((text?: string) => sendTurn(text), [sendTurn]);
  const retryUnsent = useCallback(
    (message: FailedSend) => sendTurn(undefined, undefined, message),
    [sendTurn],
  );
  const removeUnsent = useCallback(
    (id: string) => {
      const removed = composerRef.current.failures.find((failed) => failed.id === id);
      if (!removed) return;
      setSendError((current) => (current === removed.error ? null : current));
      updateComposer((current) => dropFailures(current, [removed]));
    },
    [updateComposer],
  );
  const unsentMessages = useMemo(
    () => composer.failures.filter((failed) => failed.isAside),
    [composer.failures],
  );
  const failedDiscussion = useMemo(() => {
    const failed = composer.failures.find((item) => item.discussion && !item.accepted);
    return failed ? { prompt: failed.text, session: failed.discussion?.session ?? null } : null;
  }, [composer.failures]);

  const startDiscussion = useCallback(
    async (prompt: string, session: SessionDiscussContext | null) => {
      if (messagesRef.current.length > 0 || isReadOnlyRef.current) {
        const generation = roomGeneration.current;
        if (discussionLock.current === generation) return;
        discussionLock.current = generation;
        const created = await openNewRoom();
        if (discussionLock.current === generation) discussionLock.current = null;
        if (!created.roomId && roomGeneration.current === generation) {
          const failed = { text: prompt.trim(), attachments: [], discussion: { session } };
          updateComposer((current) =>
            noteFailure(current, {
              ...failed,
              id: generateId(),
              seeded: false,
              accepted: false,
              error: created.error,
              isAside: false,
            }),
          );
        }
        // Without a new chat, or when the athlete opened another one meanwhile, nothing goes out.
        if (!created.roomId || roomIdRef.current !== created.roomId) return;
      }
      await sendTurn(prompt, { session });
    },
    [openNewRoom, sendTurn, updateComposer],
  );

  const attach = useCallback(
    async (pick: typeof captureChatPhoto) => {
      if (isReadOnly) return;
      const id = roomIdRef.current;
      const result = await pick(pendingAttachments.length);
      // A link can open another chat behind the picker.
      if (roomIdRef.current !== id) {
        if (!id || !result.ok) return;
        const draft = drafts.current.get(id) ?? EMPTY_COMPOSER;
        const attachments = [...draft.attachments, ...result.attachments];
        drafts.current.set(id, { ...draft, attachments, restorableId: null });
        return;
      }
      if (!result.ok) {
        if (result.reason !== 'cancelled') setSendError(result.message);
        return;
      }
      setSendError(null);
      editComposer((current) => ({
        attachments: [...current.attachments, ...result.attachments],
      }));
    },
    [editComposer, isReadOnly, pendingAttachments.length],
  );
  const attachFromLibrary = useCallback(() => attach(pickChatImagesFromLibrary), [attach]);
  const attachFromCamera = useCallback(() => attach(captureChatPhoto), [attach]);

  const removeAttachment = useCallback(
    (id: string) =>
      editComposer((current) => ({
        attachments: current.attachments.filter((item) => item.id !== id),
      })),
    [editComposer],
  );

  const submitToolApproval = useCallback(
    async (approval: { approvalId: string; approved: boolean; reason?: string }) => {
      const currentRoomId = roomIdRef.current;
      if (!currentRoomId) return;
      if (approvalInFlight.current.has(approval.approvalId)) return;
      const generation = roomGeneration.current;
      const messageId =
        approvalMessageIds.current.get(approval.approvalId) ??
        `approval-${approval.approvalId}-${Date.now()}`;
      approvalMessageIds.current.set(approval.approvalId, messageId);
      approvalInFlight.current.add(approval.approvalId);
      setSendError(null);
      setSendQuota(null);

      // Feedback BEFORE the request, not after it. The submission streams a
      // whole agent turn, so awaiting it first left the athlete looking at an
      // unchanged approval card for the full tool latency (CW-494a).
      setSubmittedApprovalIds((prev) =>
        prev.includes(approval.approvalId) ? prev : [...prev, approval.approvalId],
      );
      setAwaitingTurn({ approvalId: approval.approvalId });
      restartTurnPolling({ forceForMs: POLL_GRACE_MS });

      try {
        await submitChatToolApproval({
          roomId: currentRoomId,
          messageId,
          approvalId: approval.approvalId,
          approved: approval.approved,
          reason: approval.reason,
        });
        approvalInFlight.current.delete(approval.approvalId);
        if (!isAuthSessionCurrent(session)) return;
        if (activeRef.current && roomIdRef.current === currentRoomId) {
          await loadMessages(currentRoomId, { silent: true });
        } else await refreshRoomTools(currentRoomId);
      } catch (err) {
        approvalInFlight.current.delete(approval.approvalId);
        if (!isAuthSessionCurrent(session)) return;
        const failure = classifyApprovalFailure(err, {
          rejected: friendlyError(err, t('Tool approval failed')),
          unknown: lostApprovalMessage(),
        });
        // Noted for every chat: the athlete may have opened another one and come back later.
        if (failure.resubmittable) {
          // The server answered and refused, so nothing ran: give the card back.
          setSubmittedApprovalIds((prev) => prev.filter((id) => id !== approval.approvalId));
        } else {
          if (!activeRef.current || roomIdRef.current !== currentRoomId)
            void refreshRoomTools(currentRoomId);
          unconfirmedApprovals.current.set(approval.approvalId, {
            roomId: currentRoomId,
            lostAt: Date.now(),
          });
        }
        if (roomGeneration.current !== generation) {
          restartTurnPolling();
          return;
        }
        if (failure.resubmittable) {
          setAwaitingTurn(null);
          pollGraceUntil.current = 0;
        } else {
          setAwaitingTurn({ approvalId: approval.approvalId });
        }
        restartTurnPolling();
        if (isQuotaRefusal(err)) {
          setSendQuota(parseQuotaError(err, 'COACH_CHAT'));
          return;
        }
        // Otherwise the write may already have landed — keep the card hidden and
        // let polling/reload show the real outcome instead of inviting a second,
        // duplicating approval.
        setSendError(failure.message);
      }
    },
    [loadMessages, refreshRoomTools, restartTurnPolling, session, setAwaitingTurn],
  );

  const recoverTurn = useCallback(
    async (action: 'resume' | 'retry') => {
      const currentRoomId = roomIdRef.current;
      const turnId = recoverable?.turnId;
      if (!currentRoomId || !turnId || recoveryInFlight.current) return;
      recoveryInFlight.current = true;
      setRecovering(true);
      setSendError(null);
      setSendQuota(null);
      const generation = roomGeneration.current;
      try {
        let awaited: AwaitedTurn = { turnId };
        if (action === 'resume') await resumeChatTurn(turnId);
        else awaited = { turnId: await retryChatTurn(turnId) };
        if (roomGeneration.current !== generation) return;
        if (action === 'resume') {
          messagesRef.current = restartTurn(messagesRef.current, turnId);
          setMessagesRef.current(messagesRef.current);
          updateApprovalAnswers(restartTurn(approvalAnswersRef.current, turnId));
        }
        // A load that is under way may still show the turn as it was.
        loadGeneration.current += 1;
        setAwaitingTurn(awaited);
        restartTurnPolling({ forceForMs: POLL_GRACE_MS });
        await loadMessages(currentRoomId, { silent: true });
      } catch (err) {
        if (roomGeneration.current !== generation) return;
        const quota = parseQuotaError(err, 'COACH_CHAT');
        setSendQuota(quota);
        if (!quota) {
          setSendError(
            friendlyError(err, action === 'resume' ? t('Resume failed') : t('Retry failed')),
          );
        }
      } finally {
        if (roomGeneration.current === generation) {
          recoveryInFlight.current = false;
          setRecovering(false);
        }
      }
    },
    [loadMessages, recoverable?.turnId, restartTurnPolling, setAwaitingTurn, updateApprovalAnswers],
  );
  const resumeTurn = useCallback(() => recoverTurn('resume'), [recoverTurn]);
  const retryTurn = useCallback(() => recoverTurn('retry'), [recoverTurn]);

  const refresh = useCallback(async () => {
    let currentApiUrl = apiUrl;
    if (!currentApiUrl) {
      currentApiUrl = await resolveApiUrl();
    }
    if (!roomIdRef.current) {
      await bootstrapRef.current();
      return;
    }
    if (currentApiUrl) {
      await loadMessages(roomIdRef.current);
    }
  }, [apiUrl, loadMessages, resolveApiUrl]);

  const displayMessages = useMemo(() => {
    const visible = visibleCoachMessages(markFailedApprovals(messages, findFailedApprovals(turns)));
    const needsTyping =
      (awaitingTurnStart || hasActiveTurn) &&
      !visible.some((m) => m.role === 'assistant' && isActiveTurnStatus(m.metadata?.turnStatus));

    if (!needsTyping) return visible;

    return [
      ...visible,
      {
        id: `typing-${roomId || 'room'}`,
        role: 'assistant' as const,
        parts: [],
        content: '',
        createdAt: new Date(),
        metadata: { syntheticTyping: true, turnStatus: 'STREAMING' },
      },
    ];
  }, [awaitingTurnStart, hasActiveTurn, messages, roomId, turns]);

  return {
    roomId,
    roomName,
    isReadOnly,
    rooms,
    roomsLoading,
    roomListOpen,
    setRoomListOpen,
    messages,
    displayMessages,
    input,
    setInput,
    pendingAttachments,
    loading: (loading || !apiUrl) && !error,
    sending,
    streaming,
    awaitingReply: streaming,
    isRealtimeConnected,
    usingPollFallback,
    realtimeUnavailable,
    // Failed sends are in `sendError`: this one replaces an empty chat, composer included.
    error,
    sendError: sendError ?? (sendQuota ? null : (recoverable?.failure?.message ?? null)),
    sendQuota: sendQuota ?? (sendError ? null : (recoverable?.failure?.quota ?? null)),
    notice,
    submittedApprovalIds,
    send,
    startDiscussion,
    failedDiscussion,
    unsentMessages,
    retryUnsent,
    removeUnsent,
    applyStarter: setInput,
    resumeTurn,
    retryTurn,
    recoverableTurnId: recoverable?.turnId ?? null,
    recoverableStatus: recoverable?.status ?? null,
    loadOlder,
    refresh,
    selectRoom,
    createRoom,
    refreshRooms,
    attachFromLibrary,
    attachFromCamera,
    removeAttachment,
    submitToolApproval,
  };
}

export function previewMessageText(message: CoachUIMessage): string {
  return displayMessageText(message);
}
