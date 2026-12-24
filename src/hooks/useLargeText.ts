import type { ViewStyle } from 'react-native';
import { useWindowDimensions } from 'react-native';

/** From here on, three columns next to each other are too narrow for their labels. */
const TWO_COLUMNS_FROM = 1.3;
/** From here on, even two are. */
const ONE_COLUMN_FROM = 1.9;

/**
 * Layout help for people who set a large text size on their phone.
 * `columnStyle` goes on `flex-1` columns inside a `flex-row flex-wrap` row;
 * `lineLimit` drops a title's line limit, so that its end stays readable.
 */
export function useLargeText() {
  const { fontScale: systemScale } = useWindowDimensions();
  const fontScale = Math.max(1, systemScale || 1);
  const isLarge = fontScale >= TWO_COLUMNS_FROM;

  const columnStyle: ViewStyle | undefined = isLarge
    ? { minWidth: fontScale >= ONE_COLUMN_FROM ? '100%' : '45%' }
    : undefined;

  return {
    fontScale,
    isLarge,
    columnStyle,
    lineLimit: (lines: number) => (isLarge ? undefined : lines),
  };
}
