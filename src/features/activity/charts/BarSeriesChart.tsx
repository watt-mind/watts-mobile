import { Text, View } from 'react-native';

import type { ZoneBar } from '../chartTypes';
import { zoneColor, type ThemeColors } from '@/src/theme/colors';
import { useThemeColors } from '@/src/theme/useThemeColors';
import { localizeDecimal, t } from '@/src/i18n';

type BarItem = {
  key: string;
  label: string;
  detail?: string;
  valueLabel: string;
  fraction: number;
  /** Per-bar fill; the first chart colour when omitted. */
  color?: string;
};

type Props = {
  items: BarItem[];
};

export function BarSeriesChart({ items }: Props) {
  const theme = useThemeColors();
  if (items.length === 0) return null;

  return (
    <View>
      {items.map((item) => (
        <View key={item.key} className="mt-3" accessible>
          <View className="flex-row items-baseline justify-between">
            <Text className="text-sm text-text-body">{item.label}</Text>
            <Text className="text-xs text-text-muted">{item.valueLabel}</Text>
          </View>
          {item.detail ? (
            <Text className="mt-0.5 text-[11px] text-text-muted">{item.detail}</Text>
          ) : null}
          <View className="mt-1.5 h-2 overflow-hidden rounded-full bg-border-strong">
            <View
              className="h-2 rounded-full"
              style={{
                width: `${Math.max(Math.round(item.fraction * 100), item.fraction > 0 ? 2 : 0)}%`,
                backgroundColor: item.color ?? theme.chartGreen,
              }}
            />
          </View>
        </View>
      ))}
    </View>
  );
}

export function zoneBarsToItems(bars: ZoneBar[], theme: ThemeColors): BarItem[] {
  return bars.map((b, index) => ({
    key: b.key,
    label: b.label,
    detail: b.detail,
    valueLabel: t('{minutes} min', {
      minutes: b.minutes < 10 ? localizeDecimal(b.minutes.toFixed(1)) : Math.round(b.minutes),
    }),
    fraction: b.fraction,
    color: zoneColor(theme, index),
  }));
}

export function powerCurveToItems(points: { label: string; power: number }[]): BarItem[] {
  const max = Math.max(...points.map((p) => p.power), 1);
  return points.map((p) => ({
    key: p.label,
    label: p.label,
    valueLabel: t('{power} W', { power: p.power }),
    fraction: p.power / max,
  }));
}
