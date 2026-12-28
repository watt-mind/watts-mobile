import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { ApiError } from '@/src/api/errors';

const SERVER_ERROR = 'Server error (503) — try again shortly';

const api = vi.hoisted(() => ({
  estimatePhotoNutrition: vi.fn(),
  logNutritionItem: vi.fn(),
}));
const launchCameraAsync = vi.hoisted(() => vi.fn());
const saveToLibrary = vi.hoisted(() => vi.fn());
const photoSettings = vi.hoisted(() => ({ sourceMode: 'camera', saveToLibrary: false }));
const Nothing = vi.hoisted(() => () => null);

vi.mock('react-native-reanimated', async () => {
  const { View } = await import('react-native');
  return {
    default: { View },
    useAnimatedStyle: () => ({}),
    useSharedValue: (value: unknown) => ({ value }),
    withDelay: vi.fn(),
    withTiming: vi.fn(),
  };
});
vi.mock('expo-image-picker', () => ({
  getCameraPermissionsAsync: vi.fn(),
  requestCameraPermissionsAsync: vi.fn(),
  launchCameraAsync,
}));
vi.mock('@/src/features/nutrition/api', () => api);
vi.mock('@/src/features/nutrition/useNutrition', () => ({
  useTodayNutritionQuery: () => ({ data: undefined, refetch: async () => undefined }),
}));
vi.mock('@/src/features/profile/useProfile', () => ({
  useAthleteProfileQuery: () => ({ data: undefined }),
}));
vi.mock('@/src/features/nutrition/useLogNutritionItem', async () => {
  const { useMutation } = await import('@tanstack/react-query');
  return { useLogNutritionItem: () => useMutation({ mutationFn: api.logNutritionItem }) };
});
vi.mock('@/src/features/nutrition/useNutritionSettings', () => ({
  useNutritionSettingsQuery: () => ({ data: undefined }),
}));
vi.mock('@/src/features/nutrition/BarcodeScannerModal', () => ({ BarcodeScannerModal: Nothing }));
vi.mock('@/src/features/nutrition/PortionCalculatorModal', () => ({
  PortionCalculatorModal: Nothing,
}));
vi.mock('@/src/features/nutrition/NutritionTargetsCard', () => ({
  NutritionTargetsCard: Nothing,
}));
vi.mock('expo-router/react-navigation', () => ({ usePreventRemove: vi.fn() }));
vi.mock('@/src/components/Spinner', () => ({ Spinner: Nothing }));
vi.mock('@/src/features/nutrition/mediaLibraryPort', () => ({
  deviceMediaLibraryPort: {},
  mediaLibraryAvailable: false,
}));
vi.mock('@/src/features/nutrition/saveMealPhotoToLibrary', () => ({
  saveMealPhotoToLibrary: saveToLibrary,
  resolveSaveToLibraryFeedback: () => ({ notice: null, disableSetting: false }),
}));
vi.mock('@/src/features/nutrition/usePhotoMealSettings', () => ({
  usePhotoMealSettings: () => photoSettings,
}));
vi.mock('@/src/features/nutrition/photoMealSettings', () => ({
  loadPhotoMealSettings: async () => ({ sourceMode: 'camera', saveToLibrary: false }),
  setSavePhotoToLibrary: vi.fn(),
}));
vi.mock('@/src/lib/permissionAccess', () => ({
  requestAccess: async () => true,
  CAMERA_BLOCKED: {},
  PHOTOS_BLOCKED: {},
}));

import { LogMealSheet } from '@/src/features/nutrition/LogMealSheet';

const estimate = { name: 'Porridge', calories: 320, protein: 12, carbs: 50, fat: 8 };

function show(props: Partial<Parameters<typeof LogMealSheet>[0]> = {}) {
  const onClose = vi.fn();
  render(
    <QueryClientProvider client={new QueryClient()}>
      <LogMealSheet visible onClose={onClose} {...props} />
    </QueryClientProvider>,
  );
  return onClose;
}

beforeEach(() => {
  launchCameraAsync.mockResolvedValue({
    canceled: false,
    assets: [{ uri: 'file:///meal.jpg', base64: 'abc', mimeType: 'image/jpeg' }],
  });
});

