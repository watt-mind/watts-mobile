import { afterEach, beforeEach, expect, it, vi } from 'vitest';

const { fetchUserInfo } = vi.hoisted(() => ({ fetchUserInfo: vi.fn() }));
vi.mock('react-native', () => ({ Platform: { OS: 'ios' }, AppState: {} }));
vi.mock('@/src/api/client', () => ({ fetchUserInfo }));

import { ApiError } from '@/src/api/errors';
import { bumpAuthSessionGeneration } from '@/src/auth/authSessionGeneration';

import { watchForDeletion } from '../watchForDeletion';

beforeEach(() => vi.useFakeTimers());
afterEach(() => {
  vi.useRealTimers();
  vi.clearAllMocks();
});

it('asks again until the account is gone', async () => {
  fetchUserInfo.mockResolvedValueOnce({ sub: 'a' });
  fetchUserInfo.mockRejectedValueOnce(new ApiError('gone', 401));
  const done = watchForDeletion();
  await vi.runAllTimersAsync();
  await done;
  expect(fetchUserInfo).toHaveBeenCalledTimes(2);
});

it('stops when the athlete signs out meanwhile', async () => {
  fetchUserInfo.mockImplementationOnce(async () => {
    bumpAuthSessionGeneration();
    return { sub: 'a' };
  });
  const done = watchForDeletion();
  await vi.runAllTimersAsync();
  await done;
  expect(fetchUserInfo).toHaveBeenCalledTimes(1);
});
