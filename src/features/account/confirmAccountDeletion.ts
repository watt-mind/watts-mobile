import * as WebBrowser from 'expo-web-browser';
import { Alert } from 'react-native';

import { absoluteInstanceUrl, dangerZoneWebPath } from '@/src/features/profile/mapProfile';

import { openInstanceWebAsCurrentAccount } from './openInstanceWeb';
import { watchForDeletion } from './watchForDeletion';
import { t } from '@/src/i18n';

type Account = {
  instanceUrl: string | null;
  user: { name?: string | null; email?: string | null } | null;
};

async function openDeletionPage(account: Account): Promise<void> {
  const { instanceUrl } = account;
  const who = account.user?.email || account.user?.name || t('the account you want to delete');
  if (await openInstanceWebAsCurrentAccount(instanceUrl, dangerZoneWebPath())) {
    void watchForDeletion();
    return;
  }
  Alert.alert(
    t('Could not open account deletion'),
    t(
      'We could not sign you in to the page where you confirm the deletion. Nothing was deleted. Try again, or open the page yourself and make sure the browser is signed in as {who}.',
      { who },
    ),
    [
      { text: t('Cancel'), style: 'cancel' },
      { text: t('Try again'), onPress: () => void openDeletionPage(account) },
      ...(instanceUrl
        ? [
            {
              text: t('Open in browser'),
              onPress: () =>
                void WebBrowser.openBrowserAsync(
                  absoluteInstanceUrl(instanceUrl, dangerZoneWebPath()),
                ).then(watchForDeletion),
            },
          ]
        : []),
    ],
  );
}

/** Asks first, then hands over to the web page that deletes the account signed in here. */
export function confirmAccountDeletion(account: Account): void {
  const who = account.user?.email || account.user?.name;
  Alert.alert(
    t('Delete Coach Watts account?'),
    t(
      '{who}This permanently deletes your profile, workout history, coaching recommendations and connected apps. The next page asks you to confirm.',
      { who: who ? t('You’re signed in as {who}.\n\n', { who }) : '' },
    ),
    [
      { text: t('Cancel'), style: 'cancel' },
      {
        text: t('Continue to deletion'),
        style: 'destructive',
        onPress: () => void openDeletionPage(account),
      },
    ],
  );
}
