vi.mock('@/src/features/watch/watchSync', () => ({ syncWatchWorkouts: vi.fn() }));
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, fireEvent, render, renderHook, screen } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { ApiError } from '@/src/api/errors';
import type { StoredChatMessage } from '@/src/features/coach/types';

const api = vi.hoisted(() => ({
  createChatRoom: vi.fn(),
  fetchChatMessages: vi.fn(),
  fetchChatRooms: vi.fn(),
  fetchRoomState: vi.fn(),
  fetchWebsocketToken: vi.fn(),
  resumeChatTurn: vi.fn(),
  retryChatTurn: vi.fn(),
  submitChatToolApproval: vi.fn(),
  uploadChatImage: vi.fn(),
  websocketUrlFromInstance: () => 'wss://coach.test/api/websocket',
}));
const post = vi.hoisted(() => vi.fn());
const pickImages = vi.hoisted(() => vi.fn());

vi.mock('@/src/features/coach/api', () => api);
vi.mock('@/src/features/coach/coachFetch', () => ({
  coachChatFetch: post,
  resolveChatMessagesApiUrl: async () => 'https://coach.test/api/chat/messages',
}));
vi.mock('@/src/config/instance', () => ({ getInstanceUrl: async () => 'https://coach.test' }));
vi.mock('@/src/features/coach/attachments', () => ({
  pickChatImagesFromLibrary: pickImages,
  captureChatPhoto: vi.fn(),
}));
vi.mock('@/src/features/recovery/useRecovery', () => ({ RECOVERY_CONTEXT_KEY: ['recovery'] }));
vi.mock('@/src/features/today/useToday', () => ({
  todayQueryKey: (day: string) => ['today', day],
}));
vi.mock('@/src/features/coach/useCoachDictation', () => ({
  useCoachDictation: () => ({ clearError: vi.fn(), toggleRecording: vi.fn() }),
}));
vi.mock('@/src/features/coach/TypingIndicator', () => ({ TypingIndicator: () => null }));
vi.mock('@/src/features/coach/RoomListSheet', () => ({ RoomListSheet: () => null }));
vi.mock('@/src/features/subscriptions/QuotaLimitCard', () => ({ QuotaLimitCard: () => null }));
vi.mock('@/src/features/coach/reportAnswer', () => ({ askToReportAnswer: vi.fn() }));
vi.mock('@/src/features/coach/markdownLite', async () => {
  const { Text } = await import('react-native');
  return { MarkdownLite: ({ text }: { text: string }) => <Text>{text}</Text> };
});
vi.mock('@/src/components/Skeleton', () => ({ CoachChatSkeleton: () => null }));
vi.mock('@/src/components/Spinner', () => ({ Spinner: () => null }));
vi.mock('@/src/components/AnimatedView', async () => ({
  AnimatedView: (await import('react-native')).View,
}));
vi.mock('react-native-reanimated', async () => {
  const { View } = await import('react-native');
  const animation = { duration: () => animation, springify: () => animation } as Record<
    string,
    unknown
  >;
  for (const name of ['damping', 'stiffness']) animation[name] = () => animation;
  return {
    default: { View },
    FadeIn: animation,
    FadeInDown: animation,
    FadeInRight: animation,
    FadeOut: animation,
    LinearTransition: animation,
  };
});

import { CoachChat } from '@/src/features/coach/CoachChat';
import { setSessionDiscuss } from '@/src/features/coach/sessionDiscussStore';
import { useCoachChat } from '@/src/features/coach/useCoachChat';

class FakeSocket {
  static OPEN = 1;
  static all: FakeSocket[] = [];
  readyState = 1;
  onopen?: () => void;
  onclose?: () => void;
  onerror?: () => void;
  onmessage?: (event: { data: string }) => void;
  constructor() {
    FakeSocket.all.push(this);
  }
  send() {}
  /** The system reports the end of the connection later. */
  close() {
    setTimeout(() => this.onclose?.(), 20);
  }
}

const HOUR = '2026-12-25T10:';
let minute = 0;
/** Server rows, oldest first. */
function row(
  id: string,
  role: 'user' | 'assistant' | 'tool',
  content: string,
  metadata: StoredChatMessage['metadata'] = {},
): StoredChatMessage {
  minute += 1;
  return {
    id,
    role,
    content,
    parts: content ? [{ type: 'text', text: content }] : [],
    createdAt: `${HOUR}${String(minute).padStart(2, '0')}:00.000Z`,
    metadata,
  };
}

const rooms = [
  { roomId: 'a', roomName: 'A', index: Date.now() },
  { roomId: 'b', roomName: 'B', index: Date.now() - 1000 },
];
let history: Record<string, StoredChatMessage[]>;
let activeTurn: string | null;

const accepted = () =>
  new Response(
    `data: ${JSON.stringify({ type: 'data-chat-turn', data: { turnId: 't2', status: 'QUEUED' }, transient: true })}\n\ndata: [DONE]\n\n`,
    { headers: { 'content-type': 'text/event-stream' } },
  );
const sentBodies = () =>
  post.mock.calls.map(([, init]) => JSON.parse(init.body)) as {
    roomId: string;
    messages: { id: string; parts: { type: string; text?: string }[] }[];
  }[];

const wrapper = ({ children }: { children: ReactNode }) => (
  <QueryClientProvider client={new QueryClient()}>{children}</QueryClientProvider>
);
const pass = (ms: number) => act(async () => void (await vi.advanceTimersByTimeAsync(ms)));

