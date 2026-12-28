import { useFocusEffect } from 'expo-router';
import { useCallback, useRef, useState } from 'react';

import { t } from '@/src/i18n';

// A save can outlive this visit even when the screen stays mounted under another one.
export function useFormSave() {
  const visit = useRef(0);
  const busy = useRef(false);
  const [status, setStatus] = useState<'saving' | 'saved' | null>(null);
  useFocusEffect(
    useCallback(
      () => () => {
        visit.current++;
      },
      [],
    ),
  );
  async function save<T>(write: () => Promise<T>, after: (result: T) => unknown) {
    if (busy.current) return;
    busy.current = true;
    const started = visit.current;
    setStatus('saving');
    let result: T;
    try {
      result = await write();
    } catch (error) {
      busy.current = false;
      setStatus(null);
      throw error;
    }
    setStatus('saved');
    if (started === visit.current) await after(result);
  }
  return {
    save,
    message: status === 'saving' ? t('Saving…') : status === 'saved' ? t('Saved') : null,
  };
}
