import { onlineManager, QueryObserver } from '@tanstack/react-query';
import { afterEach, expect, it, vi } from 'vitest';

import { createAppQueryClient } from '../queryClient';
import { refreshQueries } from '../refreshQueries';

afterEach(() => {
  vi.useRealTimers();
  onlineManager.setOnline(true);
});

it('ends although a refresh waits for a connection', async () => {
  vi.useFakeTimers();
  const client = createAppQueryClient();
  client.setQueryData(['a'], 'saved');
  const queryFn = vi.fn().mockRejectedValue(new TypeError('Network request failed'));
  const stop = new QueryObserver(client, { queryKey: ['a'], queryFn }).subscribe(() => {});
  onlineManager.setOnline(false);

  const done = vi.fn();
  void refreshQueries(client, ['a']).then(done);
  await vi.advanceTimersByTimeAsync(9_000);
  expect(client.getQueryState(['a'])?.fetchStatus).toBe('paused');
  expect(done).not.toHaveBeenCalled();
  await vi.advanceTimersByTimeAsync(2_000);
  expect(done).toHaveBeenCalled();
  stop();
  client.clear();
});
