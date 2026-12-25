/* Hallmark · genre: modern-minimal · design-system: docs/DESIGN.md · designed-as-app */
import type { ReactNode } from 'react';
import { Modal, Pressable, ScrollView, useWindowDimensions, View } from 'react-native';

import { t } from '@/src/i18n';

import { SheetKeyboardView } from './SheetKeyboardView';
import { SheetBody } from '@/src/components/SheetBody';

type Props = {
  visible: boolean;
  onClose: () => void;
  children: ReactNode;
  /** When true, wraps the sheet body for keyboard avoidance (forms). */
  keyboard?: boolean;
  /** Stays below the scrolling children, so that it is always in reach. */
  footer?: ReactNode;
  testID?: string;
};

/**
 * Bottom-anchored modal sheet. Scrim tap dismisses. Grabber is always shown.
 * Prefer this over hand-rolled Modal + flex layouts that can pin content to the top.
 */
export function BottomSheet({
  visible,
  onClose,
  children,
  keyboard = false,
  footer,
  testID,
}: Props) {
  // A percentage would refer to the keyboard wrapper, which is only as tall as the sheet.
  const maxHeight = useWindowDimensions().height * 0.85;
  const body = (
    <SheetBody
      className="shrink rounded-t-3xl border-t border-border-strong bg-surface px-6 pb-10 pt-3"
      style={{ maxHeight }}
      testID={testID}
    >
      <View
        className="mb-3 items-center"
        accessibilityElementsHidden
        importantForAccessibility="no-hide-descendants"
      >
        <View className="h-1 w-10 rounded-full bg-border-strong" />
      </View>
      <ScrollView keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false}>
        {children}
      </ScrollView>
      {footer}
    </SheetBody>
  );

  return (
    <Modal visible={visible} animationType="slide" transparent onRequestClose={onClose}>
      <View className="flex-1 justify-end bg-black/50">
        <Pressable
          className="flex-1"
          onPress={onClose}
          accessibilityRole="button"
          accessibilityLabel={t('Dismiss')}
        />
        {keyboard ? <SheetKeyboardView style={{ flexShrink: 1 }}>{body}</SheetKeyboardView> : body}
      </View>
    </Modal>
  );
}
