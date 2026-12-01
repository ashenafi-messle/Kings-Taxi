const { withGradleProperties } = require('@expo/config-plugins');

/**
 * Configures Android ABI architectures in gradle.properties so release APKs
 * target only the intended CPU architecture(s) instead of bundling all 4 ABIs.
 *
 * - Default (AAB / multi-ARM): armeabi-v7a,arm64-v8a
 * - Single-ABI APK profiles set EXPO_ANDROID_ARCHS=arm64-v8a (or armeabi-v7a)
 */
module.exports = function withAbiOptimization(config) {
  return withGradleProperties(config, (modConfig) => {
    const targetArchs =
      (process.env.EXPO_ANDROID_ARCHS && process.env.EXPO_ANDROID_ARCHS.trim()) ||
      'armeabi-v7a,arm64-v8a';

    const existingIndex = modConfig.modResults.findIndex(
      (item) => item.type === 'property' && item.key === 'reactNativeArchitectures'
    );

    if (existingIndex >= 0) {
      modConfig.modResults[existingIndex].value = targetArchs;
    } else {
      modConfig.modResults.push({
        type: 'property',
        key: 'reactNativeArchitectures',
        value: targetArchs,
      });
    }

    return modConfig;
  });
};
