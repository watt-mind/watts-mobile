import { Alert, Linking, Platform } from 'react-native';
import { t } from '@/src/i18n';

type PermissionAnswer = { granted: boolean; canAskAgain: boolean };

/**
 * Asks for a system permission. The system shows its dialog only once or twice; when it won't
 * anymore, offer the Settings app, the only place left to change the answer.
 */
export async function requestAccess(
  current: () => Promise<PermissionAnswer>,
  request: () => Promise<PermissionAnswer>,
  blocked: { title: string; message: string },
): Promise<boolean> {
  const before = await current();
  if (before.granted) return true;
  // Android can report a dialog that was only dismissed as blocked, and asking corrects that.
  if (before.canAskAgain || Platform.OS === 'android') {
    const answer = await request();
    if (answer.granted || before.canAskAgain) return answer.granted;
  }
  Alert.alert(blocked.title, blocked.message, [
    { text: t('Not now'), style: 'cancel' },
    { text: t('Open Settings'), onPress: () => void Linking.openSettings() },
  ]);
  return false;
}

export const CAMERA_BLOCKED = {
  title: t('Camera access is off'),
  message: t('Turn on Camera for Coach Watts in Settings.'),
};
export const PHOTOS_BLOCKED = {
  title: t('Photo access is off'),
  message: t('Turn on Photos for Coach Watts in Settings.'),
};
export const MICROPHONE_BLOCKED = {
  title: t('Microphone access is off'),
  message: t('Turn on Microphone for Coach Watts in Settings.'),
};
