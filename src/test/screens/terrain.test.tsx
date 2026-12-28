import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

const drawn = vi.hoisted(() => ({ Rect: 0, Line: 0, Polyline: 0, Text: 0 }));
vi.mock('react-native-svg', () => {
  const shape = (kind: keyof typeof drawn) => () => {
    drawn[kind] += 1;
    return null;
  };
  return {
    default: ({ children }: { children: React.ReactNode }) => children,
    Line: shape('Line'),
    Polyline: shape('Polyline'),
    Rect: shape('Rect'),
    Text: shape('Text'),
  };
});
vi.mock('react-native', async (original) => {
  const web = await original<typeof import('react-native')>();
  const { useEffect } = await import('react');
  // Nothing has a size in the test DOM.
  const View = ({ onLayout, ...props }: import('react-native').ViewProps) => {
    // eslint-disable-next-line react-hooks/exhaustive-deps
    useEffect(() => void onLayout?.({ nativeEvent: { layout: { width: 390 } } } as never), []);
    return <web.View {...props} />;
  };
  return { ...web, View };
});
vi.mock('@/src/features/profile/useProfile', () => ({
  // A new object every time, as a query hook can return.
  useAthleteProfileQuery: () => ({ data: { distanceUnits: 'Kilometers' } }),
}));

import { ActivityTerrainAnalysis } from '@/src/features/activity/ActivityTerrainAnalysis';
import type { ActivityTerrainPoint } from '@/src/features/activity/chartTypes';
import { mapActivityStreamCharts } from '@/src/features/activity/mapCharts';

/** Two climbs of 2 km at 6%, each with a descent after it. */
const points: ActivityTerrainPoint[] = Array.from({ length: 61 }, (_, index) => {
  const step = index % 30;
  return {
    sourceIndex: index,
    timeSec: index * 10,
    distanceM: index * 100,
    altitudeM: 100 + (step <= 20 ? step * 6 : 120 - (step - 20) * 12),
    gradePct: null,
    watts: 220,
    heartrate: 150,
    cadence: 78,
    tempC: 20,
  };
});

describe('terrain chart', () => {
  it('draws only the markers whose selection changed when a climb is tapped', () => {
    render(<ActivityTerrainAnalysis terrain={{ points }} />);
    expect(drawn.Rect).toBeGreaterThan(300);

    const redrawnBy = (press: () => void) => {
      Object.assign(drawn, { Rect: 0, Line: 0, Polyline: 0, Text: 0 });
      press();
      return { ...drawn };
    };
    const first = redrawnBy(() => fireEvent.click(screen.getByText('Climb 1')));
    expect(screen.getByText(/^Starts at/)).toBeTruthy();
    expect(first).toEqual({ Rect: 0, Polyline: 0, Line: 1, Text: 1 });

    const second = redrawnBy(() => fireEvent.click(screen.getByText('Climb 2')));
    expect(second).toEqual({ Rect: 0, Polyline: 0, Line: 2, Text: 2 });
  });
});

it.each([
  ['TrailRun', 78, '156 spm'],
  ['Walk', 78, '156 spm'],
  ['Ride', 78, '78 rpm'],
  ['Run', 156, '156 spm'],
  ['MultiSport', 78, '78 rpm'],
  ['Rowing', 38, '38 strokes/min'],
] as const)('shows climbing cadence for %s with samples of %i', (type, value, expected) => {
  const terrain = mapActivityStreamCharts({
    time: points.map((p) => p.timeSec),
    distance: points.map((p) => p.distanceM),
    altitude: points.map((p) => p.altitudeM),
    cadence: points.map(() => value),
  })!.terrain;
  render(<ActivityTerrainAnalysis terrain={terrain} type={type} />);
  expect(screen.getAllByText(new RegExp(expected + '$')).length).toBe(2);
});
it('uses moving samples outside a climb to tell one foot from two', () => {
  const terrain = mapActivityStreamCharts({
    time: points.map((p) => p.timeSec),
    distance: points.map((p) => p.distanceM),
    altitude: points.map((p) => p.altitudeM),
    cadence: points.map((_, i) => (i < 29 ? 78 : 160)),
  })!.terrain;
  render(<ActivityTerrainAnalysis terrain={terrain} type="Run" />);
  expect(screen.getByText(/78 spm$/)).toBeTruthy();
});
