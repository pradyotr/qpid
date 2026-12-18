import { useEffect, useState } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';
import { router, usePathname } from 'expo-router';
import * as db from '../lib/db.web';
import { onNews } from '../lib/live';
import { useMe } from '../lib/session.web';
import { useSideBar } from '../lib/sidebar.web';
import { EnvelopeArt } from '../components/EnvelopeArt';
import { ShareNudge } from '../components/ShareNudge';
import { Body, Hand, PillButton } from '../components/ui';
import Letters from '../screens/Home';
import { colors } from '../theme';

/** Guests have no diary, so the shore is their home. On a wide screen the side bar already shows the letters. */
export default function Home() {
  const me = useMe();
  const side = useSideBar();
  if (me && !me.profile) return <ToShore />;
  return side ? <Desk /> : <Letters />;
}

/**
 * The <Redirect> of expo-router waits for a focus event. Right after signing in there is none,
 * because this screen exists before the router has moved to it. So wait for the address instead.
 */
function ToShore() {
  const path = usePathname();
  useEffect(() => {
    if (path === '/') router.replace('/shore');
  }, [path]);
  return null;
}

function Desk() {
  const [some, setSome] = useState<boolean | null>(null);
  useEffect(() => {
    const load = () => db.peopleOnMyMind().then((p) => setSome(p.length > 0));
    load();
    return onNews(load);
  }, []);
  if (some === null) return null;
  return (
    <ScrollView style={{ flex: 1, backgroundColor: colors.cream }} contentContainerStyle={styles.page}>
      <EnvelopeArt state="diary" width={150} />
      <Hand size={42} style={{ textAlign: 'center' }}>who's been on your mind lately?</Hand>
      <Body style={{ textAlign: 'center', maxWidth: 420, fontSize: 16.5, lineHeight: 25 }}>
        {some
          ? 'pick someone on the left to read your letters, or write a new one.'
          : "write them a letter. they won't see it. but if they're thinking of you too, qpid lets you both know."}
      </Body>
      {!some && <PillButton label="✎  write to someone" onPress={() => router.push('/pick')} style={{ paddingHorizontal: 34, marginTop: 8 }} />}
      {some && <View style={{ marginTop: 18 }}><ShareNudge /></View>}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  page: { flexGrow: 1, alignItems: 'center', justifyContent: 'center', gap: 14, padding: 30 },
});
