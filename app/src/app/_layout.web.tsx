// The website. It has fewer screens than the app for now: the front page, the shore and the bottles.
// metro.config.js leaves the other screens out.
import { useEffect } from 'react';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { Stack } from 'expo-router';
import { useFonts } from 'expo-font';
import { Caveat_400Regular, Caveat_700Bold } from '@expo-google-fonts/caveat';
import { Nunito_400Regular, Nunito_600SemiBold, Nunito_800ExtraBold } from '@expo-google-fonts/nunito';
import { Toasts } from '../components/Notices';
import { AlertHost } from '../lib/alert';
import { goLive } from '../lib/live';
import { SessionProvider, useSession } from '../lib/session';
import { colors } from '../theme';

export const unstable_settings = { anchor: 'welcome/index' };

export default function RootLayout() {
  return (
    <GestureHandlerRootView style={{ flex: 1, backgroundColor: colors.cream }}>
      <SessionProvider>
        <Navigator />
        <AlertHost />
      </SessionProvider>
    </GestureHandlerRootView>
  );
}

function Navigator() {
  const { session } = useSession();
  const [fontsLoaded, fontError] = useFonts({ Caveat_400Regular, Caveat_700Bold, Nunito_400Regular, Nunito_600SemiBold, Nunito_800ExtraBold });
  const signedIn = session.status === 'in';

  useEffect(() => (signedIn ? goLive() : undefined), [signedIn]);

  if ((!fontsLoaded && !fontError) || session.status === 'loading') return null;
  return (
    <>
      <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: colors.cream }, title: 'qpid' }}>
        <Stack.Protected guard={signedIn}>
          <Stack.Screen name="index" />
          <Stack.Screen name="shore" />
          <Stack.Screen name="bottle/new" />
          <Stack.Screen name="notebook/[id]" />
          <Stack.Screen name="settings" />
        </Stack.Protected>
        <Stack.Protected guard={!signedIn}>
          <Stack.Screen name="welcome/index" />
        </Stack.Protected>
      </Stack>
      {signedIn && <Toasts />}
    </>
  );
}
