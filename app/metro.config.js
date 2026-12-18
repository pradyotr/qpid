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

// The website has its own version of some screens (*.web.tsx) and a few screens that the apps don't have.
// expo-router would bundle all of them everywhere. QPID_WEB is set in web/Dockerfile.
config.resolver.blockList = [
  config.resolver.blockList,
  process.env.QPID_WEB ? /[\\/]src[\\/]app[\\/]welcome[\\/]code\.tsx$/ : /[\\/]src[\\/]app[\\/](.*\.web|join|login|terms|privacy|how|\[handle\])\.tsx$/,
].flat();

module.exports = config;