async function openChat() {
  const { result } = renderHook(() => useCoachChat({ targetRoomId: 'a' }), { wrapper });
  await pass(50);
  expect(result.current.loading).toBe(false);
  return result;
}
const texts = (chat: { current: ReturnType<typeof useCoachChat> }) =>
  chat.current.displayMessages.map((message) =>
    message.metadata?.syntheticTyping
      ? '…'
      : message.parts.map((part) => (part.type === 'text' ? part.text : '')).join(''),
  );

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime('2026-12-25T11:00:00.000Z');
  vi.stubGlobal('WebSocket', FakeSocket);
  FakeSocket.all = [];
  minute = 0;
  activeTurn = null;
  history = {
    a: [row('u1', 'user', 'Hi'), row('a1', 'assistant', 'Hello', { turnStatus: 'COMPLETED' })],
    b: [],
  };
  api.fetchChatRooms.mockResolvedValue(rooms);
  api.fetchChatMessages.mockImplementation(async (room: string) => history[room] ?? []);
  api.fetchRoomState.mockImplementation(async () => ({ activeTurnStatus: activeTurn }));
  api.createChatRoom.mockResolvedValue({ roomId: 'new', roomName: 'New' });
  post.mockImplementation(async () => accepted());
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

function socketSends(data: object) {
  return act(async () => FakeSocket.all.at(-1)!.onmessage!({ data: JSON.stringify(data) }));
}

it('shows an answer that was finished between two polls', async () => {
  const chat = await openChat();
  await act(async () => void chat.current.send('How was my ride?'));
  const id = sentBodies()[0]!.messages.at(-1)!.id;
  history.a!.push(row(id, 'user', 'How was my ride?', { turnId: 't2', turnStatus: 'QUEUED' }));
  await pass(100);
  expect(texts(chat).at(-1)).toBe('…');

  history.a = [
    ...history.a!.slice(0, 2),
    { ...history.a![2]!, metadata: { turnId: 't2', turnStatus: 'COMPLETED' } },
    row('a2', 'assistant', 'Solid.', { turnId: 't2', turnStatus: 'COMPLETED' }),
  ];
  await pass(3000);
  expect(texts(chat)).toEqual(['Hi', 'Hello', 'How was my ride?', 'Solid.']);
  expect(chat.current.awaitingReply).toBe(false);
  const requests = api.fetchRoomState.mock.calls.length;
  await pass(30_000);
  expect(api.fetchRoomState.mock.calls.length).toBe(requests);
});

it('stops waiting for a message whose turn an older server no longer has', async () => {
  history.a!.push(row('u2', 'user', 'Old one', { turnId: 'gone', turnStatus: 'QUEUED' }));
  const chat = await openChat();
  await pass(4000);
  expect(chat.current.awaitingReply).toBe(false);
});

it('replaces a longer draft with the finished answer', async () => {
  const chat = await openChat();
  const delta = { type: 'chat_assistant_text_delta', roomId: 'a', turnId: 't2', messageId: 'a2' };
  history.a!.push(row('a2', 'assistant', 'Hello', { turnId: 't2', turnStatus: 'STREAMING' }));
  await act(async () => void chat.current.refresh());
  await pass(10);
  await socketSends({ ...delta, textDelta: 'lo', textLength: 5, status: 'STREAMING' });
  expect(texts(chat).at(-1)).toBe('Hello');
  await socketSends({ ...delta, textDelta: ' there', textLength: 11, status: 'STREAMING' });
  expect(texts(chat).at(-1)).toBe('Hello there');
  await socketSends({
    type: 'chat_message_upsert',
    roomId: 'a',
    message: {
      ...history.a![2]!,
      content: 'Hello!',
      parts: [{ type: 'text', text: 'Hello!' }],
      metadata: { turnId: 't2', turnStatus: 'COMPLETED' },
    },
  });
  expect(texts(chat).at(-1)).toBe('Hello!');
});

it('keeps a question below the earlier messages while it is being sent', async () => {
  post.mockReturnValue(new Promise(() => {}));
  const chat = await openChat();
  await act(async () => void chat.current.send('Second'));
  await socketSends({
    type: 'chat_message_upsert',
    roomId: 'a',
    message: row('a2', 'assistant', 'Answer', { turnId: 't2', turnStatus: 'STREAMING' }),
  });
  expect(texts(chat)).toEqual(['Hi', 'Hello', 'Second', 'Answer']);
});

it('shows a resumed answer and stops waiting', async () => {
  const question = row('u2', 'user', 'Plan?', { turnId: 't2', turnStatus: 'INTERRUPTED' });
  history.a!.push(
    question,
    row('a2', 'assistant', 'Half', { turnId: 't2', turnStatus: 'INTERRUPTED' }),
  );
  const chat = await openChat();
  expect(chat.current.recoverableStatus).toBe('INTERRUPTED');
  api.resumeChatTurn.mockImplementation(async () => {
    activeTurn = 'QUEUED';
    history.a = [
      ...history.a!.slice(0, 2),
      { ...question, metadata: { turnId: 't2', turnStatus: 'QUEUED' } },
      {
        ...history.a![3]!,
        content: ' ',
        parts: [],
        metadata: { turnId: 't2', turnStatus: 'QUEUED' },
      },
    ];
  });
  await act(async () => void chat.current.resumeTurn());
  await pass(2000);
  expect(chat.current.awaitingReply).toBe(true);
  expect(chat.current.recoverableTurnId).toBeNull();

  activeTurn = null;
  history.a = [
    ...history.a!.slice(0, 2),
    { ...question, metadata: { turnId: 't2', turnStatus: 'COMPLETED' } },
    {
      ...history.a![3]!,
      content: 'Finished',
      parts: [{ type: 'text', text: 'Finished' }],
      metadata: { turnId: 't2', turnStatus: 'COMPLETED' },
    },
  ];
  await pass(3000);
  expect(texts(chat).at(-1)).toBe('Finished');
  expect(chat.current.awaitingReply).toBe(false);
});

