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
