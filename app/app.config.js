// Two apps from one codebase. EXPO_PUBLIC_VARIANT picks which one:
//   lab   (default) the testing app: every feature, plain HTTP allowed, server address can be edited
//   store the published app: approved features only (src/lib/variant.ts), HTTPS only
// Shared settings are in app.json. Only the differences are here.

const variant = process.env.EXPO_PUBLIC_VARIANT || 'lab';
if (variant !== 'lab' && variant !== 'store') {
  throw new Error(`EXPO_PUBLIC_VARIANT must be "lab" or "store", not "${variant}"`);
}
const lab = variant === 'lab';

/** v1.2.3 → 10203. Google Play needs a higher number for every upload, so each release needs a new version. */
function versionCode(version) {
  const m = /^(\d+)\.(\d{1,2})\.(\d{1,2})$/.exec(version);
  const code = m ? Number(m[1]) * 10000 + Number(m[2]) * 100 + Number(m[3]) : 0;
  if (!code) throw new Error(`"${version}" is not a version like 1.2.3 (minor and patch go up to 99)`);
  return code;
}

module.exports = ({ config }) => {
  const id = lab ? 'com.pradyotr.qpid.lab' : 'com.pradyotr.qpid';
  // The release workflow sets QPID_VERSION from the git tag.
  const version = process.env.QPID_VERSION || config.version;
  const server = process.env.EXPO_PUBLIC_API_URL || '';
  if (!lab && !server.startsWith('https://')) {
    throw new Error('A store build needs EXPO_PUBLIC_API_URL, and it must start with https://');
  }

  return {
    ...config,
    name: lab ? 'qpid lab' : 'qpid',
    scheme: lab ? 'qpid-lab' : 'qpid',
    version,
    ios: {
      ...config.ios,
      bundleIdentifier: id,
      infoPlist: {
        ...config.ios.infoPlist,
        ...(lab && {
          NSAppTransportSecurity: { NSAllowsArbitraryLoads: true, NSAllowsLocalNetworking: true },
          NSLocalNetworkUsageDescription: 'qpid talks to your test server on this Wi-Fi network.',
        }),
      },
    },
    android: {
      ...config.android,
      package: id,
      versionCode: versionCode(version),
    },
    plugins: [
      ...config.plugins,
      ['expo-build-properties', { android: { usesCleartextTraffic: lab, useLegacyPackaging: true } }],
    ],
  };
};