it('offers a retry only while the last turn has no answer', async () => {
  const failed = { turnId: 't1', turnStatus: 'FAILED' };
  history.a = [row('u1', 'user', 'Plan?', failed), row('a1', 'assistant', '', failed)];
  const chat = await openChat();
  expect(chat.current.recoverableTurnId).toBe('t1');
  api.retryChatTurn.mockImplementation(async () => {
    const done = { turnId: 't2', turnStatus: 'COMPLETED' };
    history.a!.push(row('u2', 'user', 'Plan?', done), row('a2', 'assistant', 'Here', done));
    return 't2';
  });
  await act(async () => void chat.current.retryTurn());
  await pass(2000);
  expect(texts(chat).at(-1)).toBe('Here');
  expect(chat.current.recoverableTurnId).toBeNull();
  expect(chat.current.awaitingReply).toBe(false);
});

it('does not wait in another chat for the answer to a retry', async () => {
  const failed = { turnId: 't1', turnStatus: 'FAILED' };
  history.a = [row('u1', 'user', 'Plan?', failed)];
  const chat = await openChat();
  let finish!: (turnId: string) => void;
  api.retryChatTurn.mockReturnValue(new Promise((resolve) => (finish = resolve)));
  await act(async () => void chat.current.retryTurn());
  await act(async () => void chat.current.selectRoom('b'));
  await act(async () => finish('t2'));
  await pass(100);
  expect(chat.current.roomId).toBe('b');
  expect(chat.current.awaitingReply).toBe(false);
});

it.each([
  ['Quota exceeded for chat.', true],
  ['Chat turn failed before execution.', false],
])('explains a turn that failed before it had an answer: %s', async (reason, isQuota) => {
  history.a!.push(
    row('u2', 'user', 'Plan?', { turnId: 't2', turnStatus: 'FAILED', turnFailureReason: reason }),
  );
  const chat = await openChat();
  expect(chat.current.recoverableTurnId).toBe('t2');
  expect(Boolean(chat.current.sendQuota)).toBe(isQuota);
  expect(Boolean(chat.current.sendError)).toBe(!isQuota);
});

it('gives an approval back when the plan limit refuses the answer', async () => {
  const chat = await openChat();
  api.submitChatToolApproval.mockRejectedValue(new ApiError('Quota exceeded for chat.', 429));
  await act(
    async () => void chat.current.submitToolApproval({ approvalId: 'c1', approved: false }),
  );
  await pass(5000);
  expect(chat.current.submittedApprovalIds).toEqual([]);
  expect(chat.current.sendQuota).toBeTruthy();
  expect(chat.current.awaitingReply).toBe(false);
});

it('keeps an approval hidden after a lost connection, and stops waiting in the end', async () => {
  const chat = await openChat();
  api.submitChatToolApproval.mockRejectedValue(new TypeError('Network request failed'));
  await act(async () => void chat.current.submitToolApproval({ approvalId: 'c1', approved: true }));
  await pass(10_000);
  expect(chat.current.awaitingReply).toBe(true);
  await pass(30_000);
  expect(chat.current.awaitingReply).toBe(false);
  expect(chat.current.submittedApprovalIds).toEqual(['c1']);
});

/** The answer to an approval, as the history keeps it. */
const approvalRow = (id: string, approvalId: string, metadata: StoredChatMessage['metadata']) => ({
  ...row(id, 'tool', '', metadata),
  parts: [{ type: 'tool-approval-response', toolCallId: approvalId, approvalId, approved: true }],
});
const mealRequest = () =>
  row('ask', 'assistant', 'Log it?', {
    turnId: 't0',
    turnStatus: 'COMPLETED',
    pendingApprovals: [{ toolCallId: 'c1', toolName: 'log_nutrition_meal' }],
  });
const withTurn = (id: string, turnStatus: string, more: object = {}) => {
  history.a = history.a!.map((item) =>
    item.metadata?.turnId === id
      ? { ...item, metadata: { ...item.metadata, turnStatus, ...more } }
      : item,
  );
};

describe('a message whose request lost its connection', () => {
  const offline = async () => {
    throw new TypeError('Network request failed');
  };

  it('goes out again with the same id while nobody knows whether it arrived', async () => {
    const chat = await openChat();
    post.mockImplementationOnce(offline);
    api.fetchChatMessages.mockImplementation(offline);
    act(() => chat.current.setInput('How was my ride?'));
    await act(async () => void chat.current.send());
    await pass(20_000);
    expect(chat.current.input).toBe('How was my ride?');
    expect(chat.current.sendError).toBeTruthy();
    await act(async () => void chat.current.send());
    await pass(100);
    const [first, second] = sentBodies().map((body) => body.messages.at(-1)!.id);
    expect(second).toBe(first);
  });

  it('gets a new id once it was changed', async () => {
    const chat = await openChat();
    post.mockImplementationOnce(offline);
    await act(async () => void chat.current.send('How was my ride?'));
    await pass(100);
    await act(async () => void chat.current.send('How was my run?'));
    await pass(100);
    const [first, second] = sentBodies().map((body) => body.messages.at(-1)!.id);
    expect(second).not.toBe(first);
  });

  it('leaves the composer, and its error goes, when it did arrive', async () => {
    const chat = await openChat();
    post.mockImplementationOnce(async (_url: string, init: { body: string }) => {
      const id = JSON.parse(init.body).messages.at(-1).id;
      const done = { turnId: 't2', turnStatus: 'COMPLETED' };
      history.a!.push(row(id, 'user', 'Ride?', done), row('a2', 'assistant', 'Solid.', done));
      return offline();
    });
    await act(async () => void chat.current.send('Ride?'));
    await pass(3000);
    expect(texts(chat)).toEqual(['Hi', 'Hello', 'Ride?', 'Solid.']);
    expect(chat.current.input).toBe('');
    expect(chat.current.sendError).toBeNull();
    expect(chat.current.awaitingReply).toBe(false);
  });
});

