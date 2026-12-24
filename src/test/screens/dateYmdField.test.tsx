import { fireEvent, render, screen } from '@testing-library/react';
import { Platform } from 'react-native';
import { describe, expect, it, vi } from 'vitest';

vi.mock('@expo/ui/community/datetime-picker', async () => {
  const { View } = await import('react-native');
  return { DateTimePicker: () => <View testID="calendar" /> };
});
vi.mock('react-native', async (original) => {
  const web = await original<typeof import('react-native')>();
  return {
    ...web,
    ScrollView: ({ children }: { children: React.ReactNode }) => (
      <web.View testID="scroll">{children}</web.View>
    ),
  };
});

import { DateYmdField } from '@/src/components/DateYmdField';

describe.runIf(Platform.OS === 'ios')('date sheet', () => {
  it('scrolls the calendar and keeps Done below it', () => {
    const onChange = vi.fn();
    render(<DateYmdField value="2030-05-04" onChange={onChange} testID="target" />);
    fireEvent.click(screen.getByTestId('target'));
    const scroll = screen.getByTestId('scroll');
    expect(scroll.contains(screen.getByTestId('calendar'))).toBe(true);
    expect(scroll.contains(screen.getByTestId('target-done'))).toBe(false);
    fireEvent.click(screen.getByTestId('target-done'));
    expect(onChange).toHaveBeenCalledWith('2030-05-04');
  });
});