describe('a photo whose analysis fails', () => {
  async function analyzeAgain() {
    await screen.findByText(SERVER_ERROR);
    expect(screen.getByLabelText('Captured meal photo')).toBeTruthy();
    api.estimatePhotoNutrition.mockResolvedValueOnce(estimate);
    fireEvent.click(screen.getByText('Try again'));
    expect(await screen.findByDisplayValue('Porridge')).toBeTruthy();
    expect(launchCameraAsync).toHaveBeenCalledOnce();
    expect(api.estimatePhotoNutrition).toHaveBeenLastCalledWith(
      'abc',
      'image/jpeg',
      expect.anything(),
    );
  }

  it('stays on the photo screen and can be analyzed again', async () => {
    api.estimatePhotoNutrition.mockRejectedValueOnce(new ApiError('', 503));
    show({ presentation: 'screen', autoOpenPicker: true });
    await analyzeAgain();
  });

  it('stays in the log sheet, with the error on its tab', async () => {
    api.estimatePhotoNutrition.mockRejectedValueOnce(new ApiError('', 503));
    show();
    await act(async () => new Promise((resolve) => setTimeout(resolve, 10)));
    fireEvent.click(screen.getByText('Photo Log'));
    fireEvent.click(screen.getByText('Choose Photo Source'));
    await analyzeAgain();
  });
});

it('does not show a failed photo as the photo of another meal', async () => {
  api.estimatePhotoNutrition.mockRejectedValueOnce(new ApiError('', 503));
  api.logNutritionItem.mockResolvedValueOnce({});
  show();
  await act(async () => new Promise((resolve) => setTimeout(resolve, 10)));
  fireEvent.click(screen.getByText('Photo Log'));
  fireEvent.click(screen.getByText('Choose Photo Source'));
  await screen.findByText(SERVER_ERROR);
  fireEvent.click(screen.getByText('Quick Log'));
  fireEvent.change(screen.getByPlaceholderText(/Greek yogurt/), { target: { value: 'Rice bowl' } });
  fireEvent.click(screen.getByText(/^Save Meal for/));
  expect(await screen.findByText(/^Rice bowl is now part of/)).toBeTruthy();
  expect(screen.queryByLabelText(/^Logged meal photo/)).toBeNull();
});

describe('saving a meal', () => {
  it('sends it once, stays open while it waits, and keeps it on a failure', async () => {
    let fail!: (reason: unknown) => void;
    api.logNutritionItem.mockReturnValue(new Promise((_resolve, reject) => (fail = reject)));
    const onClose = show();
    await act(async () => new Promise((resolve) => setTimeout(resolve, 10)));
    fireEvent.change(screen.getByPlaceholderText(/Greek yogurt/), {
      target: { value: 'Rice bowl' },
    });
    const save = screen.getByText(/^Save Meal for/);
    fireEvent.click(save);
    fireEvent.click(save);
    fireEvent.click(screen.getByText('Cancel'));
    await waitFor(() => expect(api.logNutritionItem).toHaveBeenCalledOnce());
    expect(onClose).not.toHaveBeenCalled();

    await act(async () => fail(new ApiError('', 503)));
    expect(await screen.findByText(SERVER_ERROR)).toBeTruthy();
    expect(screen.getByDisplayValue('Rice bowl')).toBeTruthy();
    fireEvent.click(screen.getByText('Cancel'));
    expect(onClose).toHaveBeenCalledOnce();
  });

  it('takes no changes while it waits, as the form is cleared afterwards', async () => {
    let finish!: (value: unknown) => void;
    api.logNutritionItem.mockReturnValue(new Promise((resolve) => (finish = resolve)));
    show();
    await act(async () => new Promise((resolve) => setTimeout(resolve, 10)));
    const name = screen.getByPlaceholderText<HTMLInputElement>(/Greek yogurt/);
    fireEvent.change(name, { target: { value: 'Apple' } });
    fireEvent.click(screen.getByText(/^Save Meal for/));
    await waitFor(() => expect(name.readOnly).toBe(true));
    fireEvent.click(screen.getByText('Search Food'));
    expect(screen.getByDisplayValue('Apple')).toBeTruthy();
    await act(async () => finish({}));
    expect(await screen.findByText(/^Apple is now part of/)).toBeTruthy();
  });

  it('is offered only where the meal is visible', async () => {
    show();
    await act(async () => new Promise((resolve) => setTimeout(resolve, 10)));
    fireEvent.change(screen.getByPlaceholderText(/Greek yogurt/), { target: { value: 'Banana' } });
    fireEvent.click(screen.getByText('Search Food'));
    expect(screen.queryByText(/^Save Meal for/)).toBeNull();
    fireEvent.click(screen.getByText('Quick Log'));
    expect(screen.getByText(/^Save Meal for/)).toBeTruthy();
  });

  it('confirms the day it was saved for, also after midnight', async () => {
    vi.useFakeTimers({ toFake: ['Date', 'setInterval', 'clearInterval'] });
    vi.setSystemTime(new Date(2026, 11, 24, 23, 59, 50));
    let finish!: (value: unknown) => void;
    api.logNutritionItem.mockReturnValue(new Promise((resolve) => (finish = resolve)));
    show();
    await act(async () => new Promise((resolve) => setTimeout(resolve, 10)));
    fireEvent.change(screen.getByPlaceholderText(/Greek yogurt/), { target: { value: 'Apple' } });
    fireEvent.click(screen.getByText(/^Save Meal for/));
    await act(async () => vi.advanceTimersByTime(60_000));
    await act(async () => finish({}));
    expect(await screen.findByText('Apple is now part of yesterday.')).toBeTruthy();
    vi.useRealTimers();
  });
});

