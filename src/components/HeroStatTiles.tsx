import { Text, View } from 'react-native';
import { useLargeText } from '@/src/hooks/useLargeText';

export type HeroStat = {
  label: string;
  value: string;
};

/** Compact label+value tiles matching Today's recovery metric glance. */
export function HeroStatTiles({ stats }: { stats: HeroStat[] }) {
  const { columnStyle, lineLimit } = useLargeText();
  if (stats.length === 0) return null;

  return (
    <View className="mt-4 flex-row flex-wrap gap-2">
      {stats.map((stat) => (
        <View
          accessible
          key={stat.label}
          className="min-w-0 flex-1 rounded-lg border border-border px-3 py-3"
          style={columnStyle}
        >
          <Text className="text-[11px] uppercase text-text-muted">{stat.label}</Text>
          <Text
            className="mt-1 text-lg font-semibold text-text-primary"
            numberOfLines={lineLimit(2)}
          >
            {stat.value}
          </Text>
        </View>
      ))}
    </View>
  );
}