describe('the turn of an approval', () => {
  it('is waited for while an earlier question gets its answer', async () => {
    history.a!.push(
      mealRequest(),
      row('u1b', 'user', 'And tomorrow?', { turnId: 't1', turnStatus: 'STREAMING' }),
    );
    activeTurn = 'STREAMING';
    const chat = await openChat();
    api.submitChatToolApproval.mockImplementation(async () => {
      history.a!.push(approvalRow('ok', 'c1', { turnId: 't2', turnStatus: 'QUEUED' }));
    });
    await act(
      async () => void chat.current.submitToolApproval({ approvalId: 'c1', approved: true }),
    );
    await pass(2000);
    withTurn('t1', 'COMPLETED');
    history.a!.push(row('a1b', 'assistant', 'Rest.', { turnId: 't1', turnStatus: 'COMPLETED' }));
    await pass(20_000);
    expect(chat.current.awaitingReply).toBe(true);

    withTurn('t2', 'COMPLETED');
    activeTurn = null;
    history.a!.push(row('a2', 'assistant', 'Logged.', { turnId: 't2', turnStatus: 'COMPLETED' }));
    await pass(3000);
    expect(texts(chat).at(-1)).toBe('Logged.');
    expect(chat.current.awaitingReply).toBe(false);
  });

  it('is found again when the chat is opened, whether it waits or failed', async () => {
    history.a!.push(mealRequest(), approvalRow('ok', 'c1', { turnId: 't2', turnStatus: 'QUEUED' }));
    activeTurn = 'QUEUED';
    const chat = await openChat();
    expect(chat.current.awaitingReply).toBe(true);
    withTurn('t2', 'FAILED', { turnFailureReason: 'Chat turn failed before execution.' });
    activeTurn = null;
    await pass(3000);
    expect(chat.current.awaitingReply).toBe(false);
    expect(chat.current.sendError).toBeTruthy();
    expect(chat.current.recoverableTurnId).toBe('t2');
  });
});

describe('an approval whose reply was lost', () => {
  const approve = async (chat: Awaited<ReturnType<typeof openChat>>) => {
    api.submitChatToolApproval.mockRejectedValue(new TypeError('Network request failed'));
    await act(
      async () => void chat.current.submitToolApproval({ approvalId: 'c1', approved: true }),
    );
  };

  it('is offered again once the server has no answer to it after a while', async () => {
    history.a!.push(mealRequest());
    const chat = await openChat();
    await approve(chat);
    await pass(25_000);
    expect(chat.current.submittedApprovalIds).toEqual(['c1']);
    await pass(15_000);
    expect(chat.current.submittedApprovalIds).toEqual([]);
    expect(chat.current.awaitingReply).toBe(false);
    expect(chat.current.sendError).toBe('Tool approval failed');
  });

  it('stays hidden while the server cannot be asked, and in a chat opened again', async () => {
    history.a!.push(mealRequest());
    const chat = await openChat();
    await approve(chat);
    await act(async () => void chat.current.selectRoom('b'));
    await pass(1000);
    await act(async () => void chat.current.selectRoom('a'));
    await pass(1000);
    expect(chat.current.submittedApprovalIds).toEqual(['c1']);
    api.fetchChatMessages.mockRejectedValue(new TypeError('Network request failed'));
    await pass(120_000);
    expect(chat.current.submittedApprovalIds).toEqual(['c1']);
  });

  it('is not offered again when the server has the answer', async () => {
    history.a!.push(mealRequest());
    const chat = await openChat();
    await approve(chat);
    const done = { turnId: 't2', turnStatus: 'COMPLETED' };
    history.a!.push(approvalRow('ok', 'c1', done), row('a2', 'assistant', 'Logged.', done));
    await pass(60_000);
    expect(chat.current.submittedApprovalIds).toEqual(['c1']);
    expect(chat.current.sendError).toBeNull();
    expect(texts(chat).at(-1)).toBe('Logged.');
  });
});

it('explains the failure of the last question when an earlier answer comes later', async () => {
  const failed = { turnId: 't2', turnStatus: 'FAILED', turnFailureReason: 'Quota exceeded.' };
  const first = { turnId: 't1', turnStatus: 'COMPLETED' };
  history.a!.push(
    row('u2', 'user', 'First', first),
    row('u3', 'user', 'Second', failed),
    row('a2', 'assistant', 'To the first', first),
  );
  const chat = await openChat();
  expect(chat.current.sendQuota).toBeTruthy();
  expect(chat.current.recoverableTurnId).toBe('t2');
});

it.each(['FAILED', 'INTERRUPTED'])(
  'does not offer to repeat a change that may be saved: %s',
  async (turnStatus) => {
    const turn = { turnId: 't2', turnStatus, turnFailureCode: 'chat_uncertain_change' };
    history.a!.push(row('u2', 'user', 'Log oats', turn), row('a2', 'assistant', 'Half', turn));
    const chat = await openChat();
    expect(chat.current.sendError).toContain('may already be saved');
    expect(chat.current.recoverableTurnId).toBeNull();
  },
);

it('counts a stalled connection once', async () => {
  const chat = await openChat();
  await pass(280_000);
  expect(FakeSocket.all).toHaveLength(6);
  expect(chat.current.realtimeUnavailable).toBe(true);
  await pass(120_000);
  expect(FakeSocket.all).toHaveLength(6);
});

it('keeps the draft when the open chat is selected again', async () => {
  const chat = await openChat();
  act(() => chat.current.setInput('My draft'));
  await act(async () => void chat.current.selectRoom('a'));
  expect(chat.current.input).toBe('My draft');
});

