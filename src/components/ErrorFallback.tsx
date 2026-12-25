import { useAnnounce } from '@/src/hooks/useAnnounce';
import { useEffect, useRef } from 'react';
import { ScrollView, Text, View } from 'react-native';
import type { ErrorBoundaryProps } from 'expo-router';

import { Button } from '@/src/components/Button';
import { useThemeColors } from '@/src/theme/useThemeColors';
import { t } from '@/src/i18n';
import { SafeAreaView } from 'react-native-safe-area-context';

function captureOnce(error: Error) {
  try {
    // Lazy require so builds without Sentry stay lightweight (matches src/sentry.ts).
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const Sentry = require('@sentry/react-native') as typeof import('@sentry/react-native');
    Sentry.captureException(error);
  } catch {
    // Sentry unavailable — ignore.
  }
}

export function ErrorFallback({ error, retry }: ErrorBoundaryProps) {
  const theme = useThemeColors();
  const lastCaptured = useRef<Error | null>(null);

  useAnnounce(t('Something went wrong'), { android: true });

  useEffect(() => {
    if (lastCaptured.current === error) return;
    lastCaptured.current = error;
    captureOnce(error);
  }, [error]);

  return (
    <SafeAreaView className="flex-1 bg-surface px-6" style={{ backgroundColor: theme.surface }}>
      <View className="flex-1 justify-center">
        <Text className="text-sm font-semibold uppercase tracking-widest text-brand">
          {t('Coach Watts')}
        </Text>
        <Text accessibilityRole="header" className="mt-3 text-2xl font-semibold text-text-primary">
          {t('Something went wrong')}
        </Text>
        <Text className="mt-3 text-base leading-6 text-text-muted">
          {t(
            'We hit an unexpected error. Your data is safe — try again, or reopen the app if it keeps happening.',
          )}
        </Text>

        {__DEV__ ? (
          <ScrollView className="mt-6 max-h-48 rounded-xl border border-border bg-card p-3">
            <Text className="text-sm font-medium text-danger">{error.message}</Text>
            {error.stack ? (
              <Text className="mt-2 font-mono text-xs text-text-muted">{error.stack}</Text>
            ) : null}
          </ScrollView>
        ) : null}

        <Button className="mt-8" label={t('Try again')} onPress={() => void retry()} />
      </View>
    </SafeAreaView>
  );
}
