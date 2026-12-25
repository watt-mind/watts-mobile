import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Keyboard, Platform, View } from 'react-native';
import type { ViewInstance } from 'react-native';

/**
 * Shrinks the whole app by the height of the Android keyboard. Edge-to-edge windows are no
 * longer resized by `adjustResize`, so without this the keyboard covers every field in the
 * lower half of a screen. Shrinking the root, not each screen, also lets the native
 * ScrollViews bring the focused field into view, as they do after a window resize.
 *
 * A `Modal` has its own window and needs `useKeyboardSheetInset` or `SheetKeyboardView`.
 */
export function AndroidKeyboardSpace({ children }: { children: ReactNode }) {
  const rootRef = useRef<ViewInstance>(null);
  const [overlap, setOverlap] = useState(0);

  useEffect(() => {
    if (Platform.OS !== 'android') return;
    let shown = false;
    const show = Keyboard.addListener('keyboardDidShow', ({ endCoordinates }) => {
      shown = true;
      // Measured to the window's end, because `height` leaves out the navigation bar.
      rootRef.current?.measureInWindow((_x, y, _width, height) => {
        if (shown) setOverlap(Math.max(0, Math.round(y + height - endCoordinates.screenY)));
      });
    });
    const hide = Keyboard.addListener('keyboardDidHide', () => {
      shown = false;
      setOverlap(0);
    });
    return () => {
      show.remove();
      hide.remove();
    };
  }, []);

  return (
    <View ref={rootRef} style={{ flex: 1, paddingBottom: overlap }} collapsable={false}>
      {children}
    </View>
  );
}
