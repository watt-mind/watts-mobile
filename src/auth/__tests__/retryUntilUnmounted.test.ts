import { focusManager, onlineManager } from '@tanstack/react-query';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { retryUntilUnmounted } from '../retryUntilUnmounted';

describe('retryUntilUnmounted', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    focusManager.setFocused(true);
    onlineManager.setOnline(false);
  });
  afterEach(() => {
    vi.useRealTimers();
    focusManager.setFocused(undefined);
    onlineManager.setOnline(true);
  });

  it('waits while offline, then tries as soon as the connection returns', () => {
    const attempt = vi.fn();
    const stop = retryUntilUnmounted(attempt);
    vi.advanceTimersByTime(60_000);
    expect(attempt).not.toHaveBeenCalled();

    onlineManager.setOnline(true);
    expect(attempt).toHaveBeenCalledTimes(1);
    stop();
  });

  it('keeps trying while the server is down, and stops on cleanup', () => {
    onlineManager.setOnline(true);
    const attempt = vi.fn();
    const stop = retryUntilUnmounted(attempt);
    vi.advanceTimersByTime(30_000);
    expect(attempt).toHaveBeenCalledTimes(2);

    stop();
    vi.advanceTimersByTime(60_000);
    onlineManager.setOnline(false);
    onlineManager.setOnline(true);
    expect(attempt).toHaveBeenCalledTimes(2);
  });

  it('tries again when the app comes to the foreground', () => {
    onlineManager.setOnline(true);
    focusManager.setFocused(false);
    const attempt = vi.fn();
    const stop = retryUntilUnmounted(attempt);
    focusManager.setFocused(true);
    expect(attempt).toHaveBeenCalledTimes(1);
    stop();
  });
});
