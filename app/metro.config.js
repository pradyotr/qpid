// Default Expo config, plus .wasm as an asset so expo-sqlite also bundles for web
// (used to test routing in a browser). Native builds are unaffected.
const { getDefaultConfig } = require('expo/metro-config');

const config = getDefaultConfig(__dirname);
config.resolver.assetExts.push('wasm');

module.exports = config;
