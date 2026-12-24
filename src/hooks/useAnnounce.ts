import { useEffect } from 'react';
import { AccessibilityInfo, Platform } from 'react-native';

/**
 * Speak a message that appears on its own (error, notice, finished answer), once per new text.
 *
 * iOS only by default: on Android the element's `accessibilityLiveRegion` does it, and both
 * would read it twice. Pass `android` where there is no element that can carry a live region.
 */
export function useAnnounce(message: string | null | undefined, { android = false } = {}) {
  useEffect(() => {
    if (!message || (Platform.OS !== 'ios' && !android)) return;
    AccessibilityInfo.announceForAccessibility(message);
  }, [message, android]);
}

/**
 * For a form that is sent again with the same mistake: the error on the screen doesn't change,
 * so neither `useAnnounce` nor a live region says it a second time.
 */
export function announceIfRepeated(message: string, shown: string | null) {
  if (message === shown) AccessibilityInfo.announceForAccessibility(message);
}
