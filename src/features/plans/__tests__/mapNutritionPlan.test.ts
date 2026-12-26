import { describe, expect, it } from 'vitest';

import { weekRangeFromOffset } from '@/src/lib/date';
import {
  mapGroceryItems,
  mapNutritionPlanDays,
  matchesMealToWindow,
  mealHasSelection,
  resolveWindowKey,
  weekHasSelectedMeals,
} from '../mapNutritionPlan';

describe('mapNutritionPlanDays', () => {
  it('groups selected meals by day with status counts and windows', () => {
    const days = mapNutritionPlanDays({
      id: 'np1',
      meals: [
        {
          id: 'm1',
          date: '2026-07-22',
          windowType: 'PRE_WORKOUT',
          status: 'DONE',
          mealJson: { title: 'Oats' },
        },
        {
          id: 'm2',
          date: '2026-07-22',
          windowType: 'POST_WORKOUT',
          status: 'PLANNED',
          mealJson: { name: 'Shake' },
        },
        {
          id: 'm3',
          date: '2026-07-23',
          windowType: 'DAILY_BASE',
          status: 'SKIPPED',
        },
      ],
    });
    expect(days).toHaveLength(1);
    expect(days[0]?.doneCount).toBe(1);
    expect(days[0]?.plannedCount).toBe(1);
    expect(days[0]?.meals[0]?.title).toBe('Oats');
    expect(days[0]?.windows.length).toBeGreaterThanOrEqual(2);
    expect(days[0]?.windows.some((w) => w.meal?.title === 'Oats')).toBe(true);
  });

  it('emits every day in range and keeps empty slots from summary windows', () => {
    const days = mapNutritionPlanDays(
      {
        id: 'np1',
        summaryJson: {
          days: [
            {
              date: '2026-07-20',
              fuelingPlan: {
                windows: [
                  {
                    type: 'PRE_WORKOUT',
                    startTime: '2026-07-20T07:00:00.000Z',
                    targetCarbs: 40,
                    targetProtein: 10,
                    targetKcal: 220,
                  },
                  {
                    type: 'DAILY_BASE',
                    slotName: 'Lunch',
                    targetCarbs: 80,
                    targetProtein: 30,
                    targetKcal: 500,
                  },
                ],
              },
            },
          ],
        },
        meals: [
          { id: 'empty', date: '2026-07-20', windowType: 'PRE_WORKOUT', status: 'PLANNED' },
          {
            id: 'real',
            date: '2026-07-22',
            windowType: 'DAILY_BASE',
            status: 'PLANNED',
            mealJson: { title: 'Rice bowl' },
          },
        ],
      },
      { start: '2026-07-20', end: '2026-07-26' },
    );
    expect(days).toHaveLength(7);
    expect(days[0]?.windows).toHaveLength(2);
    const pre = days[0]?.windows.find((w) => w.windowType === 'PRE_WORKOUT');
    expect(pre?.meal).toBeNull();
    expect(pre?.targetCarbs).toBe(40);
    expect(days[0]?.meals).toHaveLength(0);
    expect(days[2]?.meals[0]?.title).toBe('Rice bowl');
    expect(weekHasSelectedMeals(days)).toBe(true);
  });

  it('treats missing mealJson as no selection', () => {
    expect(mealHasSelection({ id: 'x', windowType: 'PRE_WORKOUT' })).toBe(false);
    expect(mealHasSelection({ id: 'y', mealJson: { title: 'Oats' } })).toBe(true);
  });

  it('binds a keyed meal to its own window and not to a sibling of the same type', () => {
    const first = { type: 'PRE_WORKOUT', windowKey: 'PRE_WORKOUT#1' };
    const second = { type: 'PRE_WORKOUT', windowKey: 'PRE_WORKOUT#2' };
    const meal = { id: 'm', windowType: 'PRE_WORKOUT#2' };

    expect(matchesMealToWindow(meal, second)).toBe(true);
    expect(matchesMealToWindow(meal, first)).toBe(false);
  });

  it('binds a legacy bare-type meal to the first window of that type only', () => {
    const legacy = { id: 'm', windowType: 'PRE_WORKOUT' };

    expect(matchesMealToWindow(legacy, { type: 'PRE_WORKOUT', windowKey: 'PRE_WORKOUT#1' })).toBe(
      true,
    );
    expect(matchesMealToWindow(legacy, { type: 'PRE_WORKOUT', windowKey: 'PRE_WORKOUT#2' })).toBe(
      false,
    );
  });

  it('resolves window keys, falling back for payloads without one', () => {
    expect(resolveWindowKey({ type: 'PRE_WORKOUT', windowKey: 'PRE_WORKOUT#2' })).toBe(
      'PRE_WORKOUT#2',
    );
    expect(resolveWindowKey({ type: 'PRE_WORKOUT' })).toBe('PRE_WORKOUT#1');
    expect(resolveWindowKey({ type: 'DAILY_BASE', slotName: 'Breakfast' })).toBe(
      'DAILY_BASE:breakfast',
    );
    expect(resolveWindowKey({ type: 'DAILY_BASE', slotName: '朝食' })).toBe('DAILY_BASE:朝食');
  });

  it('keeps two same-type windows distinct and ordered by clock time', () => {
    const days = mapNutritionPlanDays(
      {
        id: 'np1',
        summaryJson: {
          days: [
            {
              date: '2026-07-20',
              fuelingPlan: {
                windows: [
                  {
                    type: 'PRE_WORKOUT',
                    windowKey: 'PRE_WORKOUT#2',
                    startTime: '2026-07-20T15:00:00.000Z',
                    targetCarbs: 50,
                    targetKcal: 300,
                  },
                  {
                    type: 'DAILY_BASE',
                    windowKey: 'DAILY_BASE:lunch',
                    slotName: 'Lunch',
                    startTime: '2026-07-20T11:00:00.000Z',
                    targetCarbs: 80,
                    targetKcal: 500,
                  },
                  {
                    type: 'PRE_WORKOUT',
                    windowKey: 'PRE_WORKOUT#1',
                    startTime: '2026-07-20T06:00:00.000Z',
                    targetCarbs: 40,
                    targetKcal: 220,
                  },
                ],
              },
            },
          ],
        },
        meals: [
          {
            id: 'evening',
            date: '2026-07-20',
            windowType: 'PRE_WORKOUT#2',
            status: 'PLANNED',
            mealJson: { title: 'Rice cakes' },
          },
        ],
      },
      { start: '2026-07-20', end: '2026-07-20' },
    );

    const windows = days[0]?.windows ?? [];

    // Three windows in, three windows out - the locked meal must not be appended a second time.
    expect(windows).toHaveLength(3);
    expect(windows.map((w) => w.windowKey)).toEqual([
      'PRE_WORKOUT#1',
      'DAILY_BASE:lunch',
      'PRE_WORKOUT#2',
    ]);

    // Only the window the meal was locked to shows it.
    expect(windows[0]?.meal).toBeNull();
    expect(windows[2]?.meal?.title).toBe('Rice cakes');
  });

  it('matches DAILY_BASE slot meals to windows', () => {
    expect(
      matchesMealToWindow(
        { id: 'm', windowType: 'DAILY_BASE:lunch' },
        { type: 'DAILY_BASE', slotName: 'Lunch' },
      ),
    ).toBe(true);
    expect(
      matchesMealToWindow(
        { id: 'm', windowType: 'PRE_WORKOUT' },
        { type: 'DAILY_BASE', slotName: 'Lunch' },
      ),
    ).toBe(false);
  });
});

