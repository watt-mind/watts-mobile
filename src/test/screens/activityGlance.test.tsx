import { fireEvent, render, screen } from '@testing-library/react';
import type { ReactNode } from 'react';
import type { LayoutChangeEvent, ViewProps } from 'react-native';
import { expect, it, vi } from 'vitest';

const { workouts, planned } = vi.hoisted(() => ({
  workouts: { data: [] as object[] | undefined, isLoading: false, refetch: vi.fn() },
  planned: {
    data: undefined as object[] | undefined,
    isLoading: false,
    failureReason: new TypeError('Network request failed'),
    refetch: vi.fn(),
  },
}));
vi.mock('react-native', async (original) => {
  const web = await original<typeof import('react-native')>();
  const { useEffect } = await import('react');
  return {
    ...web,
    // Nothing is laid out here, so the strip would wait for its width.
    View: ({ onLayout, ...props }: ViewProps) => {
      useEffect(() => {
        onLayout?.({ nativeEvent: { layout: { width: 300 } } } as LayoutChangeEvent);
      }, [onLayout]);
      return <web.View {...props} />;
    },
    FlatList: ({ renderItem }: { renderItem: (info: { item: number }) => ReactNode }) =>
      renderItem({ item: 0 }),
  };
});
vi.mock('expo-router', () => ({ router: { push: vi.fn() } }));
vi.mock('@/src/components/Skeleton', () => ({ Skeleton: () => null }));
vi.mock('@/src/features/activity/useActivity', () => ({
  useActivityGlanceWorkoutsQuery: () => workouts,
  useActivityGlancePlannedQuery: () => planned,
}));
vi.mock('@/src/features/nutrition/useNutrition', () => ({
  useNutritionGlanceLoggedDaysQuery: () => ({ data: [] }),
}));
vi.mock('@/src/features/profile/useProfile', () => ({
  useAthleteProfileQuery: () => ({ data: undefined }),
}));

import { ActivityGlanceStrip } from '@/src/features/profile/ActivityGlanceStrip';

it('does not count planned workouts that could not be loaded as none', () => {
  render(<ActivityGlanceStrip />);
  expect(screen.getByText(/check your connection/)).toBeTruthy();
  fireEvent.click(screen.getByText('Retry'));
  expect(planned.refetch).toHaveBeenCalled();
  expect(workouts.refetch).not.toHaveBeenCalled();
});
