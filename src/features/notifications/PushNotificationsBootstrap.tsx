import { useQueryClient } from '@tanstack/react-query';
import * as Notifications from 'expo-notifications';
import { router, type Href } from 'expo-router';
import { useCallback, useEffect, useRef } from 'react';
import { AppState, Platform, type AppStateStatus } from 'react-native';

import { useAuth } from '@/src/auth/AuthContext';
import { activationIdentity } from '@/src/features/activation/connectLater';

import { invalidateQueriesForPush } from './invalidateFromPush';
import {
  registerPushForAuthenticatedSession,
  retryPendingPushUnregistration,
} from './pushRegistration';
import { getPushPermissionState } from './pushToken';
import { pushDataFromNotificationContent, resolvePushOpen } from './resolvePushOpen';
import { useUnreadNotificationsCount } from './useNotifications';

function captureRegistrationFailure(error: string) {
  try {
    // Lazy require so builds without Sentry stay lightweight (matches src/sentry.ts).
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const Sentry = require('@sentry/react-native') as typeof import('@sentry/react-native');
    Sentry.captureException(new Error(`Push device registration failed: ${error}`), {
      tags: {
        feature: 'push_notifications',
        platform: Platform.OS,
      },
      extra: {
        error,
      },
    });
  } catch {
    // Sentry unavailable — ignore.
  }
}

Notifications.setNotificationHandler({
  handleNotification: async () => ({
    shouldShowBanner: true,
    shouldShowList: true,
    shouldPlaySound: false,
    shouldSetBadge: false,
  }),
});

function navigateFromPushData(data: Record<string, unknown> | undefined, isAuthenticated: boolean) {
  if (!isAuthenticated) {
    // Signed out (or auth state not yet resolved) — don't route into authenticated
    // content on behalf of a stale/leaked push notification.
    return;
  }
  const resolved = resolvePushOpen(pushDataFromNotificationContent(data));
  if (resolved.kind !== 'app') {
    return;
  }
  try {
    // Include tab-stack anchors (e.g. More root) so nested screens keep a back target.
    router.push(resolved.href as Href, { withAnchor: true });
  } catch (error) {
    console.warn('Push navigation failed', error);
  }
}

export function PushNotificationsBootstrap() {
  const { status, instanceUrl, user } = useAuth();
  // Null after a start without a connection, until the server says who is signed in.
  const identity = activationIdentity(instanceUrl, user);
  const queryClient = useQueryClient();
  const handledResponseIds = useRef(new Set<string>());
  const lastRegistrationStateRef = useRef<'failed' | 'skipped' | 'succeeded' | null>(null);
  const registrationInFlightRef = useRef(false);
  const unreadCount = useUnreadNotificationsCount();

  const attemptPushRegistration = useCallback(
    (account: string, cancelledRef: { current: boolean }) => {
      if (registrationInFlightRef.current) return;
      registrationInFlightRef.current = true;
      void (async () => {
        try {
          // A removal that failed at the last sign-out comes first: registering reclaims the device.
          await retryPendingPushUnregistration(account);
          const result = await registerPushForAuthenticatedSession(account);
          if (cancelledRef.current) return;
          if (result.state === 'failed') {
            console.warn('Push device registration failed:', result.error);
            captureRegistrationFailure(result.error);
            lastRegistrationStateRef.current = 'failed';
          } else {
            lastRegistrationStateRef.current = result.state === 'skipped' ? 'skipped' : 'succeeded';
          }
        } catch (error) {
          // Offline, for example. The next return to the app tries again.
          console.warn('Push device registration failed:', error);
          if (!cancelledRef.current) lastRegistrationStateRef.current = 'failed';
        } finally {
          registrationInFlightRef.current = false;
        }
      })();
    },
    [],
  );

  useEffect(() => {
    if (status !== 'authenticated' || Platform.OS === 'web') {
      return;
    }
    void Notifications.setBadgeCountAsync(unreadCount);
  }, [status, unreadCount]);

  useEffect(() => {
    if (status !== 'authenticated' || !identity || Platform.OS === 'web') {
      return;
    }

    const cancelledRef = { current: false };

    // Attempt registration on this auth transition / app launch.
    attemptPushRegistration(identity, cancelledRef);

    // Retry on subsequent foregrounds until it succeeds — registration can
    // fail transiently (network, backend outage) and should not require a
    // fresh auth transition to recover.
    const appStateSub = AppState.addEventListener('change', (next: AppStateStatus) => {
      if (next !== 'active') return;
      if (lastRegistrationStateRef.current === 'succeeded') return;
      void (async () => {
        // Allowed in Settings meanwhile, or offline at the first try. Never ask again from here.
        const permitted =
          lastRegistrationStateRef.current !== 'skipped' ||
          (await getPushPermissionState()) === 'granted';
        if (permitted && !cancelledRef.current) attemptPushRegistration(identity, cancelledRef);
      })();
    });

    return () => {
      cancelledRef.current = true;
      appStateSub.remove();
    };
  }, [status, identity, attemptPushRegistration]);

  useEffect(() => {
    if (status !== 'authenticated' || Platform.OS === 'web') {
      return;
    }

    let active = true;

    const openResponse = (response: Notifications.NotificationResponse) => {
      // The system keeps the last response, and would hand it out again after the next sign-in.
      void Notifications.clearLastNotificationResponseAsync();
      const { identifier, content } = response.notification.request;
      if (handledResponseIds.current.has(identifier)) return;
      handledResponseIds.current.add(identifier);
      const data = content.data as Record<string, unknown>;
      // It may have arrived in the background, where nothing refreshed the screens.
      void invalidateQueriesForPush(queryClient, data);
      navigateFromPushData(data, status === 'authenticated');
    };

    const receivedSub = Notifications.addNotificationReceivedListener((notification) => {
      void invalidateQueriesForPush(
        queryClient,
        notification.request.content.data as Record<string, unknown> | undefined,
      );
    });

    const responseSub = Notifications.addNotificationResponseReceivedListener(openResponse);

    void Notifications.getLastNotificationResponseAsync().then((response) => {
      if (response && active) openResponse(response);
    });

    return () => {
      active = false;
      receivedSub.remove();
      responseSub.remove();
    };
  }, [status, queryClient]);

  return null;
}