it.each([
  ['named slots', ['Breakfast', 'Lunch', 'Dinner'], 4],
  ['slots without a name', [undefined, undefined, undefined], 3],
])('shows a meal saved without its slot once: %s', (_case, slots, count) => {
  const windows = slots.map((slotName) => ({ type: 'DAILY_BASE', slotName }));
  const [day] = mapNutritionPlanDays(
    {
      id: 'np1',
      summaryJson: { days: [{ date: '2026-07-20', fuelingPlan: { windows } }] },
      meals: [
        {
          id: 'm',
          date: '2026-07-20',
          windowType: 'DAILY_BASE',
          targetJson: { carbs: 60 },
          mealJson: { title: 'Oats' },
        },
      ],
    },
    { start: '2026-07-20', end: '2026-07-20' },
  );
  expect(day?.meals.map((meal) => meal.id)).toEqual(['m']);
  expect(day?.plannedCarbsTotal).toBe(60);
  expect(day?.windows).toHaveLength(count);
});

describe('meals of a removed session', () => {
  const day = '2026-07-20';
  const range = { start: day, end: day };
  const windowOf = (session: string, startTime: string, ordinal: number) => ({
    type: 'PRE_WORKOUT',
    windowKey: `PRE_WORKOUT#${ordinal}`,
    startTime,
    plannedWorkoutIds: [session],
  });
  const plan = (windows: unknown[], meal: object) => ({
    id: 'np1',
    summaryJson: { days: [{ date: day, fuelingPlan: { windows } }] },
    meals: [
      { id: 'm', date: day, windowType: 'PRE_WORKOUT#1', mealJson: { title: 'Oats' }, ...meal },
    ],
  });
  const evening = windowOf('evening', '2026-07-20T16:00:00.000Z', 1);

  it('stay separate from the window that took over their key', () => {
    const [view] = mapNutritionPlanDays(
      plan([evening], { targetJson: { plannedWorkoutIds: ['morning'] } }),
      range,
    );
    expect(view?.windows).toHaveLength(2);
    expect(view?.windows.find((w) => w.startTime === evening.startTime)?.meal).toBeNull();
    expect(view?.meals.map((meal) => meal.title)).toEqual(['Oats']);
  });

  it('go by the scheduled time when they were saved without a session', () => {
    const morning = windowOf('morning', '2026-07-20T06:00:00.000Z', 1);
    const later = { ...evening, windowKey: 'PRE_WORKOUT#2' };
    const at = (scheduledAt: string) =>
      mapNutritionPlanDays(plan([morning, later], { scheduledAt }), range)[0]?.windows.length;
    expect(at('2026-07-20T06:00:00Z')).toBe(2);
    expect(at('2026-07-20T09:00:00Z')).toBe(3);
  });
});

