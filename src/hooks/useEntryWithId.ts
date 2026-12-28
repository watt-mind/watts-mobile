import { randomUUID } from 'expo-crypto';
import { useState } from 'react';

import { entryRetry } from '@/src/lib/entryRetry';

export function useEntryWithId<T extends object, R>(send: (entry: T) => Promise<R>) {
  const [submit] = useState(() => entryRetry<T & { id: string }>(randomUUID));
  return (entry: T) => submit(entry, (id) => ({ ...entry, id }), send);
}
