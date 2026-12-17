// The website. Guests have the shore. People with a profile also have their letters.
import { useEffect } from 'react';
import { StyleSheet, View, useWindowDimensions } from 'react-native';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { Stack, usePathname } from 'expo-router';
import { useFonts } from 'expo-font';
import { Caveat_400Regular, Caveat_700Bold } from '@expo-google-fonts/caveat';
import { Nunito_400Regular, Nunito_600SemiBold, Nunito_800ExtraBold } from '@expo-google-fonts/nunito';
import { Toasts } from '../components/Notices';
import { PhotoCutterProvider } from '../components/PhotoCutter';
import { AlertHost } from '../lib/alert';
import { goLive } from '../lib/live';
import { Pane } from '../lib/pane';
import { SessionProvider, useSession } from '../lib/session.web';
import { SIDE_BAR, useSideBar } from '../lib/sidebar.web';
import Letters from '../screens/Home';
import { colors } from '../theme';

export const unstable_settings = { anchor: 'welcome/index' };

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
const ALONE = /^\/(join|login|terms|privacy|match\/|bottle\/)/;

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
          </Stack>
        </Pane>
      </View>
      {signedIn && <Toasts />}
    </View>
  );
}

const styles = StyleSheet.create({
  side: { width: SIDE_BAR, borderRightWidth: 1, borderRightColor: colors.line },
});
