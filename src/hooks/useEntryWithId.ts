import { hashKey } from '@tanstack/react-query';
import { randomUUID } from 'expo-crypto';
import { useRef } from 'react';
import { Alert } from 'react-native';

import { httpStatus } from '@/src/api/errors';
import {
  assertAuthSessionCurrent,
  getAuthSessionGeneration,
} from '@/src/auth/authSessionGeneration';
import { t } from '@/src/i18n';
import {
  type Creation,
  findCreation,
  reserveCreation,
  retireCreation,
  reviseCreation,
} from '@/src/lib/pendingCreations';

export function uncertainEntry() {
  return Object.assign(new Error(t('Check the previous entry before saving your changes.')), {
    userFacing: true,
  });
}

export function changedFields<T extends object>(before: T, after: T) {
  return Object.fromEntries(
    Object.entries(after).filter(
      ([field, value]) => JSON.stringify(value) !== JSON.stringify(Reflect.get(before, field)),
    ),
  ) as Partial<T>;
}

type Options<T, R> = {
  key?: (input: T) => unknown;
  resolve?: (id: string, original: T, input: T, check: () => void) => Promise<R | undefined>;
  related?: (original: T, input: T) => boolean;
  verifyRetry?: boolean;
};

function chooseEntry(previous: Creation): Promise<Creation | undefined> {
  return new Promise((resolve, reject) => {
    Alert.alert(
      t('An earlier save is unconfirmed. Change that entry or add a new one?'),
      undefined,
      [
        { text: t('Cancel'), style: 'cancel', onPress: () => reject(uncertainEntry()) },
        { text: t('Save as new'), onPress: () => resolve(undefined) },
        { text: t('Save changes'), onPress: () => resolve(previous) },
      ],
    );
  });
}

export function useEntryWithId<T extends object, R>(
  kind: string,
  send: (entry: T, id: string) => Promise<R>,
  options: Options<T, R> = {},
) {
  const form = useRef<Creation | undefined>(undefined);
  const owner = useRef(getAuthSessionGeneration());
  return async (input: T) => {
    const session = owner.current;
    const check = () => assertAuthSessionCurrent(session);
    check();
    const key = hashKey([options.key?.(input) ?? input]);
    const proposed = { kind, key, entry: input, id: randomUUID() };
    let prior = options.resolve && form.current?.key !== key ? form.current : undefined;
    if (!prior && options.related && !form.current) {
      const matches = await findCreation(
        kind,
        key,
        (row) => !!options.related?.(row.entry as T, input),
      );
      check();
      if (matches && matches.length > 1) throw uncertainEntry();
      if (matches?.[0]) prior = await chooseEntry(matches[0]);
      check();
    }
    let attempt = prior ?? (await reserveCreation(proposed));
    check();
    const { id } = attempt;
    const original = attempt.entry as T;
    const changed = attempt.key !== key;
    form.current = attempt;
    let result: R | undefined;
    if (options.resolve && (changed || (attempt !== proposed && options.verifyRetry))) {
      result = await options.resolve(id, original, input, check);
      check();
      if (result === undefined && changed) {
        attempt = { ...proposed, id };
        if (!(await reviseCreation(attempt))) throw uncertainEntry();
        check();
        form.current = attempt;
      }
    }
    if (result === undefined) {
      try {
        result = await send(attempt.entry as T, id);
      } catch (error) {
        check();
        const status = httpStatus(error);
        if (status && status >= 400 && status < 500 && status !== 408 && attempt === proposed) {
          await retireCreation(id);
          form.current = undefined;
        }
        throw error;
      }
    }
    check();
    form.current = undefined;
    await retireCreation(id);
    return result;
  };
}
