/**
 * Registers the HealthKit observers of @kingstinct/react-native-healthkit when iOS starts the
 * app, which Apple requires for waking a closed app when new health data arrives. The library's
 * own plugin (14.0.2) doesn't add this call.
 *
 * The class is looked up by name: its module is built with C++ interoperability, so the app
 * target can't import it. Nothing happens until Health Sync has stored its data types.
 *
 * @param {import('expo/config').ExpoConfig} config
 * @returns {import('expo/config').ExpoConfig}
 */
function withHealthKitBackgroundLaunch(config) {
  const { withAppDelegate } = require('expo/config-plugins');

  return withAppDelegate(config, (cfg) => {
    cfg.modResults.contents = addBackgroundObservers(cfg.modResults.contents);
    return cfg;
  });
}

const SETUP = `    // HealthKit background delivery (plugins/withHealthKitBackgroundLaunch.js)
    if let healthObservers = NSClassFromString("ReactNativeHealthkit.BackgroundDeliveryManager") {
      let shared = (healthObservers as AnyObject).perform(NSSelectorFromString("shared"))?.takeUnretainedValue()
      _ = shared?.perform(NSSelectorFromString("setupBackgroundObservers"))
    }

`;

/** @param {string} contents AppDelegate.swift */
function addBackgroundObservers(contents) {
  if (contents.includes('BackgroundDeliveryManager')) return contents;
  const start = /didFinishLaunchingWithOptions launchOptions:[^{]*\{\n/;
  if (!start.test(contents)) {
    throw new Error(
      'withHealthKitBackgroundLaunch: didFinishLaunchingWithOptions not found in AppDelegate.swift',
    );
  }
  return contents.replace(start, (match) => match + SETUP);
}

module.exports = withHealthKitBackgroundLaunch;
module.exports.addBackgroundObservers = addBackgroundObservers;
