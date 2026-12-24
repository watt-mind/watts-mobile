/* Hallmark · genre: modern-minimal · design-system: docs/DESIGN.md · designed-as-app */
import { useState } from 'react';
import { Modal, Pressable, Text, TextInput, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { Button } from '@/src/components/Button';
import { useKeyboardSheetInset } from '@/src/hooks/useKeyboardSheetInset';
import { useThemeColors } from '@/src/theme/useThemeColors';
import { t } from '@/src/i18n';

export function RefineRecommendationSheet({
  visible,
  submitting = false,
  onClose,
  onSubmit,
}: {
  visible: boolean;
  submitting?: boolean;
  onClose: () => void;
  onSubmit: (feedback: string) => void;
}) {
  const theme = useThemeColors();
  const keyboardInset = useKeyboardSheetInset();
  const [feedback, setFeedback] = useState('');

  const [prevVisible, setPrevVisible] = useState(visible);
  if (visible !== prevVisible) {
    setPrevVisible(visible);
    if (visible) setFeedback('');
  }

  const trimmed = feedback.trim();
  const submitLabel = trimmed ? t('Refine Plan') : t('Refresh Data');

  return (
    <Modal
      visible={visible}
      animationType="slide"
      presentationStyle="pageSheet"
      onRequestClose={onClose}
    >
      <SafeAreaView className="flex-1 bg-surface" edges={['top', 'bottom']}>
        {/* autoFocus opens the keyboard immediately, which would cover the pinned footer.
            Both KeyboardAvoidingView and useKeyboardOverlap under-measure inside a pageSheet
            (window vs screen coords), so use src/hooks/useKeyboardSheetInset.ts. */}
        <View className="flex-1" style={{ paddingBottom: keyboardInset }}>
          <View className="flex-row items-start justify-between border-b border-border px-5 py-4">
            <View className="min-w-0 flex-1 pr-3">
              <Text className="text-xl font-semibold text-text-primary">
                {t('Refine or Refresh')}
              </Text>
              <Text className="mt-1 text-sm leading-5 text-text-muted">
                {t(
                  'Provide feedback to adjust the plan, or leave empty to simply refresh with latest data.',
                )}
              </Text>
            </View>
            <Pressable
              onPress={onClose}
              className="active:opacity-70"
              hitSlop={8}
              disabled={submitting}
            >
              <Text className="text-sm font-semibold text-brand">{t('Cancel')}</Text>
            </Pressable>
          </View>

          <View className="flex-1 px-5 pt-5">
            <Text className="text-xs font-semibold uppercase tracking-wide text-text-muted">
              {t('Your Feedback (Optional)')}
            </Text>
            <Text className="mt-1 text-sm text-text-muted">
              {t('The coach will re-evaluate your data. Add context to guide the new plan.')}
            </Text>
            <TextInput
              className="mt-3 h-[140px] min-h-[56px] shrink rounded-xl border border-border-strong bg-card px-3 py-3 text-base text-text-primary"
              placeholder={t(
                "e.g. 'I'm feeling extra tired today', 'I want to do a harder session'. Leave empty for a quick refresh.",
              )}
              placeholderTextColor={theme.textMuted}
              value={feedback}
              onChangeText={setFeedback}
              multiline
              textAlignVertical="top"
              editable={!submitting}
              autoFocus
            />
          </View>

          <View className="gap-3 border-t border-border px-5 py-4">
            <Button label={submitLabel} onPress={() => onSubmit(trimmed)} loading={submitting} />
            <Button
              variant="secondary"
              label={t('Cancel')}
              onPress={onClose}
              disabled={submitting}
            />
          </View>
        </View>
      </SafeAreaView>
    </Modal>
  );
}
