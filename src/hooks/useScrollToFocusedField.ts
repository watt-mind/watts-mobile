import { useCallback, useEffect, useRef } from 'react';
import { TextInput } from 'react-native';
import type { ScrollViewInstance, ViewInstance } from 'react-native';

/** Room above a focused field for its own heading. */
const FIELD_HEADING = 72;

/**
 * Scrolls the focused field into view once the keyboard has taken its space. iOS
 * doesn't do it for a multiline field, or when the container shrinks.
 *
 * `contentRef` goes on a View with `collapsable={false}` around the ScrollView's
 * content. Call `scrollToFocused` from a field's `onFocus` when the keyboard can
 * already be open, because the inset doesn't change then.
 */
export function useScrollToFocusedField(keyboardInset: number) {
  const scrollRef = useRef<ScrollViewInstance>(null);
  const contentRef = useRef<ViewInstance>(null);

  const scrollToFocused = useCallback(
    () =>
      requestAnimationFrame(() => {
        if (!contentRef.current) return;
        TextInput.State.currentlyFocusedInput()?.measureLayout(contentRef.current, (_x, y) =>
          scrollRef.current?.scrollTo({ y: Math.max(0, y - FIELD_HEADING), animated: true }),
        );
      }),
    [],
  );

  useEffect(() => {
    if (keyboardInset === 0) return;
    const frame = scrollToFocused();
    return () => cancelAnimationFrame(frame);
  }, [keyboardInset, scrollToFocused]);

  return { scrollRef, contentRef, scrollToFocused };
}
