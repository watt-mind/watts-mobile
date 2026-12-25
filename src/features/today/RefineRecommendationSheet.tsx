/* Hallmark · genre: modern-minimal · design-system: docs/DESIGN.md · designed-as-app */
import { useAnnounce } from '@/src/hooks/useAnnounce';
import { useState } from 'react';
import { Modal, Pressable, ScrollView, Text, TextInput, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { Button } from '@/src/components/Button';
import { useKeyboardSheetInset } from '@/src/hooks/useKeyboardSheetInset';
import { PAGE_SHEET_EDGES } from '@/src/lib/pageSheetEdges';
import { useThemeColors } from '@/src/theme/useThemeColors';
import { t } from '@/src/i18n';

export function RefineRecommendationSheet({
  visible,
  submitting = false,
  error = null,
  onClose,
  onSubmit,
}: {
  visible: boolean;
  submitting?: boolean;
  error?: string | null;
  onClose: () => void;
  onSubmit: (feedback: string) => void;
}) {
  const theme = useThemeColors();
  const keyboardInset = useKeyboardSheetInset();
  const [feedback, setFeedback] = useState('');

  useAnnounce(error);
  // Closing drops the text, except while a request can still fail or after it did.
  const close = () => {
    if (!submitting && !error) setFeedback('');
    onClose();
  };
  const closeLabel = submitting ? t('Close') : t('Cancel');

  const trimmed = feedback.trim();
  const submitLabel = trimmed ? t('Refine Plan') : t('Refresh Data');

  return (
    <Modal
      visible={visible}
      animationType="slide"
      presentationStyle="pageSheet"
      onRequestClose={close}
    >
      <SafeAreaView className="flex-1 bg-surface" edges={PAGE_SHEET_EDGES}>
        {/* autoFocus opens the keyboard immediately, which would cover the pinned footer.
            Both KeyboardAvoidingView and useKeyboardOverlap under-measure inside a pageSheet
            (window vs screen coords), so use src/hooks/useKeyboardSheetInset.ts. */}
        <View className="flex-1" style={{ paddingBottom: keyboardInset }}>
          <View className="flex-row items-start justify-between border-b border-border px-5 py-4">
            <View className="min-w-0 flex-1 pr-3">
              <Text accessibilityRole="header" className="text-xl font-semibold text-text-primary">
                {t('Refine or Refresh')}
              </Text>
              <Text className="mt-1 text-sm leading-5 text-text-muted">
                {t(
                  'Provide feedback to adjust the plan, or leave empty to simply refresh with latest data.',
                )}
              </Text>
            </View>
            <Pressable
              accessibilityRole="button"
              onPress={close}
              className="active:opacity-70"
              hitSlop={8}
            >
              <Text className="text-sm font-semibold text-brand">{closeLabel}</Text>
            </Pressable>
          </View>

          <ScrollView
            className="flex-1"
            contentContainerClassName="content-column px-5 pb-5 pt-5"
            keyboardShouldPersistTaps="handled"
          >
            <Text
              accessibilityRole="header"
              className="text-xs font-semibold uppercase tracking-wide text-text-muted"
            >
              {t('Your Feedback (Optional)')}
            </Text>
            <Text className="mt-1 text-sm text-text-muted">
              {t('The coach will re-evaluate your data. Add context to guide the new plan.')}
            </Text>
            <TextInput
              className="mt-3 min-h-[140px] rounded-xl border border-border-control bg-card px-3 py-3 text-base text-text-primary"
              placeholder={t(
                "e.g. 'I'm feeling extra tired today', 'I want to do a harder session'. Leave empty for a quick refresh.",
              )}
              placeholderTextColor={theme.textMuted}
              value={feedback}
              accessibilityLabel={t('Your Feedback (Optional)')}
              onChangeText={setFeedback}
              multiline
              textAlignVertical="top"
              editable={!submitting}
              autoFocus
            />
          </ScrollView>

          <View className="border-t border-border">
            <View className="content-column gap-3 px-5 py-4">
              {error ? (
                <Text accessibilityLiveRegion="polite" className="text-sm leading-5 text-danger">
                  {error}
                </Text>
              ) : null}
              <Button label={submitLabel} onPress={() => onSubmit(trimmed)} loading={submitting} />
              <Button variant="secondary" label={closeLabel} onPress={close} />
            </View>
          </View>
        </View>
      </SafeAreaView>
    </Modal>
  );
}
