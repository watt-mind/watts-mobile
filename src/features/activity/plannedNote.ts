import type { PlannedListItemApi } from './types';

export function isPlannedNote(item: Pick<PlannedListItemApi, 'type' | 'category' | 'isNote'>) {
  // Older servers only send the calendar fields.
  return item.isNote ?? (item.type === 'Note' || item.category === 'Note');
}
