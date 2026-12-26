import { refreshQueries, type RefreshClient } from '@/src/query/refreshQueries';

/** Extract a workout id from push `path`/`url` or explicit extra fields. */
export function workoutIdFromPushData(
  data: Record<string, unknown> | undefined | null,
): string | null {
  if (!data) return null;

  for (const key of ['workoutId', 'activityId'] as const) {
    const value = data[key];
    if (typeof value === 'string' && value.trim()) return value.trim();
  }

  const candidates = [data.path, data.url];
  for (const candidate of candidates) {
    if (typeof candidate !== 'string' || !candidate.trim()) continue;
    const match =
      candidate.match(/\/activities\/([^/?#]+)/) ||
      candidate.match(/\/(?:\(app\)\/)?(?:\(tabs\)\/today\/)?activity\/([^/?#]+)/);
    const id = match?.[1];
    if (id) {
      try {
        return decodeURIComponent(id);
      } catch {
        return id;
      }
    }
  }

  return null;
}

/**
 * Inbox always refreshes on receive, and Today when its recommendation is ready. Analysis-ready also refreshes activity
 * summary so an open detail screen picks up results without leaving.
 *
 * Query keys are inlined (same as useNotifications / useActivity) so this
 * module stays free of React Native imports for unit tests.
 */
export async function invalidateQueriesForPush(
  queryClient: RefreshClient,
  data: Record<string, unknown> | undefined | null,
): Promise<void> {
  const queryKeys: string[][] = [['notifications', 'inbox']];

  if (data?.type === 'RECOMMENDATION_READY') queryKeys.push(['today']);
  // A suggested change of the plan arrives as a coach message that opens Today.
  if (data?.path === '/today') queryKeys.push(['plans', 'proposal']);
  if (data?.type === 'WORKOUT_ANALYSIS_READY') {
    const workoutId = workoutIdFromPushData(data);
    queryKeys.push(workoutId ? ['activity', 'detail', workoutId] : ['activity', 'detail']);
    queryKeys.push(['activity', 'recent']);
  }

  await refreshQueries(queryClient, ...queryKeys);
}
