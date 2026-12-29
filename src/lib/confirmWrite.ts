import { isReachabilityError } from '@/src/api/errors';
import {
  assertAuthSessionCurrent,
  getAuthSessionGeneration,
} from '@/src/auth/authSessionGeneration';

export function matchesFields(stored: object | null | undefined, patch: object) {
  return (
    !!stored &&
    Object.entries(patch).every(
      ([key, value]) => value === undefined || Reflect.get(stored, key) === value,
    )
  );
}

/** A read can prove the write succeeded. Otherwise keep the original failure. */
export async function confirmWrite<T>(
  write: () => Promise<T>,
  read: () => Promise<T | undefined>,
): Promise<T> {
  const session = getAuthSessionGeneration();
  try {
    return await write();
  } catch (error) {
    if (!isReachabilityError(error)) throw error;
    assertAuthSessionCurrent(session);
    const result = await read().catch(() => undefined);
    assertAuthSessionCurrent(session);
    if (result === undefined) throw error;
    return result;
  }
}
