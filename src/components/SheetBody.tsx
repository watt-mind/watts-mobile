import type { ComponentProps } from 'react';
import { SafeAreaView } from 'react-native-safe-area-context';

const SIDES = ['left', 'right'] as const;

/**
 * Content of a bottom sheet in a transparent `Modal`. The sheet's background spans the window,
 * its content stays clear of the system column on the left or right edge of iPhone Duo.
 */
export function SheetBody(props: Omit<ComponentProps<typeof SafeAreaView>, 'edges'>) {
  return <SafeAreaView {...props} edges={SIDES} />;
}
