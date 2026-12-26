import { expect, it, vi } from 'vitest';

const apiFetch = vi.hoisted(() => vi.fn());
vi.mock('@/src/api/client', () => ({ apiFetch }));

import { fetchNutritionPlan } from '../api';

it('has no plan when the server answers without a body', async () => {
  apiFetch.mockResolvedValue(new Response(null, { status: 204 }));
  await expect(fetchNutritionPlan('2026-12-21', '2026-12-27')).resolves.toBeNull();
});

it('reads a plan', async () => {
  apiFetch.mockResolvedValue(new Response(JSON.stringify({ id: 'np1' })));
  await expect(fetchNutritionPlan('2026-12-21', '2026-12-27')).resolves.toEqual({ id: 'np1' });
});
