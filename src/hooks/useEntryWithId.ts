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
  endCreation,
  findCreations,
  reserveCreation,
  RETRY_MS,
  retireCreations,
  reviseCreation,
  versionsOf,
} from '@/src/lib/pendingCreations';

class UncertainEntryError extends Error {
  readonly userFacing = true;
}

/** Thrown once: the next save counts as a new entry. */
export function uncertainEntry() {
  return new UncertainEntryError(t('Check the previous entry before saving your changes.'));
}

/**
 * Fields in which the entry differs from anything sent before: the server may have any of it.
 * Emptied ones are null, so that they are cleared on the server too.
 */
export function changedFields<T extends object>(versions: T[], after: T) {
  const fields = Object.keys(Object.assign({}, ...versions, after));
  return Object.fromEntries(
    fields
      .map((field) => [field, Reflect.get(after, field) ?? null] as const)
      .filter(([field, value]) =>
        versions.some(
          (before) => JSON.stringify(value) !== JSON.stringify(Reflect.get(before, field) ?? null),
        ),
      ),
  ) as { [K in keyof T]?: T[K] | null };
}

type Options<T, R> = {
  key?: (input: T) => unknown;
  /** Finds the entry on the server and brings it up to date. `versions`: all that was sent for it. */
  resolve?: (id: string, versions: T[], input: T, check: () => void) => Promise<R | undefined>;
  related?: (original: T, input: T) => boolean;
  verifyRetry?: boolean;
  /** The form stays on screen for the next entry, so other values need not be a correction. */
  staysOpen?: boolean;
  /** Changes when a form that stays mounted is opened again. */
  formId?: number;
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
  const openedAs = useRef(options.formId);
  const owner = useRef(getAuthSessionGeneration());
  return async (input: T) => {
    const session = owner.current;
    const check = () => assertAuthSessionCurrent(session);
    check();
    const key = hashKey([options.key?.(input) ?? input]);
    const proposed = { kind, key, entry: input, id: randomUUID(), at: Date.now() };
    if (openedAs.current !== options.formId) form.current = undefined;
    openedAs.current = options.formId;
    const last = options.resolve && form.current;
    let prior: Creation | undefined;
    if (last && !options.staysOpen) prior = last;
    else if (last && last.key === key && Date.now() - last.at < RETRY_MS) prior = last;
    else if (options.related) {
      const matches = await findCreations(kind, key, (row) =>
        versionsOf<T>(row).some((sent) => options.related?.(sent, input)),
      );
      check();
      const newest = matches.at(-1);
      if (newest) {
        prior = await chooseEntry(newest);
        check();
        // Asked once is enough.
        if (!prior) await retireCreations(...matches.map((row) => row.id));
      }
    }
    let attempt = await reserveCreation(prior ?? proposed, form);
    const { id } = attempt;
    try {
      check();
      const changed = attempt.key !== key;
      const isRetry = id !== proposed.id;
      form.current = attempt;
      let result: R | undefined;
      let isMissing = !isRetry;
      if (options.resolve && isRetry && (changed || attempt.earlier || options.verifyRetry)) {
        const versions = versionsOf<T>(attempt);
        if (changed) {
          // Stored first: the answer to the correction can be lost too.
          attempt = { ...proposed, id, earlier: versions };
          if (!(await reviseCreation(attempt))) throw uncertainEntry();
          check();
          form.current = attempt;
        }
        result = await options.resolve(id, versions, input, check);
        check();
        isMissing = result === undefined;
      }
      if (result === undefined) {
        try {
          result = await send(attempt.entry as T, id);
        } catch (error) {
          check();
          const status = httpStatus(error);
          if (status && status >= 400 && status < 500 && status !== 408 && isMissing) {
            await retireCreations(id);
            form.current = undefined;
          }
          throw error;
        }
      }
      check();
      form.current = undefined;
      await retireCreations(id);
      return result;
    } catch (error) {
      // The athlete has been told to check it, so it must not stop the next save as well.
      if (error instanceof UncertainEntryError) {
        form.current = undefined;
        await retireCreations(id);
      }
      throw error;
    } finally {
      endCreation(id);
    }
  };
}
