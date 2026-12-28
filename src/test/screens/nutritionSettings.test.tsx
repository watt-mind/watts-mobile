import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { expect, it, vi } from 'vitest';

import { activateLocale } from '@/src/i18n';

const save = vi.hoisted(() => vi.fn());

vi.mock('@/src/auth/AuthContext', () => ({ useAuth: () => ({ instanceUrl: '' }) }));
vi.mock('@/src/features/subscriptions/gating', () => ({
  canAcquireNativeSubscription: () => false,
}));
vi.mock('@/src/hooks/useTabScrollPadding', () => ({ useTabScrollPadding: () => 0 }));
vi.mock('@/src/components/Spinner', () => ({ Spinner: () => null }));
vi.mock('@/src/features/nutrition/useNutritionSettings', async () => {
  const { useMutation } = await import('@tanstack/react-query');
  return { useSaveNutritionSettings: () => useMutation({ mutationFn: save }) };
});

import { mapNutritionSettingsResponse } from '@/src/features/nutrition/mapNutritionSettings';
import { NutritionSettingsForm } from '@/src/features/nutrition/NutritionSettingsForm';

function show() {
  render(
    <QueryClientProvider client={new QueryClient()}>
      <NutritionSettingsForm initial={mapNutritionSettingsResponse({})} />
    </QueryClientProvider>,
  );
}
const type = (label: string, ...texts: string[]) => {
  for (const value of texts) {
    fireEvent.change(screen.getByLabelText(label), { target: { value } });
  }
};

it('lets a percentage be typed digit by digit', () => {
  show();
  type('Metabolic floor', '', '7', '70');
  expect(screen.getByLabelText<HTMLInputElement>('Metabolic floor').value).toBe('70');
});

it('saves only the numbers that the form shows', async () => {
  save.mockImplementation(async (payload: object) =>
    mapNutritionSettingsResponse({ settings: payload }),
  );
  show();
  type('Sweat rate', '1,2', '1,2,3');
  type('Quick-add volume 3', '2100');
  fireEvent.click(screen.getByText('Save nutrition settings'));
  expect(
    await screen.findByText('Check these fields: Sweat rate, Quick-add volume 3'),
  ).toBeTruthy();
  expect(save).not.toHaveBeenCalled();

  type('Sweat rate', '1,3');
  type('Quick-add volume 3', '1000');
  fireEvent.click(screen.getByText('Save nutrition settings'));
  await waitFor(() => expect(save).toHaveBeenCalledOnce());
  expect(save.mock.calls[0]?.[0]).toMatchObject({
    sweatRate: 1.3,
    quickAddVolumes: [250, 500, 1000],
  });
});

it('does not call a change saved that was made during the save', async () => {
  let finish!: (value: unknown) => void;
  save.mockReturnValueOnce(new Promise((resolve) => (finish = resolve)));
  show();
  type('Sweat rate', '1,2');
  fireEvent.click(screen.getByText('Save nutrition settings'));
  await waitFor(() => expect(save).toHaveBeenCalled());
  type('Sweat rate', '1,5');
  finish(mapNutritionSettingsResponse({ settings: save.mock.lastCall?.[0] }));
  await waitFor(() => expect(screen.queryByText('Saving…')).toBeNull());
  expect(screen.getByText('Unsaved changes')).toBeTruthy();
  expect(screen.queryByText('Nutrition settings saved.')).toBeNull();
});

it('does not call the settings saved while a field was cleared during the save', async () => {
  let finish!: (value: unknown) => void;
  save.mockReturnValueOnce(new Promise((resolve) => (finish = resolve)));
  show();
  type('Sweat rate', '1,2');
  fireEvent.click(screen.getByText('Save nutrition settings'));
  await waitFor(() => expect(save).toHaveBeenCalled());
  type('Sweat rate', '');
  finish(mapNutritionSettingsResponse({ settings: save.mock.lastCall?.[0] }));
  await waitFor(() => expect(screen.queryByText('Saving…')).toBeNull());
  expect(screen.getByLabelText<HTMLInputElement>('Sweat rate').value).toBe('');
  expect(screen.getByText('Unsaved changes')).toBeTruthy();
  expect(screen.queryByText('Nutrition settings saved.')).toBeNull();
});

