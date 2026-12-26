/* Hallmark · genre: modern-minimal · design-system: docs/DESIGN.md · designed-as-app
 * pre-emit critique: P5 H4 E4 S4 R5 V4 — type strip only; Season eyebrow; Today legend
 */
import { useState } from 'react';
import { ScrollView, Text, useWindowDimensions, View } from 'react-native';

import { AnimatedPressable } from '@/src/components/AnimatedPressable';
import { hapticLight } from '@/src/lib/haptics';
import { blockTypeColor } from '@/src/theme/colors';
import { useThemeColors } from '@/src/theme/useThemeColors';

import {
  formatVolumeHours,
  humanizeBlockType,
  humanizeFocus,
  phaseMinWidth,
  positionInBlocks,
  timelineBlockLabels,
} from './formatPlanCopy';
import type { PlanBlockShell, PlanWeekShell } from './types';
import { t, tn, tTerm } from '@/src/i18n';
import { useLargeText } from '@/src/hooks/useLargeText';

/** Padding of the plan screen on both sides, and the border of the bar. */
const SCREEN_MARGINS = 50;

type TimelineProps = {
  blocks: PlanBlockShell[];
  /** Block that owns the week currently shown. */
  selectedBlockId: string | null;
  /** 0–100 position of “today” within the season, or null to hide the needle. */
  todayPercent: number | null;
  onSelectBlock: (blockId: string) => void;
};

export function SeasonTimeline({
  blocks,
  selectedBlockId,
  todayPercent,
  onSelectBlock,
}: TimelineProps) {
  const { fontScale, isLarge } = useLargeText();
  const { width: windowWidth } = useWindowDimensions();
  const [measuredWidth, setMeasuredWidth] = useState<number | null>(null);
  const barWidth = measuredWidth ?? windowWidth - SCREEN_MARGINS;
  if (blocks.length === 0) return null;

  const totalWeeks = blocks.reduce((sum, b) => sum + Math.max(1, b.durationWeeks), 0);
  const isDense = blocks.length > 6 || totalWeeks > 24;
  // Only label “Today” when the needle is actually drawable inside the season.
  const showToday = todayPercent != null && todayPercent > 0 && todayPercent < 100 && !isDense;
  const today = showToday ? positionInBlocks(blocks, todayPercent) : null;
  const names = timelineBlockLabels(blocks);
  const segments = blocks.map((block, index) => {
    const label = tTerm(names.get(block.id) ?? block.name);
    return {
      block,
      label,
      minWidth: phaseMinWidth(label) * fontScale,
      today: today?.index === index ? today.fraction : null,
    };
  });
  const labelsWidth = segments.reduce((sum, segment) => sum + segment.minWidth, 0);
  const scrolls = isLarge || isDense || labelsWidth > barWidth;

  return (
    <View
      testID="plan-season-timeline"
      className="gap-2"
      accessibilityLabel={`${t('Season')}, ${tn(totalWeeks, '{count} week', '{count} weeks')}`}
    >
      <View className="flex-row items-baseline justify-between">
        <Text
          accessibilityRole="header"
          className="text-xs font-semibold uppercase tracking-widest text-text-muted"
        >
          {t('Season')}
        </Text>
        <Text className="text-xs text-text-muted">
          {tn(totalWeeks, '{count} week', '{count} weeks')}
          {showToday ? ` · ${t('Today')}` : ''}
        </Text>
      </View>

      <View
        onLayout={(event) => setMeasuredWidth(event.nativeEvent.layout.width - 2)}
        className="relative overflow-hidden rounded-xl border border-border bg-card"
      >
        {scrolls ? (
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerClassName="flex-row"
          >
            {segments.map((segment) => (
              <PhaseSegment
                key={segment.block.id}
                {...segment}
                selected={segment.block.id === selectedBlockId}
                width={Math.max(segment.minWidth, Math.max(1, segment.block.durationWeeks) * 36)}
                onPress={() => onSelectBlock(segment.block.id)}
              />
            ))}
          </ScrollView>
        ) : (
          <View className="min-h-12 flex-row">
            {segments.map((segment) => (
              <PhaseSegment
                key={segment.block.id}
                {...segment}
                selected={segment.block.id === selectedBlockId}
                onPress={() => onSelectBlock(segment.block.id)}
              />
            ))}
          </View>
        )}
      </View>
    </View>
  );
}

function PhaseSegment({
  block,
  label,
  selected,
  minWidth,
  today,
  width,
  onPress,
}: {
  block: PlanBlockShell;
  label: string;
  selected: boolean;
  minWidth: number;
  /** How much of the phase is over (0–1), when today is in it. */
  today: number | null;
  /** Fixed in the scrolling bar; otherwise in proportion to the weeks. */
  width?: number;
  onPress: () => void;
}) {
  const accent = blockTypeColor(useThemeColors(), block.type);
  const weeks = Math.max(1, block.durationWeeks);

  return (
    <AnimatedPressable
      testID={`plan-timeline-block-${block.id}`}
      accessibilityRole="button"
      accessibilityState={{ selected }}
      accessibilityLabel={`${tTerm(block.name)}, ${humanizeBlockType(block.type) ?? block.type}, ${tn(weeks, '{count} week', '{count} weeks')}`}
      hitSlop={8}
      onPress={() => {
        hapticLight();
        onPress();
      }}
      style={width != null ? { width, minHeight: 48 } : { flex: weeks, minWidth }}
      className={`justify-between border-r border-border/60 px-2 py-1.5 ${
        selected ? 'bg-brand/10' : ''
      }`}
    >
      <View>
        <Text
          className={`text-xs font-semibold ${selected ? 'text-text-primary' : 'text-text-muted'}`}
          numberOfLines={1}
        >
          {label}
        </Text>
        <Text className="text-xs text-text-muted">{t('{weeks}w', { weeks })}</Text>
      </View>
      <View
        className="mt-1 rounded-full"
        style={{
          backgroundColor: accent,
          opacity: selected ? 1 : 0.65,
          height: selected ? 4 : 3,
        }}
      />
      {today != null ? (
        <View
          pointerEvents="none"
          className="absolute bottom-0 top-0 w-0.5 bg-recovery"
          style={{ left: `${today * 100}%` }}
          accessibilityElementsHidden
        />
      ) : null}
    </AnimatedPressable>
  );
}

type WeekStatsProps = {
  week: PlanWeekShell | null;
  block: PlanBlockShell | null;
};

/** Compact FOCUS · VOLUME · TSS · TYPE metadata line (not a tile grid). */
export function WeekTargetStats({ week, block }: WeekStatsProps) {
  if (!week) return null;

  const focus = humanizeFocus(week.focusLabel) ?? humanizeFocus(block?.primaryFocus);
  const volume = formatVolumeHours(week.volumeTargetMinutes);
  const tss =
    week.tssTarget != null ? t('TSS {tssTarget}', { tssTarget: Math.round(week.tssTarget) }) : null;
  const typeLabel = week.isRecovery ? t('Recovery') : t('Training');
  const parts = [focus, volume, tss, typeLabel].filter(Boolean);

  if (parts.length === 0) return null;

  return (
    <Text
      testID="plan-week-stats"
      className={`text-sm ${week.isRecovery ? 'text-recovery' : 'text-text-muted'}`}
    >
      {parts.join(' · ')}
    </Text>
  );
}
