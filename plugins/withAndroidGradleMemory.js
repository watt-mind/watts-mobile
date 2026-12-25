const JVM_ARGS = 'org.gradle.jvmargs';

/**
 * Gives Gradle 4 GB. With Expo SDK 58 the release build runs out of Java heap
 * in `packageRelease` on the template's 2 GB.
 *
 * @param {import('expo/config').ExpoConfig} config
 * @returns {import('expo/config').ExpoConfig}
 */
function withAndroidGradleMemory(config) {
  const { withGradleProperties } = require('expo/config-plugins');

  return withGradleProperties(config, (cfg) => {
    cfg.modResults = cfg.modResults.filter(
      (item) => item.type !== 'property' || item.key !== JVM_ARGS,
    );
    cfg.modResults.push({
      type: 'property',
      key: JVM_ARGS,
      value: '-Xmx4096m -XX:MaxMetaspaceSize=1024m',
    });
    return cfg;
  });
}

module.exports = withAndroidGradleMemory;
