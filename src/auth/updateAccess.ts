import { fetchUserInfo } from '@/src/api/client';
import { AuthFlowError } from '@/src/auth/authErrors';
import { getAuthSessionGeneration } from '@/src/auth/authSessionGeneration';
import { authorizeWithPkce, revokeRefreshToken } from '@/src/auth/oauth';
import { loadTokens, saveTokens } from '@/src/auth/tokenStorage';
import { t } from '@/src/i18n';

/** Already written for the athlete, see `friendlyError`. */
class OtherAccountError extends Error {
  readonly userFacing = true;
}

/**
 * Signs in again to get newly added permissions, and keeps everything on the device. The new
 * tokens replace the old ones only when they belong to the account that is signed in here.
 */
export async function updateAccess(
  instanceUrl: string,
  currentSub: string | undefined,
): Promise<void> {
  const generation = getAuthSessionGeneration();
  const tokens = await authorizeWithPkce(instanceUrl);
  const info = await fetchUserInfo(tokens.accessToken);
  if (!currentSub || info.sub !== currentSub) {
    await revokeRefreshToken({
      instanceBaseUrl: instanceUrl,
      refreshToken: tokens.refreshToken,
    }).catch(() => undefined);
    throw new OtherAccountError(
      t(
        'You signed in with a different account. Use the one you are signed in with here, or sign out first.',
      ),
    );
  }
  if (getAuthSessionGeneration() !== generation) {
    throw new AuthFlowError({ code: 'cancelled', stage: 'account_verification' });
  }
  const replaced = await loadTokens();
  await saveTokens(tokens, generation);
  if (replaced?.refreshToken) {
    await revokeRefreshToken({
      instanceBaseUrl: instanceUrl,
      refreshToken: replaced.refreshToken,
    }).catch(() => undefined);
  }
}
