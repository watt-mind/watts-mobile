import { render, screen } from '@testing-library/react';
import * as ReactNative from 'react-native';
import { afterEach, expect, it, vi } from 'vitest';

import { HeroStatTiles } from '@/src/components/HeroStatTiles';

function withTextSize(fontScale: number) {
  vi.spyOn(ReactNative.Dimensions, 'get').mockReturnValue({
    width: 375,
    height: 667,
    scale: 2,
    fontScale,
  });
  render(<HeroStatTiles stats={[{ label: 'Duration', value: '1h 30m' }]} />);
  return screen.getByText('Duration').parentElement!;
}

afterEach(() => vi.restoreAllMocks());

it.each([
  [1, ''],
  [1.5, '45%'],
  [3, '100%'],
])('gives stat tiles room for their label at text size %s', (fontScale, minWidth) => {
  expect(withTextSize(fontScale).style.minWidth).toBe(minWidth);
});
