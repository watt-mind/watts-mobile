import { beforeEach, expect, it, vi } from 'vitest';

const apiFetch = vi.hoisted(() => vi.fn());
vi.mock('@/src/api/client', () => ({ apiFetch }));
vi.mock('expo-file-system', () => ({}));
vi.mock('@/src/storage/secureStorage', () => import('@/src/test/mocks/secure-storage'));

import * as activity from '@/src/features/activity/api';
import * as coach from '@/src/features/coach/api';
import { fetchNotifications } from '@/src/features/notifications/api';
import { fetchPmc } from '@/src/features/performance/api';
import { fetchAthleteProfile } from '@/src/features/profile/api';
import { fetchDashboardProfile, fetchWellnessTrend } from '@/src/features/profile/dashboardApi';
import { fetchSportProfiles } from '@/src/features/sports/api';
import { fetchTodayView } from '@/src/features/today/api';
import { fetchWellnessOverview } from '@/src/features/wellness/api';

beforeEach(() => {
  apiFetch.mockImplementation(async () => new Response('{}', { status: 410 }));
});

/** Without the status, data that the server refused would be kept for offline use. */
it.each<[string, () => Promise<unknown>]>([
  ['today', () => fetchTodayView()],
  ['recent', () => activity.fetchRecentActivities()],
  ['upcoming', () => activity.fetchUpcomingPlanned()],
  ['activity detail', () => activity.fetchActivitySummary('1')],
  ['planned detail', () => activity.fetchPlannedWorkoutDetail('1')],
  ['chat rooms', () => coach.fetchChatRooms()],
  ['chat messages', () => coach.fetchChatMessages('1')],
  ['inbox', () => fetchNotifications()],
  ['training load', () => fetchPmc(90)],
  ['profile', () => fetchAthleteProfile()],
  ['dashboard', () => fetchDashboardProfile()],
  ['trend', () => fetchWellnessTrend('2026-01-01', '2026-01-07')],
  ['sports', () => fetchSportProfiles()],
  ['wellness day', () => fetchWellnessOverview('2026-01-01')],
])('a failed read of the stored query %s has its status', async (_name, read) => {
  await expect(read()).rejects.toMatchObject({ status: 410 });
});
