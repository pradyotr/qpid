// Entry point. Lab builds have no console to read, so any JS
// error is shown on screen in an alert before the app can fail silently.
// The handler is set with require(), not import, so that it runs before the app's code loads.
const { Alert } = require('react-native');

const previous = global.ErrorUtils && global.ErrorUtils.getGlobalHandler();
// The published app leaves errors to the system. EXPO_PUBLIC_VARIANT: see src/lib/variant.ts.
if (process.env.EXPO_PUBLIC_VARIANT !== 'store' && global.ErrorUtils) {
  global.ErrorUtils.setGlobalHandler((error, isFatal) => {
    try {
      const message = String((error && error.message) || error);
      const stack = String((error && error.stack) || '').slice(0, 1500);
      Alert.alert(isFatal ? 'qpid hit a fatal error' : 'qpid hit an error', `${message}\n\n${stack}`);
    } catch {
      // Showing the error must never throw.
    }
    // A fatal error would close the app in a release build. Keep it open so the alert stays readable.
    if (!isFatal && previous) previous(error, isFatal);
  });
}

require('expo-router/entry');
