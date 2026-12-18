// The website. Guests have the shore. People with a profile also have their letters.
import { useEffect } from 'react';
import { StyleSheet, View, useWindowDimensions } from 'react-native';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { Stack, usePathname, type ErrorBoundaryProps } from 'expo-router';
import { useFonts } from 'expo-font';
import { Caveat_400Regular, Caveat_700Bold } from '@expo-google-fonts/caveat';
import { Nunito_400Regular, Nunito_600SemiBold, Nunito_800ExtraBold } from '@expo-google-fonts/nunito';
import { CaptainThanks } from '../components/CaptainThanks';
import { Toasts } from '../components/Notices';
import { PhotoCutterProvider } from '../components/PhotoCutter';
import { Body, Hand, PillButton } from '../components/ui';
import { AlertHost } from '../lib/alert';
import { goLive } from '../lib/live';
import { Pane } from '../lib/pane';
import { SessionProvider, useSession } from '../lib/session.web';
import { SIDE_BAR, useSideBar } from '../lib/sidebar.web';
import Letters from '../screens/Home';
import { colors } from '../theme';

export const unstable_settings = { anchor: 'welcome/index' };

/** Shown instead of a blank page when drawing a screen fails. */
export function ErrorBoundary({ error, retry }: ErrorBoundaryProps) {
  useEffect(() => console.error(error), [error]);
  return (
    <View style={styles.oops}>
      <Hand size={40} style={{ textAlign: 'center' }}>qpid tripped over something</Hand>
      <Body style={{ textAlign: 'center' }}>your letters are safe. try again, or reload the page.</Body>
      <PillButton label="try again" onPress={retry} />
    </View>
  );
}

export default function RootLayout() {
  return (
    <GestureHandlerRootView style={{ flex: 1, backgroundColor: colors.cream }}>
      <SessionProvider>
        <PhotoCutterProvider>
          <Navigator />
        </PhotoCutterProvider>
        <AlertHost />
      </SessionProvider>
    </GestureHandlerRootView>
  );
}

/** These take the whole screen, without the side bar. */
const ALONE = /^\/(join|login|terms|privacy|how|match\/|bottle\/)/;

function Navigator() {
  const { session } = useSession();
  const { width } = useWindowDimensions();
  const path = usePathname();
  const [fontsLoaded, fontError] = useFonts({ Caveat_400Regular, Caveat_700Bold, Nunito_400Regular, Nunito_600SemiBold, Nunito_800ExtraBold });
  const signedIn = session.status === 'in';
  const member = session.status === 'in' && !!session.me.profile;
  const side = useSideBar() && !ALONE.test(path);

  useEffect(() => (signedIn ? goLive(member) : undefined), [signedIn, member]);

  if ((!fontsLoaded && !fontError) || session.status === 'loading') return null;
  return (
    <View style={{ flex: 1, flexDirection: 'row' }}>
      {side && (
        <View key="side" style={styles.side}>
          <Pane width={SIDE_BAR}>
            <Letters side />
          </Pane>
        </View>
      )}
      <View key="main" style={{ flex: 1 }}>
        <Pane width={side ? width - SIDE_BAR : width}>
          <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: colors.cream }, title: 'qpid' }}>
            <Stack.Protected guard={signedIn}>
              <Stack.Screen name="index" />
              <Stack.Screen name="shore" />
              <Stack.Screen name="bottle/new" />
              <Stack.Screen name="notebook/[id]" />
              <Stack.Screen name="settings" />
            </Stack.Protected>
            <Stack.Protected guard={member}>
              <Stack.Screen name="pick" />
              <Stack.Screen name="person/[ref]" />
              <Stack.Screen name="write/[ref]" />
              <Stack.Screen name="note/[id]" />
              <Stack.Screen name="match/[id]" />
            </Stack.Protected>
            <Stack.Protected guard={!signedIn}>
              <Stack.Screen name="welcome/index" />
            </Stack.Protected>
            <Stack.Screen name="join" />
            <Stack.Screen name="login" />
            <Stack.Screen name="terms" />
            <Stack.Screen name="privacy" />
            <Stack.Screen name="how" />
            <Stack.Screen name="[handle]" />
          </Stack>
        </Pane>
      </View>
      {signedIn && <Toasts />}
      {session.status === 'in' && <CaptainThanks me={session.me} />}
    </View>
  );
}

const styles = StyleSheet.create({
  oops: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 16, padding: 24, backgroundColor: colors.cream },
  side: { width: SIDE_BAR, borderRightWidth: 1, borderRightColor: colors.line },
});