describe('a discussion started from another screen', () => {
  const session = (title: string) => setSessionDiscuss({ kind: 'planned', id: title, title });
  const show = (props: Partial<Parameters<typeof CoachChat>[0]> = {}) => (
    <CoachChat targetRoomId="a" onActionHandled={vi.fn()} {...props} />
  );
  const sentText = (index: number) => JSON.stringify(sentBodies()[index]);

  it('goes to a new chat without the photo that waits in the open one', async () => {
    pickImages.mockResolvedValue({
      ok: true,
      attachments: [
        { id: 'p', localUri: 'file:///lunch.jpg', mediaType: 'image/jpeg', filename: 'lunch.jpg' },
      ],
    });
    api.uploadChatImage.mockResolvedValue({ url: 'https://coach.test/lunch.jpg' });
    const { rerender } = render(show({ autoAttach: 'library' }), { wrapper });
    await pass(100);
    expect(screen.getByLabelText('Attached photo')).toBeTruthy();
    session('Tempo');
    rerender(show({ discussSession: true }));
    await pass(100);
    expect(sentBodies()).toHaveLength(1);
    expect(sentBodies()[0]!.roomId).toBe('new');
    expect(sentText(0)).toContain('Tempo');
    expect(sentText(0)).not.toContain('lunch.jpg');
  });

  it('works again for the next workout', async () => {
    const { rerender } = render(show(), { wrapper });
    await pass(100);
    for (const title of ['Tempo', 'Long run']) {
      session(title);
      rerender(show({ discussSession: true }));
      await pass(100);
      rerender(show());
      await pass(100);
    }
    expect(sentText(0)).toContain('Tempo');
    expect(sentText(1)).toContain('Long run');
  });

  it('sends nothing to the open chat when the new one cannot be created', async () => {
    api.createChatRoom.mockRejectedValueOnce(new Error('offline'));
    session('Tempo');
    render(show({ discussSession: true }), { wrapper });
    await pass(100);
    expect(post).not.toHaveBeenCalled();
    fireEvent.click(screen.getByText('Retry'));
    await pass(100);
    expect(sentBodies()[0]!.roomId).toBe('new');
    expect(sentText(0)).toContain('Tempo');
  });

  it('stays out of the draft when it fails', async () => {
    api.fetchChatRooms.mockResolvedValue([rooms[1]]);
    const { result: chat } = renderHook(() => useCoachChat({ targetRoomId: 'b' }), { wrapper });
    await pass(50);
    act(() => chat.current.setInput('How much water?'));
    post.mockRejectedValueOnce(new TypeError('Network request failed'));
    const ride = { kind: 'planned' as const, id: 'h', title: 'Hill ride' };
    await act(async () => void chat.current.startDiscussion('Discuss', ride));
    await pass(100);
    expect(chat.current.failedDiscussion).toEqual({ prompt: 'Discuss', session: ride });
    expect(sentText(0)).toContain('Hill ride');
    await act(async () => void chat.current.send());
    await pass(100);
    expect(sentText(1)).toContain('How much water?');
    expect(sentText(1)).not.toContain('Hill ride');
  });

  it('does not take over from a chat opened while its own was being created', async () => {
    const chat = await openChat();
    let create!: (room: object) => void;
    api.createChatRoom.mockReturnValueOnce(new Promise((resolve) => (create = resolve)));
    await act(async () => void chat.current.startDiscussion('Discuss', null));
    await act(async () => void chat.current.selectRoom('b'));
    act(() => chat.current.setInput('My draft'));
    await act(async () => create({ roomId: 'new', roomName: 'New' }));
    await pass(100);
    expect(chat.current.roomId).toBe('b');
    expect(chat.current.input).toBe('My draft');
    expect(post).not.toHaveBeenCalled();
  });
});

describe('an approval that failed while the chat went on', () => {
  const next = { turnId: 't3', turnStatus: 'COMPLETED' };
  const failed = { turnId: 't2', turnStatus: 'FAILED', turnFailureReason: 'Out of memory.' };
  const goOn = () =>
    history.a!.push(
      row('u3', 'user', 'And tomorrow?', next),
      row('a3', 'assistant', 'Rest.', next),
    );
  const outcome = /^Couldn't complete Log Nutrition Meal/;

  it('is reported where it was asked for', async () => {
    history.a!.push(mealRequest(), approvalRow('ok', 'c1', failed));
    goOn();
    render(<CoachChat targetRoomId="a" />, { wrapper });
    await pass(100);
    expect(screen.getByText(outcome)).toBeTruthy();
    expect(screen.queryByText('Approve')).toBeNull();
  });

  it('warns when the change may be saved', async () => {
    const uncertain = { ...failed, turnFailureCode: 'chat_uncertain_change' };
    history.a!.push(mealRequest(), approvalRow('ok', 'c1', uncertain));
    goOn();
    render(<CoachChat targetRoomId="a" />, { wrapper });
    await pass(100);
    expect(screen.getByText(/may already be saved/)).toBeTruthy();
  });

  it('is settled by a retry that worked, and a refusal needs no report', async () => {
    const done = { turnId: 't4', turnStatus: 'COMPLETED' };
    const refusal = approvalRow('no', 'c2', { ...failed, turnId: 't5' });
    refusal.parts[0]!.approved = false;
    history.a!.push(
      mealRequest(),
      row('ask2', 'assistant', 'Another?', {
        pendingApprovals: [{ toolCallId: 'c2', toolName: 'log_nutrition_meal' }],
      }),
      approvalRow('ok', 'c1', failed),
      refusal,
      { ...row('ok2', 'tool', '', done), parts: [{ type: 'tool-result', toolCallId: 'c1' }] },
    );
    goOn();
    render(<CoachChat targetRoomId="a" />, { wrapper });
    await pass(100);
    expect(screen.getByText('Rest.')).toBeTruthy();
    expect(screen.queryByText(outcome)).toBeNull();
  });
});

