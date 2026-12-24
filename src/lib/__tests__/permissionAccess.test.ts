import { afterEach, expect, it, vi } from 'vitest';

const { alert, openSettings } = vi.hoisted(() => ({ alert: vi.fn(), openSettings: vi.fn() }));
const platform = vi.hoisted(() => ({ OS: 'ios' }));
vi.mock('react-native', () => ({
  Alert: { alert },
  Linking: { openSettings },
  Platform: platform,
}));

import { CAMERA_BLOCKED, requestAccess } from '../permissionAccess';

const answer = (granted: boolean, canAskAgain: boolean) => async () => ({ granted, canAskAgain });

afterEach(() => vi.clearAllMocks());

it('asks only when the answer is still open', async () => {
  const request = vi.fn(answer(true, true));
  expect(await requestAccess(answer(true, true), request, CAMERA_BLOCKED)).toBe(true);
  expect(request).not.toHaveBeenCalled();
  expect(await requestAccess(answer(false, true), request, CAMERA_BLOCKED)).toBe(true);
  expect(alert).not.toHaveBeenCalled();
});

it('offers Settings when the system will not ask again', async () => {
  const request = vi.fn(answer(false, false));
  expect(await requestAccess(answer(false, false), request, CAMERA_BLOCKED)).toBe(false);
  expect(request).not.toHaveBeenCalled();
  const buttons = alert.mock.calls[0]?.[2] as { text: string; onPress?: () => void }[];
  buttons.find((button) => button.text === 'Open Settings')?.onPress?.();
  expect(openSettings).toHaveBeenCalled();
});

it('asks once more on Android, which may only remember a dismissed dialog', async () => {
  platform.OS = 'android';
  expect(await requestAccess(answer(false, false), answer(true, true), CAMERA_BLOCKED)).toBe(true);
  expect(alert).not.toHaveBeenCalled();
  expect(await requestAccess(answer(false, false), answer(false, false), CAMERA_BLOCKED)).toBe(
    false,
  );
  expect(alert).toHaveBeenCalledTimes(1);
  platform.OS = 'ios';
});
