import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, render, renderHook, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const { native, router, api } = vi.hoisted(() => ({
  native: {
    last: null as unknown,
    tap: null as ((response: unknown) => void) | null,
  },
  router: { push: vi.fn() },
  api: {
    fetchNotifications: vi.fn(async () => ({ items: [], unreadCount: 0 })),
    markNotificationRead: vi.fn(),
    markAllNotificationsRead: vi.fn(),
    fetchNotificationPreferences: vi.fn(),
    updateNotificationPreferences: vi.fn(),
  },
}));
vi.mock('expo-router', () => ({ router }));
vi.mock('expo-notifications', () => ({
  setNotificationHandler: vi.fn(),
  setBadgeCountAsync: vi.fn(),
  addNotificationReceivedListener: () => ({ remove: () => {} }),
  addNotificationResponseReceivedListener: (listener: (response: unknown) => void) => {
    native.tap = listener;
    return { remove: () => {} };
  },
  getLastNotificationResponseAsync: async () => native.last,
  clearLastNotificationResponseAsync: async () => {
    native.last = null;
  },
}));
vi.mock('@/src/auth/AuthContext', () => ({
  useAuth: () => ({
    status: 'authenticated',
    instanceUrl: 'https://coachwatts.com',
    user: { sub: 'a' },
  }),
}));
vi.mock('@/src/features/notifications/api', () => api);
vi.mock('@/src/features/notifications/pushRegistration', () => ({
  registerPushForAuthenticatedSession: vi.fn(async () => ({ state: 'registered', token: 't' })),
  retryPendingPushUnregistration: vi.fn(async () => {}),
}));
vi.mock('@/src/features/notifications/pushToken', () => ({ getPushPermissionState: vi.fn() }));

import { bumpAuthSessionGeneration } from '@/src/auth/authSessionGeneration';
import { PushNotificationsBootstrap } from '@/src/features/notifications/PushNotificationsBootstrap';
import {
  NOTIFICATIONS_QUERY_KEY,
  useMarkNotificationRead,
} from '@/src/features/notifications/useNotifications';

let client: QueryClient;
const wrapper = ({ children }: { children: ReactNode }) => (
  <QueryClientProvider client={client}>{children}</QueryClientProvider>
);
beforeEach(() => {
  client = new QueryClient();
});

describe('marking a notification as read', () => {
  const inbox = (id: string) => ({ items: [{ id, read: false }], unreadCount: 1 });

  async function failAfter(meanwhile: () => void) {
    client.setQueryData(NOTIFICATIONS_QUERY_KEY, inbox('of-a'));
    let fail!: (error: Error) => void;
    api.markNotificationRead.mockReturnValueOnce(new Promise((_, reject) => (fail = reject)));
    const { result } = renderHook(() => useMarkNotificationRead(), { wrapper });
    act(() => result.current.mutate('of-a'));
    await waitFor(() => expect(api.markNotificationRead).toHaveBeenCalled());
    meanwhile();
    await act(async () => fail(new Error('500')));
    return client.getQueryData(NOTIFICATIONS_QUERY_KEY);
  }

  it('takes the change back when it fails', async () => {
    expect(await failAfter(() => {})).toEqual(inbox('of-a'));
  });

  it('leaves the inbox of the next athlete alone', async () => {
    const after = await failAfter(() => {
      bumpAuthSessionGeneration();
      client.clear();
      client.setQueryData(NOTIFICATIONS_QUERY_KEY, inbox('of-b'));
    });
    expect(after).toEqual(inbox('of-b'));
  });
});

it('opens a tapped notification once, also after the next sign-in', async () => {
  const response = {
    notification: {
      request: { identifier: 'n1', content: { data: { path: '/activities/42' } } },
    },
  };
  const first = render(<PushNotificationsBootstrap />, { wrapper });
  native.last = response;
  act(() => native.tap?.(response));
  expect(router.push).toHaveBeenCalledTimes(1);
  first.unmount();

  render(<PushNotificationsBootstrap />, { wrapper });
  await act(async () => {});
  expect(router.push).toHaveBeenCalledTimes(1);
});
