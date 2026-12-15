import { useEffect } from 'react';
import { Platform, ScrollView, Text, View } from 'react-native';
import { Stack, router, type ErrorBoundaryProps } from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import * as Notifications from 'expo-notifications';
import { StatusBar } from 'expo-status-bar';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { useFonts, Caveat_400Regular, Caveat_700Bold } from '@expo-google-fonts/caveat';
import { Nunito_400Regular, Nunito_600SemiBold, Nunito_800ExtraBold } from '@expo-google-fonts/nunito';
import { SessionProvider, useSession } from '../lib/session';
import { syncFromServer } from '../lib/wishes';
import { PhotoCutterProvider } from '../components/PhotoCutter';
import { colors } from '../theme';
import '../lib/push';

SplashScreen.preventAutoHideAsync();

// Name the signed-out start screen. Without it the router opens the first allowed
// screen in file order, which is welcome/code, a blank page with no number.
// When signed in, welcome is guarded off, so the router skips this and opens index.
export const unstable_settings = { anchor: 'welcome/index' };

/** Shown instead of a blank screen when rendering fails. Plain system text, so it works even if fonts failed. */
export function ErrorBoundary({ error, retry }: ErrorBoundaryProps) {
  useEffect(() => {
    SplashScreen.hideAsync();
  }, []);
  return (
    <View style={{ flex: 1, backgroundColor: colors.cream, paddingTop: 70, paddingHorizontal: 20 }}>
      <Text style={{ fontSize: 22, fontWeight: '700', color: colors.wax, marginBottom: 8 }}>qpid tripped over something</Text>
      <Text style={{ fontSize: 14, color: colors.ink, marginBottom: 12 }}>
        Please screenshot this and send it over. Tap the button below to try again.
      </Text>
      <ScrollView style={{ flex: 1 }}>
        <Text selectable style={{ fontSize: 15, fontWeight: '600', color: colors.ink }}>{error.message}</Text>
        <Text selectable style={{ fontSize: 11, color: colors.inkSoft, marginTop: 10 }}>{String(error.stack ?? '').slice(0, 3000)}</Text>
      </ScrollView>
      <Text onPress={retry} style={{ fontSize: 17, fontWeight: '700', color: colors.ink, textAlign: 'center', padding: 20 }}>
        try again
      </Text>
    </View>
  );
}

export default function RootLayout() {
  return (
    <GestureHandlerRootView style={{ flex: 1, backgroundColor: colors.cream }}>
      <SessionProvider>
        <StatusBar style="dark" />
        <PhotoCutterProvider>
          <Navigator />
        </PhotoCutterProvider>
      </SessionProvider>
    </GestureHandlerRootView>
  );
}

function Navigator() {
  const { session } = useSession();
  const [fontsLoaded, fontError] = useFonts({ Caveat_400Regular, Caveat_700Bold, Nunito_400Regular, Nunito_600SemiBold, Nunito_800ExtraBold });
  // If the fonts fail, start anyway with system fonts rather than staying blank.
  const ready = (fontsLoaded || !!fontError) && session.status !== 'loading';
  const signedIn = session.status === 'in';

  useEffect(() => {
    if (ready) SplashScreen.hideAsync();
  }, [ready]);

  // A tap on a "something lovely happened" push opens the newest unseen match.
  // Notifications don't exist on web (used only to test in a browser). Platform never
  // changes at runtime, so calling the hook conditionally is safe.
  const response = Platform.OS === 'web' ? null : Notifications.useLastNotificationResponse();
  useEffect(() => {
    if (!signedIn || !response) return;
    const type = response.notification.request.content.data?.type;
    if (type === 'bottle') {
      Notifications.clearLastNotificationResponse();
      router.push('/shore');
      return;
    }
    if (type !== 'match') return; // a new notebook page shows on home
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
        <Stack.Screen name="note/[id]" />
        <Stack.Screen name="match/[id]" options={{ animation: 'fade', gestureEnabled: false }} />
        <Stack.Screen name="shore" />
        <Stack.Screen name="bottle/new" options={{ gestureEnabled: false }} />
        <Stack.Screen name="notebook/[id]" options={{ gestureEnabled: false }} />
        <Stack.Screen name="settings" />
      </Stack.Protected>
      <Stack.Protected guard={!signedIn}>
        <Stack.Screen name="welcome/index" />
        <Stack.Screen name="welcome/code" />
      </Stack.Protected>
    </Stack>
  );
}
