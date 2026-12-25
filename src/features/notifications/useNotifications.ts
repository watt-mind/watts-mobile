import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';

import {
  assertAuthSessionCurrent,
  getAuthSessionGeneration,
  isAuthSessionCurrent,
} from '@/src/auth/authSessionGeneration';

import {
  fetchNotificationPreferences,
  fetchNotifications,
  markAllNotificationsRead,
  markNotificationRead,
  updateNotificationPreferences,
} from './api';
import type { NotificationPreferences, NotificationsInbox } from './types';

export const NOTIFICATIONS_QUERY_KEY = ['notifications', 'inbox'] as const;
export const NOTIFICATION_PREFS_QUERY_KEY = ['notifications', 'preferences'] as const;

export function useNotificationsQuery() {
  return useQuery({
    queryKey: NOTIFICATIONS_QUERY_KEY,
    queryFn: () => fetchNotifications({ limit: 50, page: 1 }),
  });
}

export function useUnreadNotificationsCount(): number {
  const { data } = useNotificationsQuery();
  return data?.unreadCount ?? 0;
}

function markLocalRead(
  current: NotificationsInbox | undefined,
  id: string,
): NotificationsInbox | undefined {
  if (!current) return current;
  let changed = false;
  const items = current.items.map((item) => {
    if (item.id !== id || item.read) return item;
    changed = true;
    return { ...item, read: true };
  });
  if (!changed) return current;
  return {
    ...current,
    items,
    unreadCount: Math.max(0, current.unreadCount - 1),
  };
}

function markLocalAllRead(current: NotificationsInbox | undefined): NotificationsInbox | undefined {
  if (!current) return current;
  return {
    ...current,
    items: current.items.map((item) => (item.read ? item : { ...item, read: true })),
    unreadCount: 0,
  };
}

/**
 * Applies a change to a cached answer before the server confirms it, and takes it back when
 * that fails. A request can end after its athlete has signed out, when the same key holds the
 * data of the next one, so it only touches the cache of the session it started in.
 */
function useOptimisticMutation<Data, Variables>(options: {
  queryKey: readonly string[];
  mutationFn: (variables: Variables) => Promise<unknown>;
  apply: (current: Data | undefined, variables: Variables) => Data | undefined;
}) {
  const queryClient = useQueryClient();
  const { queryKey, mutationFn, apply } = options;
  return useMutation({
    mutationFn,
    onMutate: async (variables: Variables) => {
      const session = getAuthSessionGeneration();
      await queryClient.cancelQueries({ queryKey });
      assertAuthSessionCurrent(session);
      const previous = queryClient.getQueryData<Data>(queryKey);
      queryClient.setQueryData<Data>(queryKey, (current) => apply(current, variables));
      return { previous, session };
    },
    onError: (_error, _variables, context) => {
      if (context?.previous && isAuthSessionCurrent(context.session)) {
        queryClient.setQueryData(queryKey, context.previous);
      }
    },
    onSettled: async (_data, _error, _variables, context) => {
      if (context && isAuthSessionCurrent(context.session)) {
        await queryClient.invalidateQueries({ queryKey });
      }
    },
  });
}

export function useMarkNotificationRead() {
  return useOptimisticMutation<NotificationsInbox, string>({
    queryKey: NOTIFICATIONS_QUERY_KEY,
    mutationFn: markNotificationRead,
    apply: markLocalRead,
  });
}

export function useMarkAllNotificationsRead() {
  return useOptimisticMutation<NotificationsInbox, void>({
    queryKey: NOTIFICATIONS_QUERY_KEY,
    mutationFn: markAllNotificationsRead,
    apply: markLocalAllRead,
  });
}

export function useNotificationPreferencesQuery() {
  return useQuery({
    queryKey: NOTIFICATION_PREFS_QUERY_KEY,
    queryFn: () => fetchNotificationPreferences(),
  });
}

/** Takes only the switches that changed. */
export function useUpdateNotificationPreferences() {
  return useOptimisticMutation<NotificationPreferences, Partial<NotificationPreferences>>({
    queryKey: NOTIFICATION_PREFS_QUERY_KEY,
    mutationFn: updateNotificationPreferences,
    apply: (current, changes) => current && { ...current, ...changes },
  });
}
