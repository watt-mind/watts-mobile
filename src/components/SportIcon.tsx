import { View } from 'react-native';
import Svg, { Path } from 'react-native-svg';

import { BADGE_PATHS, SPORT_PATHS } from '@/src/components/icons/paths';
import { sportLook } from '@/src/components/sportLook';
import { useThemeColors } from '@/src/theme/useThemeColors';

/** The sport of a workout as a colored tile, as on the web. Its name stands next to it as text. */
export function SportIcon({ type, size = 32 }: { type: string | null | undefined; size?: number }) {
  const theme = useThemeColors();
  const { figure, tone, badge } = sportLook(type);
  const color = theme.sports[tone];
  const glyph = Math.round(size * 0.66);
  const badgeSize = Math.round(size * 0.44);

  return (
    <View
      className="items-center justify-center"
      style={{
        width: size,
        height: size,
        borderRadius: Math.round(size * 0.24),
        backgroundColor: color,
      }}
      accessible={false}
      importantForAccessibility="no-hide-descendants"
      aria-hidden
    >
      <Svg width={glyph} height={glyph} viewBox="0 0 24 24">
        <Path d={SPORT_PATHS[figure]} fill={theme.onBrand} />
      </Svg>
      {badge ? (
        <View
          className="absolute items-center justify-center rounded-full bg-card"
          style={{ width: badgeSize, height: badgeSize, right: -4, bottom: -4 }}
        >
          <Svg width={badgeSize - 4} height={badgeSize - 4} viewBox="0 0 256 256">
            <Path d={BADGE_PATHS[badge]} fill={color} />
          </Svg>
        </View>
      ) : null}
    </View>
  );
}
