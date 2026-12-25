import { beforeEach, expect, it, vi } from 'vitest';

const { apiFetch } = vi.hoisted(() => ({ apiFetch: vi.fn() }));
vi.mock('@/src/api/client', () => ({ apiFetch }));
vi.mock('@/src/storage/secureStorage', () => import('@/src/test/mocks/secure-storage'));

import { httpStatus } from '@/src/api/errors';

import { fetchNotificationPreferences, updateNotificationPreferences } from '../api';
import { DEFAULT_NOTIFICATION_PREFERENCES } from '../preferences';

beforeEach(() => {
  apiFetch.mockImplementation(async () => new Response('{}', { status: 404 }));
});

it('does not report a preference as saved that the server cannot store', async () => {
  const error = await updateNotificationPreferences({ COACH_MESSAGE: false }).catch((e) => e);
  expect(httpStatus(error)).toBe(404);
  expect(await fetchNotificationPreferences()).toEqual(DEFAULT_NOTIFICATION_PREFERENCES);
});
