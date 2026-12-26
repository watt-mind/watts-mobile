import path from 'node:path';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  define: {
    __DEV__: true,
  },
  test: {
    environment: 'node',
    // The first test of a file also loads its modules, which took over 5 s on a busy CI runner.
    testTimeout: 20_000,
    hookTimeout: 20_000,
    // Deterministic local calendar for every run: without a pinned zone every
    // local-date assertion silently depends on the developer's machine and
    // passes on a UTC CI runner while failing in Auckland. `TZ=<zone> vitest
    // run` (see the `test:tz` script) overrides it, and individual tests pin
    // their own zone via `withTimeZone` from `src/test/timezone.ts`.
    env: { TZ: process.env.TZ || 'UTC' },
    // The whole suite runs once per platform that ships. Screen tests render in a DOM.
    projects: ['ios', 'android'].flatMap((platform) => [
      {
        extends: true,
        test: { name: platform, env: { TEST_PLATFORM: platform }, include: ['src/**/*.test.ts'] },
      },
      {
        extends: true,
        test: {
          name: `${platform}-screens`,
          env: { TEST_PLATFORM: platform },
          include: ['src/**/*.test.tsx'],
          environment: 'happy-dom',
          setupFiles: ['src/test/screens/setup.tsx'],
        },
      },
    ]),
  },
  resolve: {
    alias: {
      '@/src/i18n/device': path.resolve(__dirname, 'src/test/mocks/i18n-device.ts'),
      '@/src/features/watch/native': path.resolve(__dirname, 'src/test/mocks/watch-native.ts'),
      'react-native': path.resolve(__dirname, 'src/test/mocks/react-native.ts'),
      'expo-constants': path.resolve(__dirname, 'src/test/mocks/expo-constants.ts'),
      '@react-native-async-storage/async-storage': path.resolve(
        __dirname,
        'src/test/mocks/async-storage.ts',
      ),
      '@': path.resolve(__dirname, '.'),
    },
  },
});
