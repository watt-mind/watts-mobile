import { Share } from 'react-native';
import { t } from '@/src/i18n';

export interface ShareContentOptions {
  url: string;
  title?: string;
  message?: string;
}

/**
 * Invokes React Native native Share.share dialog.
 */
export async function sharePublicContent(
  options: ShareContentOptions,
): ReturnType<typeof Share.share> {
  const { url, title, message } = options;

  const contentMessage = message ? `${message}\n${url}` : url;

  return Share.share(
    {
      title: title || t('Coach Watts Workout'),
      message: contentMessage,
      url,
    },
    {
      dialogTitle: title || t('Share Workout'),
    },
  );
}
