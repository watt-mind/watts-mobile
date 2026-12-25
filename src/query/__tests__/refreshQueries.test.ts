import { onlineManager, QueryObserver } from '@tanstack/react-query';
import { afterEach, expect, it, vi } from 'vitest';

import { createAppQueryClient } from '../queryClient';
import { confirmSave, refreshQueries } from '../refreshQueries';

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

it('shows a confirmed save at once, and no answer of an older read after it', async () => {
  const client = createAppQueryClient();
  client.setQueryData(['a'], 'before');
  const answers: ((value: string) => void)[] = [];
  const queryFn = () => new Promise<string>((resolve) => answers.push(resolve));
  const stop = new QueryObserver(client, { queryKey: ['a'], queryFn, staleTime: 0 }).subscribe(
    () => {},
  );
  await vi.waitFor(() => expect(answers).toHaveLength(1));

  const refreshed = confirmSave(client, [['a']], () => client.setQueryData(['a'], 'saved'));
  expect(client.getQueryData(['a'])).toBe('saved');
  await vi.waitFor(() => expect(answers).toHaveLength(2));
  answers[0]!('before');
  await Promise.resolve();
  expect(client.getQueryData(['a'])).toBe('saved');
  answers[1]!('refreshed');
  await refreshed;
  expect(client.getQueryData(['a'])).toBe('refreshed');
  stop();
  client.clear();
});
