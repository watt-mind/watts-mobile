import type { ReactNode } from 'react';
import { KeyboardAvoidingView, Platform, View, type ViewStyle } from 'react-native';

import { useKeyboardSheetInset } from '@/src/hooks/useKeyboardSheetInset';

/**
 * Keeps a bottom-anchored `Modal` sheet above the keyboard. Android doesn't resize a modal's
 * window in an edge-to-edge app, so it gets the padding from the keyboard events there.
 *
 * Takes a plain style, never `className`: NativeWind registers KeyboardAvoidingView with
 * remapProps, so classes never resolve. The sheet inside needs `flexShrink: 1`.
 */
export function SheetKeyboardView({ children, style }: { children: ReactNode; style: ViewStyle }) {
  const inset = useKeyboardSheetInset({ hasSafeArea: false });
  if (Platform.OS === 'ios') {
    return (
      <KeyboardAvoidingView behavior="padding" style={style}>
        {children}
      </KeyboardAvoidingView>
    );
  }
  return <View style={[style, { paddingBottom: inset }]}>{children}</View>;
}
