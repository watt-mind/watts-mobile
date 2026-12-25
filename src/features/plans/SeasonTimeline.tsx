/* Hallmark · genre: modern-minimal · design-system: docs/DESIGN.md · designed-as-app
 * pre-emit critique: P5 H4 E4 S4 R5 V4 — type strip only; Season eyebrow; Today legend
 */
import type { DimensionValue } from 'react-native';
import { ScrollView, Text, View } from 'react-native';

import { AnimatedPressable } from '@/src/components/AnimatedPressable';
import { hapticLight } from '@/src/lib/haptics';
import { blockTypeColor } from '@/src/theme/colors';
import { useThemeColors } from '@/src/theme/useThemeColors';

import { formatVolumeHours, humanizeBlockType, timelineBlockLabels } from './formatPlanCopy';
import type { PlanBlockShell, PlanWeekShell } from './types';
import { t, tn, tTerm } from '@/src/i18n';
import { useLargeText } from '@/src/hooks/useLargeText';

const MIN_PHASE_WIDTH = 48;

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
  if (blocks.length === 0) return null;

  const totalWeeks = blocks.reduce((sum, b) => sum + Math.max(1, b.durationWeeks), 0);
  const minPhaseWidth = MIN_PHASE_WIDTH * fontScale;
  const isDense = blocks.length > 6 || totalWeeks > 24;
  const scrolls = isLarge || isDense;
  // Only label “Today” when the needle is actually drawable inside the season.
  const showToday = todayPercent != null && todayPercent > 0 && todayPercent < 100 && !isDense;
  const labels = timelineBlockLabels(blocks);
  const widths = blocks.map((b) => Math.max(minPhaseWidth, Math.max(1, b.durationWeeks) * 36));
  const needle = (left: DimensionValue) => (
    <View
      pointerEvents="none"
      className="absolute bottom-0 top-0 w-0.5 bg-recovery"
      style={{ left }}
      accessibilityElementsHidden
    />
  );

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

      <View className="relative overflow-hidden rounded-xl border border-border bg-card">
        {scrolls ? (
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerClassName="flex-row"
          >
            {blocks.map((block, index) => (
              <PhaseSegment
                key={block.id}
                block={block}
                label={tTerm(labels.get(block.id) ?? block.name)}
                selected={block.id === selectedBlockId}
                width={widths[index]}
                onPress={() => onSelectBlock(block.id)}
              />
            ))}
            {showToday ? needle(todayOffset(blocks, widths, todayPercent)) : null}
          </ScrollView>
        ) : (
          <View className="min-h-12 flex-row">
            {blocks.map((block) => (
              <PhaseSegment
                key={block.id}
                block={block}
                label={tTerm(labels.get(block.id) ?? block.name)}
                selected={block.id === selectedBlockId}
                flex={Math.max(1, block.durationWeeks)}
                onPress={() => onSelectBlock(block.id)}
              />
            ))}
          </View>
        )}

        {showToday && !scrolls ? needle(`${todayPercent}%`) : null}
      </View>
    </View>
  );
}

/** Where today falls in the scrolling bar, whose segments are not all in proportion to their weeks. */
function todayOffset(blocks: PlanBlockShell[], widths: number[], todayPercent: number): number {
  const weeks = blocks.map((b) => Math.max(1, b.durationWeeks));
  let left = (todayPercent / 100) * weeks.reduce((sum, w) => sum + w, 0);
  let offset = 0;
  for (const [index, week] of weeks.entries()) {
    const width = widths[index] ?? 0;
    if (left <= week) return offset + (left / week) * width;
    left -= week;
    offset += width;
  }
  return offset;
}

function PhaseSegment({
  block,
  label,
  selected,
  flex,
  width,
  onPress,
}: {
  block: PlanBlockShell;
  label: string;
  selected: boolean;
  flex?: number;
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
      style={{
        ...(flex != null ? { flex, minWidth: MIN_PHASE_WIDTH } : {}),
        ...(width != null ? { width, minHeight: 48 } : {}),
      }}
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

  const focus = week.focusLabel?.trim() || block?.primaryFocus?.trim() || null;
  const volume = formatVolumeHours(week.volumeTargetMinutes);
  const tss =
    week.tssTarget != null ? t('TSS {tssTarget}', { tssTarget: Math.round(week.tssTarget) }) : null;
  const typeLabel = week.isRecovery ? t('Recovery') : t('Training');
  const parts = [focus && tTerm(focus), volume, tss, typeLabel].filter(Boolean);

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
