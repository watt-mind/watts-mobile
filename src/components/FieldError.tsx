import { Text } from 'react-native';

import { announceIfRepeated, useAnnounce } from '@/src/hooks/useAnnounce';

/** What is wrong with the field above it. */
export function FieldError({ message }: { message?: string | null }) {
  useAnnounce(message ?? null);
  if (!message) return null;
  return (
    <Text accessibilityLiveRegion="polite" className="mt-1.5 text-sm text-danger">
      {message}
    </Text>
  );
}

/** For a form that is sent again with the same mistakes: says them again. */
export function announceRepeatedErrors<K extends string>(
  found: Partial<Record<K, string>>,
  shown: Partial<Record<K, string>>,
): void {
  for (const field in found) {
    const message = found[field];
    if (message) announceIfRepeated(message, shown[field] ?? null);
  }
}

/** The border of a form field, red while it has an error. */
export function fieldBorder(error?: string | null): string {
  return error ? 'border-danger' : 'border-border-control';
}
