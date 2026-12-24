import { Alert } from 'react-native';

import { apiFetch } from '@/src/api/client';
import { SUPPORT_URL } from '@/src/features/account/paths';
import { openExternalUrl } from '@/src/features/subscriptions/links';

export type ReportReason = 'offensive' | 'unsafe_advice';

export async function sendAnswerReport(messageId: string, reason: ReportReason): Promise<boolean> {
  try {
    const response = await apiFetch(`/api/chat/messages/${encodeURIComponent(messageId)}/report`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ reason }),
      // Older instances don't have this endpoint; their refusal must not end the session.
      softUnauthorized: true,
    });
    return response.ok;
  } catch {
    return false;
  }
}

function supportMailUrl(messageId: string): string {
  const subject = encodeURIComponent('Report a coach answer');
  const body = encodeURIComponent(`What was wrong with the answer?\n\n\nAnswer ID: ${messageId}`);
  return `${SUPPORT_URL}?subject=${subject}&body=${body}`;
}

async function submit(messageId: string, reason: ReportReason): Promise<void> {
  if (await sendAnswerReport(messageId, reason)) {
    Alert.alert('Thanks for telling us', 'We received your report and will look at this answer.');
    return;
  }
  Alert.alert('Could not send the report', 'You can try again or email us instead.', [
    { text: 'Cancel', style: 'cancel' },
    {
      text: 'Email us',
      onPress: () => {
        void openExternalUrl(supportMailUrl(messageId)).then((result) => {
          if (!result.ok) Alert.alert('Could not open email', result.message);
        });
      },
    },
    { text: 'Try again', onPress: () => void submit(messageId, reason) },
  ]);
}

/** Google Play requires reporting of AI answers without leaving the app. */
export function askToReportAnswer(messageId: string): void {
  Alert.alert('Report this answer', 'What is wrong with it?', [
    { text: 'Cancel', style: 'cancel' },
    { text: 'Harmful or offensive', onPress: () => void submit(messageId, 'offensive') },
    { text: 'Wrong or unsafe advice', onPress: () => void submit(messageId, 'unsafe_advice') },
  ]);
}