describe('a message that never shows up in the history', () => {
  it('comes back with an error although the state of the chat cannot be read', async () => {
    const chat = await openChat();
    api.fetchRoomState.mockRejectedValue(new Error('Server error'));
    await act(async () => void chat.current.send('How was my ride?'));
    await pass(120_000);
    expect(chat.current.awaitingReply).toBe(true);
    const requests = api.fetchRoomState.mock.calls.length;
    expect(requests).toBeLessThan(50);
    await pass(60_000);
    expect(chat.current.awaitingReply).toBe(false);
    expect(chat.current.sendError).toContain('could not finish this answer');
    expect(chat.current.input).toBe('How was my ride?');
    expect(texts(chat)).toEqual(['Hi', 'Hello']);

    const before = api.fetchRoomState.mock.calls.length;
    await pass(60_000);
    expect(api.fetchRoomState.mock.calls.length).toBe(before);
    await act(async () => void chat.current.send());
    await pass(100);
    const [first, second] = sentBodies().map((body) => body.messages.at(-1)!.id);
    expect(second).toBe(first);
  });

  it('leaves a message alone that an older server keeps without its turn', async () => {
    const chat = await openChat();
    await act(async () => void chat.current.send('How was my ride?'));
    history.a!.push(row(sentBodies()[0]!.messages.at(-1)!.id, 'user', 'How was my ride?'));
    await pass(60_000);
    expect(chat.current.awaitingReply).toBe(false);
    expect(chat.current.input).toBe('');
    expect(texts(chat).at(-1)).toBe('How was my ride?');
  });
});

it('stops asking about a lost approval after a while without a server', async () => {
  history.a!.push(mealRequest());
  const chat = await openChat();
  const lost = new TypeError('Network request failed');
  api.submitChatToolApproval.mockRejectedValue(lost);
  api.fetchChatMessages.mockRejectedValue(lost);
  api.fetchRoomState.mockRejectedValue(lost);
  await act(async () => void chat.current.submitToolApproval({ approvalId: 'c1', approved: true }));
  await pass(200_000);
  expect(chat.current.awaitingReply).toBe(false);
  expect(chat.current.sendError).toContain('may already be saved');
  const requests = api.fetchRoomState.mock.calls.length;
  await pass(60_000);
  expect(api.fetchRoomState.mock.calls.length).toBe(requests);
});

describe('what was not sent in a chat', () => {
  it('is still there after a discussion in a new one', async () => {
    const photo = { id: 'p', localUri: 'file:///lunch.jpg', mediaType: 'image/jpeg' };
    pickImages.mockResolvedValue({ ok: true, attachments: [{ ...photo, filename: 'lunch.jpg' }] });
    const chat = await openChat();
    await act(async () => void chat.current.attachFromLibrary());
    act(() => chat.current.setInput('How much is this?'));
    await act(async () => void chat.current.startDiscussion('Discuss', null));
    await pass(100);
    expect(chat.current.roomId).toBe('new');
    expect(chat.current.input).toBe('');
    expect(chat.current.pendingAttachments).toEqual([]);
    await act(async () => void chat.current.selectRoom('a'));
    await pass(100);
    expect(chat.current.input).toBe('How much is this?');
    expect(chat.current.pendingAttachments).toMatchObject([photo]);
  });

  it('includes a message cut off on its way, unless it did arrive', async () => {
    const chat = await openChat();
    post.mockReturnValue(new Promise(() => {}));
    await act(async () => void chat.current.send('How was my ride?'));
    await act(async () => void chat.current.selectRoom('b'));
    await pass(100);
    expect(chat.current.input).toBe('');
    await act(async () => void chat.current.selectRoom('a'));
    await pass(100);
    expect(chat.current.input).toBe('How was my ride?');

    await act(async () => void chat.current.selectRoom('b'));
    history.a!.push(row(sentBodies()[0]!.messages.at(-1)!.id, 'user', 'How was my ride?'));
    await act(async () => void chat.current.selectRoom('a'));
    await pass(100);
    expect(chat.current.input).toBe('');
    expect(texts(chat).at(-1)).toBe('How was my ride?');
  });

  it('keeps a discussion that failed, to be started again', async () => {
    api.createChatRoom.mockRejectedValueOnce(new Error('offline'));
    const chat = await openChat();
    await act(async () => void chat.current.startDiscussion('Discuss', null));
    await act(async () => void chat.current.selectRoom('b'));
    await pass(100);
    expect(chat.current.failedDiscussion).toBeNull();
    await act(async () => void chat.current.selectRoom('a'));
    await pass(100);
    expect(chat.current.failedDiscussion).toEqual({ prompt: 'Discuss', session: null });
    expect(chat.current.sendError).toBeTruthy();
  });

  describe('of a discussion', () => {
    const ride = (metricsLine: string) => ({
      kind: 'planned' as const,
      id: 'h',
      title: 'Hill ride',
      metricsLine,
    });
    const failToStart = async () => {
      api.createChatRoom.mockRejectedValueOnce(new Error('offline'));
      const chat = await openChat();
      act(() => chat.current.setInput('My draft'));
      await act(async () => void chat.current.startDiscussion('Discuss', ride('45 min')));
      await pass(100);
      expect(chat.current.failedDiscussion).not.toBeNull();
      return chat;
    };

    it('is gone from the chat it failed in once it went out from there', async () => {
      const chat = await failToStart();
      const { prompt, session } = chat.current.failedDiscussion!;
      await act(async () => {
        void chat.current.startDiscussion(prompt, session);
        void chat.current.startDiscussion(prompt, session);
      });
      await pass(100);
      expect(chat.current.roomId).toBe('new');
      expect(sentBodies()).toHaveLength(1);
      expect(api.createChatRoom).toHaveBeenCalledTimes(2);

      await act(async () => void chat.current.selectRoom('a'));
      await pass(100);
      expect(chat.current.failedDiscussion).toBeNull();
      expect(chat.current.sendError).toBeNull();
      expect(chat.current.input).toBe('My draft');
    });

    it('is gone too when it was started from another chat or screen', async () => {
      const chat = await failToStart();
      await act(async () => void chat.current.selectRoom('b'));
      await pass(100);
      await act(async () => void chat.current.startDiscussion('Discuss', ride('50 min')));
      await pass(100);
      expect(sentBodies()[0]!.roomId).toBe('b');
      await act(async () => void chat.current.selectRoom('a'));
      await pass(100);
      expect(chat.current.failedDiscussion).toBeNull();
      expect(chat.current.sendError).toBeNull();
    });

    it('waits in the new chat alone when it fails again there', async () => {
      const chat = await failToStart();
      const { prompt, session } = chat.current.failedDiscussion!;
      post.mockRejectedValueOnce(new TypeError('Network request failed'));
      await act(async () => void chat.current.startDiscussion(prompt, session));
      await pass(100);
      expect(chat.current.roomId).toBe('new');
      expect(chat.current.failedDiscussion).toEqual({ prompt, session });
      await act(async () => void chat.current.selectRoom('a'));
      await pass(100);
      expect(chat.current.failedDiscussion).toBeNull();
      await act(async () => void chat.current.selectRoom('new'));
      await pass(100);
      expect(chat.current.failedDiscussion).toEqual({ prompt, session });

      await act(async () => void chat.current.startDiscussion(prompt, session));
      await pass(100);
      expect(chat.current.failedDiscussion).toBeNull();
      const [first, second] = sentBodies();
      expect(second!.roomId).toBe('new');
      expect(second!.messages.at(-1)!.id).toBe(first!.messages.at(-1)!.id);
    });
  });
});