it('asks for the name and the time of a meal instead of making them up', async () => {
  show();
  type('Meal 1 name', ' ');
  type('Meal 2 time', '');
  fireEvent.click(screen.getByText('Save nutrition settings'));
  expect(await screen.findByText('Check these fields: Meal 1 name, Meal 2 time')).toBeTruthy();
  expect(save).not.toHaveBeenCalled();
  expect(screen.getByLabelText<HTMLInputElement>('Meal 2 time').value).toBe('');
});

it('makes a target adjustment negative without a minus key', async () => {
  save.mockReset();
  save.mockImplementation(async (payload: object) =>
    mapNutritionSettingsResponse({ settings: payload }),
  );
  render(
    <QueryClientProvider client={new QueryClient()}>
      <NutritionSettingsForm
        initial={mapNutritionSettingsResponse({
          settings: { goalProfile: 'GAIN', targetAdjustmentPercent: 5 },
        })}
      />
    </QueryClientProvider>,
  );
  type('Target adjustment', '12');
  fireEvent.click(screen.getByLabelText('Change the sign'));
  expect(screen.getByLabelText<HTMLInputElement>('Target adjustment').value).toBe('-12');
  fireEvent.click(screen.getByText('Save nutrition settings'));
  await waitFor(() => expect(save).toHaveBeenCalledOnce());
  expect(save.mock.calls[0]?.[0]).toMatchObject({ targetAdjustmentPercent: -12 });
});

it('names the BMR range at the field', () => {
  show();
  type('BMR', '6000');
  expect(screen.getByText('Enter a number from 500 to 5000.')).toBeTruthy();
});

it('shows Hungarian meal names and decimal commas, and stores the names as they were', async () => {
  save
    .mockReset()
    .mockImplementation(async (payload: object) =>
      mapNutritionSettingsResponse({ settings: payload }),
    );
  activateLocale('hu', 'hu-HU');
  try {
    const mealPattern = [{ name: 'Breakfast', time: '07:00' }];
    render(
      <QueryClientProvider client={new QueryClient()}>
        <NutritionSettingsForm
          initial={mapNutritionSettingsResponse({ settings: { mealPattern, sweatRate: 0.7 } })}
        />
      </QueryClientProvider>,
    );
    expect(screen.queryByDisplayValue('Breakfast')).toBeNull();
    const sweat = screen.getByLabelText<HTMLInputElement>('Izzadási ráta');
    expect(sweat.value).toBe('0,7');
    fireEvent.change(sweat, { target: { value: '0,9' } });
    expect(sweat.value).toBe('0,9');
    fireEvent.click(screen.getByRole('button', { name: 'Táplálkozási beállítások mentése' }));
    await waitFor(() => expect(save).toHaveBeenCalledOnce());
    expect(save.mock.calls[0]?.[0]).toEqual({ sweatRate: 0.9 });
  } finally {
    activateLocale('en', 'en-US');
  }
});

it('leaves unset values and newer allergies alone, and reports failed recalculation', async () => {
  save.mockReset().mockResolvedValue({ recalculationFailed: true });
  const client = new QueryClient();
  const view = (foodAllergies: string[]) => (
    <QueryClientProvider client={client}>
      <NutritionSettingsForm
        initial={mapNutritionSettingsResponse({
          settings: { bmr: null, sweatRate: null, foodAllergies },
        })}
      />
    </QueryClientProvider>
  );
  const { rerender } = render(view([]));
  type('Quick-add volume 3', '900');
  rerender(view(['PEANUTS']));
  fireEvent.click(screen.getByText('Save nutrition settings'));
  await screen.findByText(/Fueling plans could not be updated/);
  expect(save.mock.calls[0]?.[0]).toEqual({ quickAddVolumes: [250, 500, 900] });
});
it('refuses a new zero sweat rate', async () => {
  save.mockReset();
  show();
  type('Sweat rate', '0');
  fireEvent.click(screen.getByText('Save nutrition settings'));
  expect(await screen.findByText(/Check these fields: Sweat rate/)).toBeTruthy();
  expect(save).not.toHaveBeenCalled();
});