it.each(['camera', 'library'])('drops a photo when the meal is canceled: %s', async (waitsFor) => {
  photoSettings.saveToLibrary = true;
  let goOn!: () => void;
  const waiting = new Promise<void>((resolve) => (goOn = resolve));
  if (waitsFor === 'library') saveToLibrary.mockReturnValueOnce(waiting);
  else {
    const photo = await launchCameraAsync();
    launchCameraAsync.mockClear();
    launchCameraAsync.mockReturnValueOnce(waiting.then(() => photo));
  }
  show();
  await act(async () => new Promise((resolve) => setTimeout(resolve, 10)));
  fireEvent.click(screen.getByText('Photo Log'));
  fireEvent.click(screen.getByText('Choose Photo Source'));
  await waitFor(() =>
    expect(waitsFor === 'library' ? saveToLibrary : launchCameraAsync).toHaveBeenCalledOnce(),
  );
  fireEvent.click(screen.getByText('Cancel'));
  fireEvent.change(screen.getByPlaceholderText(/Greek yogurt/), { target: { value: 'Apple' } });
  await act(async () => goOn());
  await act(async () => new Promise((resolve) => setTimeout(resolve, 10)));
  expect(api.estimatePhotoNutrition).not.toHaveBeenCalled();
  expect(screen.getByDisplayValue('Apple')).toBeTruthy();
  photoSettings.saveToLibrary = false;
});

describe('a photo that is still being saved to the library', () => {
  let saved!: (outcome: unknown) => void;
  const wait = () => act(async () => new Promise((resolve) => setTimeout(resolve, 10)));
  beforeEach(() => {
    photoSettings.saveToLibrary = true;
    saveToLibrary.mockReset();
    api.estimatePhotoNutrition.mockReset().mockResolvedValue(estimate);
    saveToLibrary.mockImplementation(() => new Promise((resolve) => (saved = resolve)));
    return () => {
      photoSettings.saveToLibrary = false;
    };
  });
  const enterApple = () => {
    const name = screen.getByPlaceholderText(/Greek yogurt/);
    fireEvent.change(name, { target: { value: 'Apple' } });
  };
  const choosePhoto = async () => {
    show();
    await wait();
    fireEvent.click(screen.getByText('Photo Log'));
    fireEvent.click(screen.getByText('Choose Photo Source'));
    await waitFor(() => expect(saveToLibrary).toHaveBeenCalledOnce());
  };
  const retake = async () => {
    await choosePhoto();
    await act(async () => saved('saved'));
    await screen.findByDisplayValue('Porridge');
    fireEvent.click(screen.getByText('Retake or change photo'));
    await waitFor(() => expect(saveToLibrary).toHaveBeenCalledTimes(2));
  };

  it('is dropped by a change to another way of logging', async () => {
    await choosePhoto();
    fireEvent.click(screen.getByText('Quick Log'));
    enterApple();
    await act(async () => saved('saved'));
    await wait();
    expect(api.estimatePhotoNutrition).not.toHaveBeenCalled();
    expect(screen.getByDisplayValue('Apple')).toBeTruthy();
  });

  it('is dropped with the estimate that it was to replace', async () => {
    await retake();
    fireEvent.click(screen.getByText('Clear estimate'));
    // Without another tap on a tab, which would drop the photo too.
    await act(async () => saved('saved'));
    await wait();
    expect(api.estimatePhotoNutrition).toHaveBeenCalledOnce();
    fireEvent.click(screen.getByText('Quick Log'));
    enterApple();
    expect(screen.getByDisplayValue('Apple')).toBeTruthy();
  });

  it('does not replace a meal that is being saved', async () => {
    await retake();
    let fail!: (reason: unknown) => void;
    api.logNutritionItem.mockReturnValueOnce(new Promise((_resolve, reject) => (fail = reject)));
    fireEvent.click(screen.getByText(/^Save Meal for/));
    await act(async () => saved('saved'));
    await act(async () => fail(new ApiError('', 503)));
    expect(await screen.findByText(SERVER_ERROR)).toBeTruthy();
    expect(api.estimatePhotoNutrition).toHaveBeenCalledOnce();
    expect(screen.getByDisplayValue('Porridge')).toBeTruthy();
  });
});
