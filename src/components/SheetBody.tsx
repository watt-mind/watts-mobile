import type { ComponentProps } from 'react';
import { View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

const SIDES = ['left', 'right'] as const;

/**
 * Content of a bottom sheet in a transparent `Modal`. The sheet's background spans the window,
 * its content stays clear of the system column on the left or right edge of iPhone Duo and
 * keeps a readable width when the phone is unfolded.
 */
export function SheetBody({
  children,
  ...props
}: Omit<ComponentProps<typeof SafeAreaView>, 'edges'>) {
  return (
    <SafeAreaView {...props} edges={SIDES}>
      {/* Shrinks with the sheet, so that a ScrollView inside it scrolls. */}
      <View className="content-column shrink">{children}</View>
    </SafeAreaView>
  );
}