describe('the training of a day', () => {
  const label = (fuelingPlan?: object) =>
    mapNutritionPlanDays(
      { id: 'np1', summaryJson: { days: [{ date: '2026-07-20', fuelingPlan }] } },
      { start: '2026-07-20', end: '2026-07-20' },
    )[0]?.trainingLabel;

  it('comes from the daily totals or the workout windows', () => {
    expect(
      label({
        windows: [],
        dailyTotals: {
          workoutCalories: [{ title: 'Tempo' }, { title: 'Tempo' }, { title: 'Run' }],
        },
      }),
    ).toBe('Tempo · Run');
    expect(label({ windows: [{ type: 'PRE_WORKOUT', workoutTitle: 'Tempo' }] })).toBe('Tempo');
    expect(label({ windows: [{ type: 'PRE_WORKOUT' }] })).toBe('Workout');
  });

  it('is a rest day only when the fueling plan has no workout', () => {
    expect(label({ windows: [{ type: 'DAILY_BASE', slotName: 'Lunch' }] })).toBe('Rest day');
    expect(label(undefined)).toBeNull();
  });
});

describe('mapGroceryItems', () => {
  it('maps ingredient rows and ignores junk', () => {
    const items = mapGroceryItems({
      items: [
        {
          ingredient: 'Rice',
          quantity: 2,
          unit: 'cups',
          category: 'grains',
          sourceMeals: [{ date: '2026-07-22', title: 'Dinner' }],
        },
        { nope: true },
      ],
    });
    expect(items).toHaveLength(1);
    expect(items[0]?.ingredient).toBe('Rice');
    expect(items[0]?.sourceLabels[0]).toContain('Dinner');
  });
});

describe('weekRangeFromOffset', () => {
  it('returns a 7-day Monday-Sunday span', () => {
    const { start, end } = weekRangeFromOffset(0);
    expect(start).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(end).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    const startDate = new Date(`${start}T12:00:00`);
    const endDate = new Date(`${end}T12:00:00`);
    expect(Math.round((endDate.getTime() - startDate.getTime()) / 86400000)).toBe(6);
  });
});

describe('slots named in another script', () => {
  const slot = (slotName: string, startTime: string) => ({
    type: 'DAILY_BASE',
    slotName,
    startTime,
  });
  const breakfast = slot('朝食', '2026-07-20T07:00:00.000Z');
  const lunch = slot('昼食', '2026-07-20T12:00:00.000Z');

  // The same names and keys as in the server's `shared/window-keys.test.ts`.
  it.each([
    ['Kisétkezés', 'kis-tkez-s'],
    ['Snack 1', 'snack-1'],
    ['朝食 1', '朝食-1'],
    ['朝食１', '朝食1'],
    ['朝食☕️', '朝食'],
    ['Завтрак 1', 'завтрак-1'],
    ['!!!', 'slot'],
    ['☕️', 'slot'],
  ])('gives %s the key %s', (slotName, key) => {
    expect(resolveWindowKey({ type: 'DAILY_BASE', slotName })).toBe(`DAILY_BASE:${key}`);
  });

  it('shows a meal saved under the former key once, in its slot', () => {
    const [day] = mapNutritionPlanDays(
      {
        meals: [
          {
            id: 'm',
            date: '2026-07-20',
            windowType: 'DAILY_BASE:slot',
            scheduledAt: '2026-07-20T12:00:00.000Z',
            mealJson: { title: 'Oats' },
          },
        ],
        summaryJson: {
          days: [{ date: '2026-07-20', fuelingPlan: { windows: [breakfast, lunch] } }],
        },
      } as never,
      { start: '2026-07-20', end: '2026-07-20' },
    );
    expect(day!.windows.map((w) => [w.slotName, w.meal?.title])).toEqual([
      ['朝食', undefined],
      ['昼食', 'Oats'],
    ]);
  });

  it('finds that meal after its slot moved, unless another slot shared the key', () => {
    const meal = {
      id: 'm',
      windowType: 'DAILY_BASE:slot',
      scheduledAt: '2026-07-20T06:00:00.000Z',
    };
    expect(matchesMealToWindow(meal, breakfast, [breakfast])).toBe(true);
    expect(matchesMealToWindow(meal, breakfast, [breakfast, lunch])).toBe(false);
  });
});

it('shows meal times in the timezone of the plan', () => {
  const plan = {
    id: 'np1',
    meals: [
      {
        id: 'm1',
        date: '2026-07-22',
        windowType: 'DAILY_BASE',
        status: 'PLANNED',
        scheduledAt: '2026-07-22T10:00:00.000Z',
        mealJson: { title: 'Lunch' },
      },
    ],
  };
  const [day] = mapNutritionPlanDays(plan, undefined, 'Europe/Budapest');
  expect(day!.meals[0]!.scheduledLabel).toMatch(/^12:00\sPM$/);
});
