/**
 * `react-native-web` with the platform of the app that ships. Its own
 * `Platform.OS` is `web`, so tests would only run the browser branches.
 */
export * from 'react-native-web';

const OS = process.env.TEST_PLATFORM;
if (OS !== 'ios' && OS !== 'android') {
  throw new Error(`TEST_PLATFORM must be ios or android, got ${OS}`);
}

type PlatformChoices<T> = { ios?: T; android?: T; native?: T; default?: T };

export const Platform = {
  OS,
  Version: OS === 'android' ? 36 : '26.0',
  isTesting: true,
  isPad: false,
  isTV: false,
  select: <T>(choices: PlatformChoices<T>): T | undefined =>
    choices[OS] ?? choices.native ?? choices.default,
} as const;
