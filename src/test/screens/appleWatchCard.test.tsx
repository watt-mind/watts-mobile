import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import type { WatchSyncState } from '@/src/features/watch/watchSync';

const { watch, sync } = vi.hoisted(() => ({
  watch: { supported: true },
  sync: { state: {} as WatchSyncState, enable: vi.fn(async () => {}), disable: vi.fn() },
}));
vi.mock('expo-linking', () => ({ openSettings: vi.fn() }));
vi.mock('@/src/features/watch/native', () => ({
  watchWorkouts: () => (watch.supported ? {} : null),
}));
vi.mock('@/src/features/watch/watchSync', () => ({
  getWatchSyncState: () => sync.state,
  subscribeWatchSync: () => () => {},
  syncWatchWorkouts: vi.fn(async () => {}),
  enableWatchWorkouts: sync.enable,
  disableWatchWorkouts: sync.disable,
}));

import { AppleWatchCard } from '@/src/features/watch/AppleWatchCard';

beforeEach(() => {
  watch.supported = true;
  sync.state = { ready: true, enabled: false, status: 'idle', count: 0 };
});

describe('the Apple Watch switch', () => {
  it('is not there on a phone that can’t reach a watch', () => {
    watch.supported = false;
    const { container } = render(<AppleWatchCard />);
    expect(container.innerHTML).toBe('');
  });

  it('switches on, and off again', async () => {
    const { rerender } = render(<AppleWatchCard />);
    fireEvent.click(screen.getByLabelText('Planned workouts on Apple Watch'));
    await waitFor(() => expect(sync.enable).toHaveBeenCalledOnce());

    sync.state = { ready: true, enabled: true, status: 'synced', count: 1 };
    rerender(<AppleWatchCard />);
    expect(await screen.findByText('1 workout is on your watch.')).toBeTruthy();
    fireEvent.click(screen.getByLabelText('Planned workouts on Apple Watch'));
    await waitFor(() => expect(sync.disable).toHaveBeenCalledOnce());
  });

  it('leads to the settings when iOS doesn’t allow it', () => {
    sync.state = { ready: true, enabled: false, status: 'denied', count: 0 };
    render(<AppleWatchCard />);
    expect(screen.getByText('Open Settings')).toBeTruthy();
  });
});
