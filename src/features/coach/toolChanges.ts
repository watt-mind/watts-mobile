import type { QueryClient } from '@tanstack/react-query';

import { syncWatchWorkouts } from '@/src/features/watch/watchSync';
import { type Change, dependentKeys } from '@/src/query/dependencies';
import { refreshQueries } from '@/src/query/refreshQueries';

import { chatMessagesQueryKey } from './chatQueryKeys';
import type { StoredChatMessage } from './types';

const writes: Record<string, Change> = {
  log_nutrition_meal: 'fueling',
  log_hydration_intake: 'fueling',
  delete_hydration: 'fueling',
  delete_nutrition_item: 'fueling',
  patch_nutrition_items: 'fueling',
  lock_meal_to_plan: 'fueling',
  create_nutrition_plan: 'fueling',
  swap_planned_meal: 'fueling',
  complete_planned_meal: 'fueling',
  record_wellness_event: 'wellness',
  update_wellness_event: 'wellness',
  delete_wellness_event: 'wellness',
  record_weight: 'weight',
  record_symptom: 'wellness',
  update_wellness: 'weight',
  update_sport_settings: 'thresholds',
  update_zones: 'thresholds',
  update_training_availability: 'availability',
  update_user_profile: 'profile',
  generate_athlete_profile: 'profile',
  create_event: 'race',
  update_event: 'race',
  delete_event: 'race',
  create_goal: 'goal',
  update_goal: 'goal',
  delete_goal: 'goal',
  update_training_week: 'schedule',
  modify_training_plan_structure: 'schedule',
  set_planned_workout_structure: 'schedule',
  patch_planned_workout_structure: 'schedule',
  create_planned_workout: 'schedule',
  update_planned_workout: 'schedule',
  reschedule_planned_workout: 'schedule',
  swap_planned_workouts: 'schedule',
  skip_planned_workout: 'schedule',
  adjust_planned_workout: 'schedule',
  generate_planned_workout_structure: 'schedule',
  publish_planned_workout: 'schedule',
  delete_planned_workout: 'schedule',
  // The same tool can apply a profile threshold or schedule today's session.
  accept_recommendation: 'profile',
  dismiss_recommendation: 'profile',
  create_manual_workout: 'activity',
  update_workout: 'activity',
  update_workout_notes: 'activity',
  update_workout_tags: 'activity',
  delete_workout: 'activity',
  analyze_activity: 'activity',
  sync_data: 'all',
};

function changeFor(name: string): Change | undefined {
  if (Object.hasOwn(writes, name)) return writes[name];
  if (
    /^(get|list|search|find|lookup|analyze|calculate|forecast|resolve|perform|show|export|ticket)_/.test(
      name,
    ) ||
    [
      'create_chart',
      'recommend_workout',
      'remember_memory',
      'forget_memory',
      'update_memory',
      'report_bug',
      'generate_report',
      'save_to_workout_library',
    ].includes(name)
  )
    return;
  return 'all';
}

function results(rows: StoredChatMessage[]) {
  return rows
    .flatMap((row) => row.parts ?? [])
    .filter(
      (part) =>
        (part.type === 'tool-result' ||
          (part.type.startsWith('tool-') &&
            part.state === 'output-available' &&
            part.output !== undefined)) &&
        typeof part.toolCallId === 'string',
    );
}

const seenByClient = new WeakMap<QueryClient, Set<string>>();

export function refreshToolChanges(client: QueryClient, room: string, rows: StoredChatMessage[]) {
  const seen = seenByClient.get(client) ?? new Set<string>();
  seenByClient.set(client, seen);
  const cached = client.getQueryData<StoredChatMessage[]>(chatMessagesQueryKey(room));
  for (const part of results(cached ?? [])) seen.add(room + ':' + part.toolCallId);
  const changes = new Set<Change>();
  for (const part of results(rows)) {
    const id = room + ':' + part.toolCallId;
    if (seen.has(id)) continue;
    seen.add(id);
    const change = changeFor(String(part.toolName ?? part.type.slice(5)));
    if (change) changes.add(change);
  }
  if (!changes.size) return;
  const keys = dependentKeys(...changes);
  if (
    changes.has('thresholds') ||
    keys.some((key) => !key.length || (key[0] === 'plans' && key.length === 1))
  )
    void syncWatchWorkouts();
  void refreshQueries(client, ...keys);
}
