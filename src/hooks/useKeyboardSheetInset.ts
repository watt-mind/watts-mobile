import { useEffect, useState } from 'react';
import { Keyboard, LayoutAnimation, Platform } from 'react-native';
import type { KeyboardEvent } from 'react-native';
import { initialWindowMetrics, useSafeAreaInsets } from 'react-native-safe-area-context';

/**
 * Bottom padding needed to clear the keyboard for a container anchored to the
 * screen bottom — a fullScreen/pageSheet Modal, or a bottom sheet.
 *
 * Prefer this over useKeyboardOverlap (and over KeyboardAvoidingView) inside a Modal:
 * both derive the overlap from `measureInWindow`, which reports coordinates in the
 * modal's own window, while KeyboardEvent.endCoordinates.screenY is in screen
 * coordinates. Inside a pageSheet the two differ by the sheet's top inset (~57pt), so
 * the computed overlap is short by that much and the bottom of the content — typically
 * a pinned footer — stays under the keyboard.
 *
 * Anchored containers need no measurement: the keyboard covers `endCoordinates.height`
 * up from the screen bottom, and SafeAreaView has already inset the container by
 * the home indicator, so the remaining overlap is simply the difference. Pass
 * `hasSafeArea: false` for a sheet that has no SafeAreaView at its bottom.
 */
export function useKeyboardSheetInset({ hasSafeArea = true }: { hasSafeArea?: boolean } = {}) {
  const insets = useSafeAreaInsets();
  const [keyboardHeight, setKeyboardHeight] = useState(0);

  useEffect(() => {
    if (Platform.OS === 'android') {
      // A floating keyboard covers nothing and reports a negative height.
      const show = Keyboard.addListener('keyboardDidShow', (event) =>
        setKeyboardHeight(Math.max(0, event.endCoordinates.height)),
      );
      const hide = Keyboard.addListener('keyboardDidHide', () => setKeyboardHeight(0));
      return () => {
        show.remove();
        hide.remove();
      };
    }
    if (Platform.OS !== 'ios') return;

    const update = (event: KeyboardEvent, next: number) => {
      setKeyboardHeight((prev) => {
        if (prev === next) return prev;
        LayoutAnimation.configureNext({
          duration: event.duration > 0 ? event.duration : 250,
          update: { type: 'keyboard' },
        });
        return next;
      });
    };

    const changeSub = Keyboard.addListener('keyboardWillChangeFrame', (event) =>
      update(event, event.endCoordinates.height),
    );
    const hideSub = Keyboard.addListener('keyboardWillHide', (event) => update(event, 0));
    return () => {
      changeSub.remove();
      hideSub.remove();
    };
  }, []);

  if (Platform.OS === 'android') {
    // Android leaves the navigation bar out of the keyboard's height.
    return keyboardHeight > 0 && !hasSafeArea ? keyboardHeight + insets.bottom : keyboardHeight;
  }
  // Not `insets.bottom`: below a tab screen it includes the tab bar, which a Modal covers.
  const homeIndicator = hasSafeArea ? (initialWindowMetrics?.insets.bottom ?? 0) : 0;
  return Math.max(0, keyboardHeight - homeIndicator);
}
