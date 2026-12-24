/**
 * Stand-ins for the packages that need native code. Screens render with `react-native-web`
 * inside a DOM: this checks what a screen shows and does, not how it looks on a phone.
 */
import { cleanup } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, vi } from 'vitest';

vi.mock('react-native-safe-area-context', async () => {
  const { View } = await import('react-native');
  return {
    SafeAreaView: View,
    initialWindowMetrics: null,
    useSafeAreaInsets: () => ({ top: 0, right: 0, bottom: 0, left: 0 }),
  };
});

vi.mock('react-native-screens/experimental', async () => {
  const { View } = await import('react-native');
  return { SafeAreaView: View };
});

vi.mock('@/src/components/AnimatedPressable', async () => {
  const { Pressable } = await import('react-native');
  return { AnimatedPressable: Pressable };
});

vi.mock('@/src/components/AppSymbol', async () => {
  const { Text } = await import('react-native');
  return {
    AppSymbol: ({ fallback }: { fallback?: ReactNode }) => <Text>{fallback}</Text>,
  };
});

vi.mock('@/src/lib/haptics', () => ({
  hapticLight: vi.fn(),
  hapticSuccess: vi.fn(),
  hapticError: vi.fn(),
}));

vi.mock('@/src/theme/useThemeColors', async () => {
  const { Themes } = await import('@/src/theme/colors');
  return { useThemeColors: () => Themes.dark };
});

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});
