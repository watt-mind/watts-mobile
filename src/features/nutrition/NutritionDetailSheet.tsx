/* Hallmark · genre: modern-minimal · design-system: docs/DESIGN.md · designed-as-app */
import { Modal, Pressable, ScrollView, Text, View } from 'react-native';

import { SheetKeyboardView } from '@/src/components/SheetKeyboardView';
import { NutritionSection } from '@/src/features/nutrition/NutritionSection';
import { t } from '@/src/i18n';
import { SheetBody } from '@/src/components/SheetBody';

interface NutritionDetailSheetProps {
  visible: boolean;
  onClose: () => void;
}

export function NutritionDetailSheet({ visible, onClose }: NutritionDetailSheetProps) {
  return (
    <Modal visible={visible} animationType="slide" transparent onRequestClose={onClose}>
      {/* Backdrop is a sibling, not a parent: a Pressable ancestor of the ScrollView
          swallows drags that start on card content on Android (CW-620). */}
      <SheetKeyboardView style={{ flex: 1, justifyContent: 'flex-end' }}>
        <Pressable
          className="absolute inset-0 bg-black/60"
          onPress={onClose}
          accessibilityRole="button"
          accessibilityLabel={t('Dismiss')}
        />
        {/* 85% cap (not 90) keeps a tappable scrim band below the status bar, which
            swallows taps in the top ~50dp of the edge-to-edge window (CW-622). */}
        <SheetBody
          className="rounded-t-3xl bg-surface px-6 pb-10 pt-4"
          style={{ maxHeight: '85%', flexShrink: 1 }}
        >
          {/* Sheet Handle */}
          <View className="mb-4 h-1 w-10 self-center rounded-full bg-border-strong" />

          {/* Header */}
          <View className="mb-2 flex-row items-center justify-between">
            <View>
              <Text accessibilityRole="header" className="text-lg font-semibold text-text-primary">
                {t('Nutrition & Hydration')}
              </Text>
              <Text className="text-xs text-text-muted">
                {t('Daily macro breakdown and targets')}
              </Text>
            </View>
            <Pressable
              accessibilityRole="button"
              hitSlop={8}
              onPress={onClose}
              className="p-1 active:opacity-70"
            >
              <Text className="text-base font-semibold text-text-muted">{t('Close')}</Text>
            </Pressable>
          </View>

          <ScrollView keyboardShouldPersistTaps="handled">
            <NutritionSection entriesMode="full" />
          </ScrollView>
        </SheetBody>
      </SheetKeyboardView>
    </Modal>
  );
}