describe('a failed message and what the athlete wrote since', () => {
  const lost = new TypeError('Network request failed');
  const photo = { id: 'p', localUri: 'file:///lunch.jpg', mediaType: 'image/jpeg' };
  const attachPhoto = async (chat: Awaited<ReturnType<typeof openChat>>) => {
    pickImages.mockResolvedValue({ ok: true, attachments: [{ ...photo, filename: 'lunch.jpg' }] });
    api.uploadChatImage.mockResolvedValue({ url: 'https://coach.test/lunch.jpg' });
    await act(async () => void chat.current.attachFromLibrary());
    act(() => chat.current.setInput('How much is this?'));
  };
  const visitOtherChat = async (chat: Awaited<ReturnType<typeof openChat>>) => {
    await act(async () => void chat.current.selectRoom('b'));
    await pass(100);
    await act(async () => void chat.current.selectRoom('a'));
    await pass(100);
  };

  it('does not bring back a photo or a text that was removed', async () => {
    const chat = await openChat();
    await attachPhoto(chat);
    post.mockRejectedValueOnce(lost);
    await act(async () => void chat.current.send());
    await pass(100);
    expect(chat.current.input).toBe('How much is this?');
    expect(chat.current.pendingAttachments).toHaveLength(1);

    act(() => chat.current.removeAttachment('p'));
    act(() => chat.current.setInput('How far should I run?'));
    await visitOtherChat(chat);
    expect(chat.current.input).toBe('How far should I run?');
    expect(chat.current.pendingAttachments).toEqual([]);

    act(() => chat.current.setInput(''));
    await visitOtherChat(chat);
    expect(chat.current.input).toBe('');
    expect(chat.current.unsentMessages).toEqual([]);
  });

  /** The server takes a photo, but nobody can read the history. The athlete goes on writing. */
  const loseWhileWriting = async () => {
    const chat = await openChat();
    await attachPhoto(chat);
    api.fetchChatMessages.mockRejectedValue(lost);
    await act(async () => void chat.current.send());
    await pass(1000);
    act(() => chat.current.setInput('How far should I run?'));
    await pass(170_000);
    expect(chat.current.input).toBe('How far should I run?');
    expect(chat.current.pendingAttachments).toEqual([]);
    return chat;
  };

  it('keeps both apart, and sends the failed one again as it was', async () => {
    const chat = await loseWhileWriting();
    await visitOtherChat(chat);
    expect(chat.current.unsentMessages).toMatchObject([
      { text: 'How much is this?', attachments: [photo] },
    ]);

    post.mockRejectedValueOnce(lost);
    await act(async () => void chat.current.retryUnsent(chat.current.unsentMessages[0]!));
    await pass(100);
    expect(chat.current.unsentMessages).toHaveLength(1);
    await act(async () => void chat.current.retryUnsent(chat.current.unsentMessages[0]!));
    await pass(100);
    expect(chat.current.unsentMessages).toEqual([]);
    expect(chat.current.input).toBe('How far should I run?');
    const sent = sentBodies().map((body) => body.messages.at(-1)!);
    expect(new Set(sent.map((message) => message.id)).size).toBe(1);
    expect(sent[2]!.parts).toEqual(sent[0]!.parts);
  });

  it('shows the failed one next to the composer until it is removed', async () => {
    render(<CoachChat targetRoomId="a" onActionHandled={vi.fn()} />, { wrapper });
    await pass(100);
    const composer = screen.getByTestId<HTMLInputElement>('coach-composer');
    let fail!: (reason: unknown) => void;
    post.mockReset().mockReturnValueOnce(new Promise((_resolve, reject) => (fail = reject)));
    fireEvent.change(composer, { target: { value: 'Ride?' } });
    fireEvent.click(screen.getByTestId('coach-send'));
    await pass(100);
    fireEvent.change(composer, { target: { value: 'Run?' } });
    await act(async () => fail(lost));
    await pass(1000);
    expect(composer.value).toBe('Run?');
    expect(screen.getByText('Ride?')).toBeTruthy();
    fireEvent.click(screen.getByText('Remove'));
    expect(screen.queryByText('Ride?')).toBeNull();
    expect(screen.queryByText('Retry')).toBeNull();
    expect(composer.value).toBe('Run?');
  });

  it('forgets the failed one once the history has it', async () => {
    const chat = await loseWhileWriting();
    await act(async () => void chat.current.send());
    await pass(100);
    expect(JSON.stringify(sentBodies()[1]!.messages.at(-1))).not.toContain('lunch.jpg');
    expect(chat.current.unsentMessages).toHaveLength(1);
    history.a!.push(row(sentBodies()[0]!.messages.at(-1)!.id, 'user', 'How much is this?'));
    api.fetchChatMessages.mockImplementation(async (room: string) => history[room] ?? []);
    await pass(10_000);
    expect(chat.current.unsentMessages).toEqual([]);
  });
});

