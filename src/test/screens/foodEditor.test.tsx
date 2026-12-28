import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { expect, vi, it } from 'vitest';
import { useState } from 'react';
const mutateAsync = vi.hoisted(() => vi.fn());
vi.mock('@/src/features/nutrition/useNutrition', async () => {
  const { useMutation } = await import('@tanstack/react-query');
  return { usePatchNutritionItem: () => useMutation({ mutationFn: mutateAsync }) };
});
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
vi.mock('@/src/components/BottomSheet', () => ({
  BottomSheet: ({ children, visible }: { children: React.ReactNode; visible: boolean }) =>
    visible ? children : null,
}));
vi.mock('@/src/components/Spinner', () => ({ Spinner: () => null }));
import { EditNutritionItemSheet } from '@/src/features/nutrition/EditNutritionItemSheet';
import { mapLoggedItem } from '@/src/features/nutrition/mapNutrition';
function Host() {
  const [editing, setEditing] = useState<string | null>('A');
  return (
    <>
      <button onClick={() => setEditing('B')}>open B</button>
      <EditNutritionItemSheet
        visible={!!editing}
        item={editing ? mapLoggedItem({ id: editing, name: editing, calories: 90 }, 'lunch') : null}
        nutritionId="n"
        date="2026-12-28"
        onClose={() => setEditing(null)}
      />
    </>
  );
}
it('cancel pending then edit B', async () => {
  let finish!: () => void;
  mutateAsync.mockReturnValueOnce(new Promise<void>((r) => (finish = r)));
  render(
    <QueryClientProvider client={new QueryClient()}>
      <Host />
    </QueryClientProvider>,
  );
  fireEvent.click(screen.getByTestId('nutrition-edit-save'));
  await waitFor(() => expect(mutateAsync).toHaveBeenCalled());
  fireEvent.click(screen.getByText('Cancel'));
  fireEvent.click(screen.getByText('open B'));
  fireEvent.change(screen.getByTestId('nutrition-edit-name'), {
    target: { value: 'B changed while A saving' },
  });
  finish();
  await act(async () => {
    await mutateAsync.mock.results[0]!.value;
  });
  expect(screen.getByTestId<HTMLInputElement>('nutrition-edit-name').value).toBe(
    'B changed while A saving',
  );
});
