import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { validateInstanceReachability } from '../instance';

vi.mock('@/src/storage/secureStorage', () => ({ getItemAsync: vi.fn(), setItemAsync: vi.fn() }));
vi.mock('../env', () => ({ DEFAULT_INSTANCE_URL: 'https://coachwatts.com' }));

const fetchMock = vi.fn();

/** Resolves to the error message, or null when the check passes. */
async function check(url = 'https://coachwatts.com'): Promise<string | null> {
  const outcome = validateInstanceReachability(url).then(
    () => null,
    (error: Error) => error.message,
  );
  await vi.runAllTimersAsync();
  return outcome;
}

describe('validateInstanceReachability', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    fetchMock.mockReset();
    vi.stubGlobal('fetch', fetchMock);
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it('passes on the first healthy answer without retrying', async () => {
    fetchMock.mockResolvedValue({ status: 200 });
    expect(await check()).toBeNull();
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('recovers from a short network drop and a brief server error', async () => {
    fetchMock
      .mockRejectedValueOnce(new TypeError('Network request failed'))
      .mockResolvedValueOnce({ status: 502 })
      .mockResolvedValueOnce({ status: 200 });
    expect(await check()).toBeNull();
    expect(fetchMock).toHaveBeenCalledTimes(3);
  });

  it('gives up after three failures and reports the last one', async () => {
    fetchMock.mockResolvedValue({ status: 503 });
    expect(await check()).toBe('Instance returned HTTP 503');
    expect(fetchMock).toHaveBeenCalledTimes(3);
  });

  it('does not repeat a full timeout', async () => {
    fetchMock.mockImplementation(
      (_url: string, init: { signal: AbortSignal }) =>
        new Promise((_resolve, reject) => {
          init.signal.addEventListener('abort', () =>
            reject(Object.assign(new Error('Aborted'), { name: 'AbortError' })),
          );
        }),
    );
    expect(await check()).toBe('Timed out reaching instance');
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('refuses plain http to a public host without any request', async () => {
    expect(await check('http://coachwatts.com')).not.toBeNull();
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
