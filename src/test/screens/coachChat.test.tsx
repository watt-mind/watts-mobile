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
vi.mock('@/src/features/today/useToday', () => ({ todayQueryKey: () => ['today'] }));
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
});
