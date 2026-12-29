import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, renderHook } from '@testing-library/react';
import { expect, it, vi } from 'vitest';

import { useNextFuelingWindowQuery } from '@/src/features/nutrition/useNutrition';

vi.mock('@/src/api/client', () => ({ apiFetch: vi.fn() }));
const fetchNext = vi.hoisted(() => vi.fn());
vi.mock('@/src/features/nutrition/api', () => ({ fetchNextFuelingWindow: fetchNext }));
it('moves to the next window as lunch ends', async () => {
  vi.useFakeTimers();
  try {
    fetchNext
      .mockResolvedValueOnce({
        label: 'Lunch',
        endTime: new Date(Date.now() + 60000).toISOString(),
      })
      .mockResolvedValue(null);
    const client = new QueryClient();
    const { result } = renderHook(() => useNextFuelingWindowQuery(), {
      wrapper: ({ children }) => (
        <QueryClientProvider client={client}>{children}</QueryClientProvider>
      ),
    });
    await act(() => vi.advanceTimersByTimeAsync(10));
    expect(result.current.data?.label).toBe('Lunch');
    await act(() => vi.advanceTimersByTimeAsync(61000));
    expect(result.current.data).toBeNull();
    expect(fetchNext).toHaveBeenCalledTimes(2);
  } finally {
    vi.useRealTimers();
  }
});
