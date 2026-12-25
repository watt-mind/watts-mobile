/**
 * Monotonic generation for the local auth session.
 *
 * Bumped when tokens are intentionally replaced (sign-in / sign-out / instance switch)
 * so in-flight 401 → refresh → failAuthSession paths from a prior session cannot clear
 * or overwrite the new tokens (classic "signed in, instantly kicked out" race).
 */
let authSessionGeneration = 0;

export function getAuthSessionGeneration(): number {
  return authSessionGeneration;
}

export function bumpAuthSessionGeneration(): number {
  authSessionGeneration += 1;
  return authSessionGeneration;
}

/**
 * Work started for one athlete must not act for the next. Take the generation before the
 * first wait, and ask this again after each one.
 */
export function isAuthSessionCurrent(generation: number): boolean {
  return generation === authSessionGeneration;
}

/** The athlete this was started for has left. Nobody is waiting for the result anymore. */
export class AuthSessionEndedError extends Error {
  constructor() {
    super('The auth session ended meanwhile');
    this.name = 'AuthSessionEndedError';
  }
}

/** {@link isAuthSessionCurrent}, for work that simply stops. */
export function assertAuthSessionCurrent(generation: number): void {
  if (!isAuthSessionCurrent(generation)) throw new AuthSessionEndedError();
}

/** Test-only reset. */
export function resetAuthSessionGenerationForTests(): void {
  authSessionGeneration = 0;
}
