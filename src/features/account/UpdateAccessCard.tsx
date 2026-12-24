import { useAnnounce } from '@/src/hooks/useAnnounce';
import { useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { Pressable, Text, View } from 'react-native';

import { Spinner } from '@/src/components/Spinner';
import { friendlyError } from '@/src/api/errors';
import { useAuth } from '@/src/auth/AuthContext';
import { isAuthCancellation } from '@/src/auth/authErrors';
import { t } from '@/src/i18n';

/**
 * Quiet inline card for scope drift: the stored token predates a newly required
 * scope (403 on a feature endpoint). Re-runs the PKCE flow IN PLACE and never signs
 * the athlete out.
 */
export function UpdateAccessCard({
  sectionLabel,
  onOpenWeb,
}: {
  /** Uppercase section label so the card keeps the slot's identity (e.g. "Training Load & Form"). */
  sectionLabel: string;
  onOpenWeb?: () => void;
}) {
  const { updateAccess } = useAuth();
  const queryClient = useQueryClient();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  useAnnounce(error);

  const onUpdateAccess = async () => {
    setBusy(true);
    setError(null);
    try {
      await updateAccess();
      await queryClient.invalidateQueries();
    } catch (err) {
      if (!isAuthCancellation(err)) setError(friendlyError(err, t('Could not update access')));
    } finally {
      setBusy(false);
    }
  };

  return (
    <View className="mt-6 rounded-xl border border-border bg-card/60 px-4 py-3.5">
      <Text accessibilityRole="header" className="text-xs uppercase tracking-wide text-text-muted">
        {sectionLabel}
      </Text>
      <Text className="mt-2 text-sm text-text-muted">
        {t('New permissions are available for this — a quick access update unlocks it.')}
      </Text>
      {error ? (
        <Text accessibilityLiveRegion="polite" className="mt-2 text-sm text-danger">
          {error}
        </Text>
      ) : null}
      <View className="mt-3 flex-row flex-wrap items-center gap-4">
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={t('Update access for {sectionLabel}', { sectionLabel })}
          accessibilityState={{ busy, disabled: busy }}
          disabled={busy}
          onPress={() => void onUpdateAccess()}
          hitSlop={8}
          className="active:opacity-70"
        >
          {busy ? (
            <Spinner size="small" />
          ) : (
            <Text className="text-sm font-semibold text-brand">{t('Update access')}</Text>
          )}
        </Pressable>
        {onOpenWeb ? (
          <Pressable
            accessibilityRole="link"
            onPress={onOpenWeb}
            hitSlop={8}
            className="active:opacity-70"
          >
            <Text className="text-sm font-semibold text-text-body">{t('Open Coach Watts')}</Text>
          </Pressable>
        ) : null}
      </View>
    </View>
  );
}
