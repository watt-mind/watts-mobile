import { Alert } from 'react-native';

import { apiFetch } from '@/src/api/client';
import { SUPPORT_URL } from '@/src/features/account/paths';
import { openExternalUrl } from '@/src/features/subscriptions/links';
import { t } from '@/src/i18n';

export type ReportReason = 'offensive' | 'unsafe_advice';

export async function sendAnswerReport(messageId: string, reason: ReportReason): Promise<boolean> {
  try {
    const response = await apiFetch(`/api/chat/messages/${encodeURIComponent(messageId)}/report`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ reason }),
    });
    return response.ok;
  } catch {
    return false;
  }
}

function supportMailUrl(messageId: string): string {
  const subject = encodeURIComponent(t('Report a coach answer'));
  const body = encodeURIComponent(
    t('What was wrong with the answer?\n\n\nAnswer ID: {messageId}', { messageId }),
  );
  return `${SUPPORT_URL}?subject=${subject}&body=${body}`;
}

async function submit(messageId: string, reason: ReportReason): Promise<void> {
  if (await sendAnswerReport(messageId, reason)) {
    Alert.alert(
      t('Thanks for telling us'),
      t('We received your report and will look at this answer.'),
    );
    return;
  }
  Alert.alert(t('Could not send the report'), t('You can try again or email us instead.'), [
    { text: t('Cancel'), style: 'cancel' },
    {
      text: t('Email us'),
      onPress: () => {
        void openExternalUrl(supportMailUrl(messageId)).then((result) => {
          if (!result.ok) Alert.alert(t('Could not open email'), result.message);
        });
      },
    },
    { text: t('Try again'), onPress: () => void submit(messageId, reason) },
  ]);
}

/** Google Play requires reporting of AI answers without leaving the app. */
export function askToReportAnswer(messageId: string): void {
  Alert.alert(t('Report this answer'), t('What is wrong with it?'), [
    { text: t('Cancel'), style: 'cancel' },
    { text: t('Harmful or offensive'), onPress: () => void submit(messageId, 'offensive') },
    { text: t('Wrong or unsafe advice'), onPress: () => void submit(messageId, 'unsafe_advice') },
  ]);
}
