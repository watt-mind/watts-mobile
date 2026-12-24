import { View } from 'react-native';
import Svg, { Path } from 'react-native-svg';

import { WORDMARK_PATHS } from '@/src/components/icons/wordmark';
import { useThemeColors } from '@/src/theme/useThemeColors';

/** The name as lettering, for a screen that introduces the app. */
export function Wordmark({ width = 260 }: { width?: number }) {
  const theme = useThemeColors();

  return (
    <View accessible accessibilityRole="header" accessibilityLabel="Coach Watts">
      <Svg width={width} height={(width * 55) / 686.8} viewBox="308.2 71 686.8 55">
        <Path d={WORDMARK_PATHS.coach} fill={theme.textPrimary} fillRule="evenodd" />
        <Path d={WORDMARK_PATHS.watts} fill={theme.logoGreen} fillRule="evenodd" />
      </Svg>
    </View>
  );
}
