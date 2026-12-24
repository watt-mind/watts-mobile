import { View, type StyleProp, type ViewStyle } from 'react-native';
import Svg, { Path } from 'react-native-svg';

import { ICON_PATHS } from '@/src/components/icons/paths';

export type IconName = keyof typeof ICON_PATHS;

/**
 * A Phosphor icon in its bold weight, the same on iPhone, Android and the web app. To add one, list
 * its name in scripts/build-icons.mjs and run the script.
 *
 * One meaning each: `sparkle` only for AI, a lightning bolt only for power in watts, `fork-knife` for
 * meals, `arrows-clockwise` for reload and sync. A sport is drawn by `SportIcon`.
 */
export function AppIcon({
  name,
  size = 18,
  tintColor,
  style,
}: {
  name: IconName;
  size?: number;
  tintColor?: string;
  style?: StyleProp<ViewStyle>;
}) {
  // Decoration: the control around it carries the label that screen readers announce.
  return (
    <View
      style={[{ width: size, height: size }, style]}
      accessible={false}
      importantForAccessibility="no-hide-descendants"
      aria-hidden
    >
      <Svg width={size} height={size} viewBox="0 0 256 256">
        <Path d={ICON_PATHS[name]} fill={tintColor} />
      </Svg>
    </View>
  );
}
