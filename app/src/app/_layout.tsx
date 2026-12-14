import { useEffect } from 'react';
import { Stack, router } from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import * as Notifications from 'expo-notifications';
import { StatusBar } from 'expo-status-bar';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { useFonts, Caveat_400Regular, Caveat_700Bold } from '@expo-google-fonts/caveat';
import { Nunito_400Regular, Nunito_600SemiBold, Nunito_800ExtraBold } from '@expo-google-fonts/nunito';
import { SessionProvider, useSession } from '../lib/session';
import { syncFromServer } from '../lib/wishes';
import { colors } from '../theme';
import '../lib/push';

SplashScreen.preventAutoHideAsync();

export default function RootLayout() {
  return (
    <GestureHandlerRootView style={{ flex: 1, backgroundColor: colors.cream }}>
      <SessionProvider>
        <StatusBar style="dark" />
        <Navigator />
      </SessionProvider>
    </GestureHandlerRootView>
  );
}

function Navigator() {
  const { session } = useSession();
  const [fontsLoaded] = useFonts({ Caveat_400Regular, Caveat_700Bold, Nunito_400Regular, Nunito_600SemiBold, Nunito_800ExtraBold });
  const ready = fontsLoaded && session.status !== 'loading';
  const signedIn = session.status === 'in';

  useEffect(() => {
    if (ready) SplashScreen.hideAsync();
  }, [ready]);

  // A tap on a "something lovely happened" push opens the newest unseen match.
  const response = Notifications.useLastNotificationResponse();
  useEffect(() => {
    if (!signedIn || !response) return;
    if (response.notification.request.content.data?.type !== 'match') return;
    Notifications.clearLastNotificationResponse();
    syncFromServer()
      .then((unseen) => {
        if (unseen[0]) router.push(`/match/${unseen[0].id}`);
      })
      .catch(() => {});
  }, [signedIn, response]);

  if (!ready) return null;

  return (
    <Stack
      screenOptions={{
        headerShown: false,
        contentStyle: { backgroundColor: colors.cream },
        animation: 'fade_from_bottom',
      }}
    >
      <Stack.Protected guard={signedIn}>
        <Stack.Screen name="index" />
        <Stack.Screen name="pick" options={{ presentation: 'modal', animation: 'slide_from_bottom' }} />
        <Stack.Screen name="person/[ref]" />
        <Stack.Screen name="write/[ref]" options={{ gestureEnabled: false }} />
        <Stack.Screen name="match/[id]" options={{ animation: 'fade', gestureEnabled: false }} />
        <Stack.Screen name="settings" />
      </Stack.Protected>
      <Stack.Protected guard={!signedIn}>
        <Stack.Screen name="welcome" />
        <Stack.Screen name="verify" />
      </Stack.Protected>
    </Stack>
  );
}
