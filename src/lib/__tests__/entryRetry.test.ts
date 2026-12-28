import { it, expect, vi } from 'vitest';
import { entryRetry } from '../entryRetry';
it('retries one unchanged entry and renews after success or edits', async () => {
  const submit = entryRetry<string>();
  const send = vi
    .fn(async (id: string) => id)
    .mockRejectedValueOnce(Error())
    .mockRejectedValueOnce(Error());
  for (const n of [1, 1, 2, 2]) await submit(n, (id) => id, send).catch(() => {});
  const ids = send.mock.calls.map(([id]) => id);
  expect(ids[0]).toBeTruthy();
  expect(ids[0]).toBe(ids[1]);
  expect(new Set(ids).size).toBe(3);
});
it('takes the same entry much later as a new one', async () => {
  vi.useFakeTimers();
  const submit = entryRetry<string>();
  const send = vi.fn(async (_id: string) => Promise.reject(Error()));
  await submit(1, (id) => id, send).catch(() => {});
  vi.advanceTimersByTime(16 * 60 * 1000);
  await submit(1, (id) => id, send).catch(() => {});
  vi.useRealTimers();
  expect(new Set(send.mock.calls.map(([id]) => id)).size).toBe(2);
});
