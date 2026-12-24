/* Hallmark · genre: modern-minimal · design-system: docs/DESIGN.md · designed-as-app */
import { Modal, Pressable, Text, View } from 'react-native';

import { hapticLight } from '@/src/lib/haptics';
import { t } from '@/src/i18n';
import { SheetBody } from '@/src/components/SheetBody';

export type MoreAction = {
  key: string;
  label: string;
  onPress: () => void;
};

export function MoreActionsSheet({
  visible,
  actions,
  onClose,
}: {
  visible: boolean;
  actions: MoreAction[];
  onClose: () => void;
}) {
  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose}>
      {/* The scrim is a sibling: around the sheet, it would hide the actions from VoiceOver. */}
      <View className="flex-1 bg-black/50">
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={t('Close')}
          className="flex-1"
          onPress={onClose}
        />
        <SheetBody className="rounded-t-2xl border-t border-border bg-surface px-5 pb-10 pt-3">
          <View className="mb-3 h-1 w-10 self-center rounded-full bg-border-strong" />
          {actions.map((action, i) => (
            <Pressable
              key={action.key}
              accessibilityRole="button"
              accessibilityLabel={action.label}
              className={`py-4 active:opacity-70 ${i > 0 ? 'border-t border-border' : ''}`}
              onPress={() => {
                hapticLight();
                onClose();
                action.onPress();
              }}
            >
              <Text className="text-center text-base font-semibold text-text-primary">
                {action.label}
              </Text>
            </Pressable>
          ))}
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={t('Cancel')}
            className="mt-2 rounded-xl border border-border-strong py-3.5 active:opacity-70"
            onPress={onClose}
          >
            <Text className="text-center text-base font-semibold text-text-muted">
              {t('Cancel')}
            </Text>
          </Pressable>
        </SheetBody>
      </View>
    </Modal>
  );
}
