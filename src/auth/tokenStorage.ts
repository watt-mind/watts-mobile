import { AuthSessionEndedError, getAuthSessionGeneration } from '@/src/auth/authSessionGeneration';
import { deleteItemAsync, getItemAsync, setItemAsync } from '@/src/storage/secureStorage';

const ACCESS_KEY = 'cw.accessToken';
const REFRESH_KEY = 'cw.refreshToken';
const EXPIRES_KEY = 'cw.accessExpiresAt';
/** Which app process and auth session generation last wrote tokens — used to ignore stale clears. */
const SESSION_GEN_KEY = 'cw.authSessionGeneration';

/**
 * Generations restart at zero with every app start, so a stored number only means
 * something to the process that wrote it. Tokens from an earlier process can never be
 * "a newer login" and are always safe to clear.
 */
const PROCESS_ID = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`;

function sessionTag(generation: number): string {
  return `${PROCESS_ID}:${generation}`;
}

export type StoredTokens = {
  accessToken: string;
  refreshToken: string | null;
  /** Epoch ms when access token should be treated as expired */
  accessExpiresAt: number | null;
};

let tokenMutationQueue: Promise<void> = Promise.resolve();

function mutateTokens<T>(operation: () => Promise<T>): Promise<T> {
  const result = tokenMutationQueue.then(operation, operation);
  tokenMutationQueue = result.then(
    () => undefined,
    () => undefined,
  );
  return result;
}

async function clearTokenKeys(): Promise<void> {
  await deleteItemAsync(ACCESS_KEY);
  await deleteItemAsync(REFRESH_KEY);
  await deleteItemAsync(EXPIRES_KEY);
  await deleteItemAsync(SESSION_GEN_KEY);
}

/**
 * Persist tokens. Explicit `null` clears that field; `undefined` preserves the prior value
 * (used by refresh rotation when the server omits a new refresh token / expiry).
 */
export async function saveTokens(
  tokens: {
    accessToken: string;
    refreshToken?: string | null;
    expiresIn?: number | null;
  },
  expectedGeneration = getAuthSessionGeneration(),
  /** The refresh token these came from. Tokens stored since then are newer and stay. */
  refreshedFrom?: string,
): Promise<StoredTokens> {
  return mutateTokens(async () => {
    if (expectedGeneration !== getAuthSessionGeneration()) {
      throw new Error('Auth session changed before token save');
    }
    if (refreshedFrom) {
      const stored = await loadTokens();
      // Signed out meanwhile: a refresh only renews a session, it never starts one.
      if (!stored?.refreshToken) throw new AuthSessionEndedError();
      if (stored.refreshToken !== refreshedFrom) return stored;
    }

    await setItemAsync(ACCESS_KEY, tokens.accessToken);
    await setItemAsync(SESSION_GEN_KEY, sessionTag(expectedGeneration));

    if (tokens.refreshToken !== undefined) {
      if (tokens.refreshToken) {
        await setItemAsync(REFRESH_KEY, tokens.refreshToken);
      } else {
        await deleteItemAsync(REFRESH_KEY);
      }
    }

    let accessExpiresAt: number | null;
    if (tokens.expiresIn !== undefined) {
      if (typeof tokens.expiresIn === 'number' && Number.isFinite(tokens.expiresIn)) {
        accessExpiresAt = Date.now() + tokens.expiresIn * 1000;
        await setItemAsync(EXPIRES_KEY, String(accessExpiresAt));
      } else {
        accessExpiresAt = null;
        await deleteItemAsync(EXPIRES_KEY);
      }
    } else {
      const expiresRaw = await getItemAsync(EXPIRES_KEY);
      accessExpiresAt = expiresRaw ? Number(expiresRaw) : null;
    }

    if (expectedGeneration !== getAuthSessionGeneration()) {
      await clearTokenKeys();
      throw new Error('Auth session changed during token save');
    }

    const refreshToken =
      tokens.refreshToken !== undefined ? tokens.refreshToken : await getItemAsync(REFRESH_KEY);

    return {
      accessToken: tokens.accessToken,
      refreshToken,
      accessExpiresAt,
    };
  });
}

export async function loadTokens(): Promise<StoredTokens | null> {
  const accessToken = await getItemAsync(ACCESS_KEY);
  if (!accessToken) return null;

  const refreshToken = await getItemAsync(REFRESH_KEY);
  const expiresRaw = await getItemAsync(EXPIRES_KEY);

  return {
    accessToken,
    refreshToken,
    accessExpiresAt: expiresRaw ? Number(expiresRaw) : null,
  };
}

/** Removes the tokens from the device and hands them over for the last requests with them. */
export async function takeTokens(): Promise<StoredTokens | null> {
  return mutateTokens(async () => {
    const tokens = await loadTokens();
    await clearTokenKeys();
    return tokens;
  });
}

/**
 * Clear tokens. When `expectedGeneration` is set, skip if this process already saved
 * another login's tokens (a stale rejection must not wipe a fresh session). With
 * `rejectedAccessToken`, tokens that replaced it stay as well, and the result is false.
 */
export async function clearTokens(
  expectedGeneration?: number,
  rejectedAccessToken?: string,
): Promise<boolean> {
  return mutateTokens(async () => {
    if (expectedGeneration !== undefined) {
      const storedTag = await getItemAsync(SESSION_GEN_KEY);
      const savedByThisProcess = storedTag?.startsWith(`${PROCESS_ID}:`) ?? false;
      if (savedByThisProcess && storedTag !== sessionTag(expectedGeneration)) {
        return true;
      }
    }
    if (rejectedAccessToken !== undefined) {
      const storedAccessToken = await getItemAsync(ACCESS_KEY);
      if (storedAccessToken && storedAccessToken !== rejectedAccessToken) return false;
    }

    await clearTokenKeys();
    return true;
  });
}
