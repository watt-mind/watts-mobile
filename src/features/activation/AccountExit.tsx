import { useState } from 'react';
import { Alert, Pressable, Text, View } from 'react-native';

import { useAuth } from '@/src/auth/AuthContext';
import { Button } from '@/src/components/Button';
import { confirmAccountDeletion } from '@/src/features/account/confirmAccountDeletion';
import { t } from '@/src/i18n';

/** Setup can't be skipped, so every step needs a way to leave without agreeing to anything. */
export function AccountExit({ signOutLabel = t('Sign out') }: { signOutLabel?: string }) {
  const { instanceUrl, user, signOut } = useAuth();
  const [busy, setBusy] = useState(false);

  const onSignOut = async () => {
    setBusy(true);
    try {
      await signOut();
    } catch {
      Alert.alert(t('Could not sign you out'), t('Please try again.'));
    } finally {
      setBusy(false);
    }
  };

  return (
    <View className="mt-3">
      <Button
        testID="activation-sign-out"
        variant="secondary"
        label={signOutLabel}
        loading={busy}
        onPress={() => void onSignOut()}
      />
      <Pressable
        testID="activation-delete-account"
        accessibilityRole="button"
        className="mt-4 items-center py-2"
        hitSlop={8}
        onPress={() => confirmAccountDeletion({ instanceUrl, user })}
      >
        <Text className="text-sm font-medium text-text-muted">{t('Delete my account')}</Text>
      </Pressable>
    </View>
  );
}

/** The same two ways out behind one header button, for the steps after the consent screen. */
export function AccountHeaderButton() {
  const { instanceUrl, user, signOut } = useAuth();

  const onPress = () => {
    const who = user?.email || user?.name;
    Alert.alert(t('Your account'), who ? t('You’re signed in as {who}.', { who }) : undefined, [
      { text: t('Cancel'), style: 'cancel' },
      { text: t('Sign out'), onPress: () => void signOut() },
      {
        text: t('Delete account'),
        style: 'destructive',
        onPress: () => confirmAccountDeletion({ instanceUrl, user }),
      },
    ]);
  };

  return (
    <Pressable
      testID="activation-account"
      accessibilityRole="button"
      hitSlop={8}
      className="px-2 py-1"
      onPress={onPress}
    >
      <Text className="text-sm font-semibold text-brand">{t('Account')}</Text>
    </Pressable>
  );
}
