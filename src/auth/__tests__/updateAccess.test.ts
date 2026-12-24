import { afterEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  fetchUserInfo: vi.fn(),
  authorizeWithPkce: vi.fn(),
  revokeRefreshToken: vi.fn(async () => undefined),
  saveTokens: vi.fn(),
}));
vi.mock('@/src/api/client', () => ({ fetchUserInfo: mocks.fetchUserInfo }));
vi.mock('@/src/auth/oauth', () => ({
  authorizeWithPkce: mocks.authorizeWithPkce,
  revokeRefreshToken: mocks.revokeRefreshToken,
}));
vi.mock('@/src/auth/tokenStorage', () => ({
  loadTokens: async () => ({ accessToken: 'old', refreshToken: 'old-refresh' }),
  saveTokens: mocks.saveTokens,
}));

import { bumpAuthSessionGeneration, getAuthSessionGeneration } from '../authSessionGeneration';
import { updateAccess } from '../updateAccess';

const INSTANCE = 'https://coachwatts.com';
const tokens = { accessToken: 'new', refreshToken: 'new-refresh', expiresIn: 3600 };

afterEach(() => vi.clearAllMocks());

describe('updateAccess', () => {
  it('replaces the tokens of the same account', async () => {
    mocks.authorizeWithPkce.mockResolvedValue(tokens);
    mocks.fetchUserInfo.mockResolvedValue({ sub: 'athlete-a' });
    await updateAccess(INSTANCE, 'athlete-a');
    expect(mocks.fetchUserInfo).toHaveBeenCalledWith('new');
    expect(mocks.saveTokens).toHaveBeenCalledWith(tokens, getAuthSessionGeneration());
    expect(mocks.revokeRefreshToken).toHaveBeenCalledWith(
      expect.objectContaining({ refreshToken: 'old-refresh' }),
    );
  });

  it('keeps the current session when another account signed in', async () => {
    mocks.authorizeWithPkce.mockResolvedValue(tokens);
    mocks.fetchUserInfo.mockResolvedValue({ sub: 'athlete-b' });
    await expect(updateAccess(INSTANCE, 'athlete-a')).rejects.toMatchObject({ userFacing: true });
    expect(mocks.saveTokens).not.toHaveBeenCalled();
    expect(mocks.revokeRefreshToken).toHaveBeenCalledWith(
      expect.objectContaining({ refreshToken: 'new-refresh' }),
    );
  });

  it('saves nothing after a sign-out meanwhile', async () => {
    mocks.authorizeWithPkce.mockResolvedValue(tokens);
    mocks.fetchUserInfo.mockImplementation(async () => {
      bumpAuthSessionGeneration();
      return { sub: 'athlete-a' };
    });
    await expect(updateAccess(INSTANCE, 'athlete-a')).rejects.toThrow();
    expect(mocks.saveTokens).not.toHaveBeenCalled();
  });
});
