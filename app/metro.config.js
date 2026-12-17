// Default Expo config, plus .wasm as an asset so expo-sqlite also bundles for web
// (used to test routing in a browser). Native builds are unaffected.
const { getDefaultConfig } = require('expo/metro-config');

const config = getDefaultConfig(__dirname);
config.resolver.assetExts.push('wasm');

// expo-router bundles every file in src/app. Leave the screens of unapproved features
// out of the published app, so that no link can open them. See src/lib/variant.ts.
if (process.env.EXPO_PUBLIC_VARIANT === 'store') {
  config.resolver.blockList = [config.resolver.blockList, /[\\/]src[\\/]app[\\/](shore\.tsx|bottle[\\/].*)$/].flat();
}

module.exports = config;
