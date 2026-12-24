import { readFileSync } from 'node:fs';

import { describe, expect, it } from 'vitest';

import { addBackgroundObservers } from '../../../plugins/withHealthKitBackgroundLaunch';

/** The signature as the Expo SDK 57 template has it. */
const APP_DELEGATE = `internal import Expo

class AppDelegate: ExpoAppDelegate {
  public override func application(
    _ application: UIApplication,
    didFinishLaunchingWithOptions launchOptions: [UIApplication.LaunchOptionsKey: Any]? = nil
  ) -> Bool {
    let delegate = ReactNativeDelegate()
    return super.application(application, didFinishLaunchingWithOptions: launchOptions)
  }
}
`;

describe('withHealthKitBackgroundLaunch', () => {
  it('registers the observers first thing at launch, once', () => {
    const changed = addBackgroundObservers(APP_DELEGATE);
    expect(changed.indexOf('setupBackgroundObservers')).toBeGreaterThan(
      changed.indexOf(') -> Bool {'),
    );
    expect(changed.indexOf('setupBackgroundObservers')).toBeLessThan(
      changed.indexOf('let delegate'),
    );
    expect(addBackgroundObservers(changed)).toBe(changed);
  });

  it('stops the build when the launch method has another shape', () => {
    expect(() => addBackgroundObservers('class AppDelegate {}')).toThrow('AppDelegate.swift');
  });

  it('uses names that the library still has', () => {
    const source = readFileSync(
      'node_modules/@kingstinct/react-native-healthkit/ios/BackgroundDeliveryManager.swift',
      'utf8',
    );
    expect(source).toContain('@objc public class BackgroundDeliveryManager: NSObject');
    expect(source).toContain('@objc public static let shared');
    expect(source).toContain('@objc public func setupBackgroundObservers()');
  });
});