describe('an approval that takes long to reach the server', () => {
  const approveSlowly = async () => {
    history.a!.push(mealRequest());
    const chat = await openChat();
    let finish!: () => void;
    api.submitChatToolApproval.mockReturnValue(new Promise<void>((resolve) => (finish = resolve)));
    await act(
      async () => void chat.current.submitToolApproval({ approvalId: 'c1', approved: true }),
    );
    return {
      chat,
      arrive: async () => {
        const done = { turnId: 't2', turnStatus: 'COMPLETED' };
        history.a!.push(approvalRow('ok', 'c1', done), row('a2', 'assistant', 'Logged.', done));
        await act(async () => finish());
        await pass(100);
      },
    };
  };

  it('is waited for while its request runs', async () => {
    const { chat, arrive } = await approveSlowly();
    await pass(38_000);
    expect(chat.current.sendError).toBeNull();
    expect(chat.current.awaitingReply).toBe(true);
    await arrive();
    expect(chat.current.sendError).toBeNull();
    expect(texts(chat).at(-1)).toBe('Logged.');
  });

  it('leaves no warning behind when it arrives after the wait', async () => {
    const { chat, arrive } = await approveSlowly();
    await pass(200_000);
    expect(chat.current.sendError).toContain('may already be saved');
    expect(chat.current.submittedApprovalIds).toEqual(['c1']);
    await arrive();
    expect(chat.current.sendError).toBeNull();
    expect(texts(chat).at(-1)).toBe('Logged.');
  });
});

it('pages from stored ids and keeps older rows on refresh', async () => {
  const newest = Array.from({ length: 50 }, (_, i) => row('m' + i, 'user', 'message ' + i));
  newest[0] = row('tool-row', 'tool', '');
  api.fetchChatMessages.mockImplementation(async (_room: string, before?: string) =>
    before ? [row('old', 'user', 'Older')] : newest,
  );
  const chat = await openChat();
  await act(() => chat.current.loadOlder());
  expect(api.fetchChatMessages).toHaveBeenLastCalledWith('a', 'tool-row');
  await act(() => chat.current.refresh());
  expect(texts(chat)[0]).toBe('Older');
  expect(texts(chat)).toHaveLength(50);
  await act(() => chat.current.loadOlder());
  expect(api.fetchChatMessages).toHaveBeenCalledTimes(3);
});

it('includes the recommendation and symptoms from the same athlete day in a new chat', async () => {
  vi.setSystemTime('2026-03-29T23:30:00Z');
  const client = new QueryClient();
  client.setQueryData(['profile', 'athlete'], { timezone: 'Europe/Berlin' });
  client.setQueryData(['today', '2026-03-30'], { action: 'rest', recovery: {} });
  client.setQueryData(
    ['recovery'],
    [
      { kind: 'journey_event', startAt: '2026-03-29T23:10:00Z', label: 'Fatigue' },
      { kind: 'journey_event', startAt: '2026-03-29T16:00:00Z', label: 'Cramp' },
    ],
  );
  const { result } = renderHook(() => useCoachChat({ targetRoomId: 'b' }), {
    wrapper: ({ children }: { children: ReactNode }) => (
      <QueryClientProvider client={client}>{children}</QueryClientProvider>
    ),
  });
  await pass(50);
  await act(async () => void result.current.send('Plan?'));
  const sent = sentBodies().at(-1)?.messages.at(-1)?.parts[0]?.text;
  expect(sent).toContain("Today's recommendation: rest.");
  expect(sent).toContain('Fatigue');
  expect(sent).not.toContain('Cramp');
});

it('refreshes a finished approval after switching rooms without displaying its messages', async () => {
  const client = new QueryClient();
  client.setQueryData(['nutrition', 'day'], {});
  const { result } = renderHook(() => useCoachChat({ targetRoomId: 'a' }), {
    wrapper: ({ children }) => (
      <QueryClientProvider client={client}>{children}</QueryClientProvider>
    ),
  });
  await pass(50);
  let finish!: () => void;
  api.submitChatToolApproval.mockReturnValueOnce(
    new Promise<void>((resolve) => {
      finish = resolve;
    }),
  );
  const pending = result.current.submitToolApproval({ approvalId: 'c1', approved: true });
  await act(() => result.current.selectRoom('b'));
  history.a = [
    {
      ...row('result', 'tool', ''),
      parts: [{ type: 'tool-result', toolCallId: 'c1', toolName: 'log_nutrition_meal' }],
    },
    row('done', 'assistant', 'Logged'),
  ];
  await act(async () => {
    finish();
    await pending;
  });
  expect(client.getQueryState(['nutrition', 'day'])?.isInvalidated).toBe(true);
  expect(texts(result)).not.toContain('Logged');
});
