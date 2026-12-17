import { useState } from 'react';
import { ScrollView, StyleSheet, View, useWindowDimensions } from 'react-native';
import { router } from 'expo-router';
import { ApiError } from '../../lib/api';
import { useSession } from '../../lib/session.web';
import { BotCheckError, useBotCheck } from '../../components/BotCheck';
import { Check } from '../../components/Form';
import { Bob, BottleArt, Sea, sea } from '../../components/Sea';
import { Body, Card, Hand, PillButton } from '../../components/ui';
import { colors } from '../../theme';

/** The front page of the website. */
export default function Welcome() {
  const { enterAsGuest } = useSession();
  const { width, height } = useWindowDimensions();
  const [adult, setAdult] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const bots = useBotCheck(adult); // nothing loads from Cloudflare before someone wants to come in

  const enter = async () => {
    setBusy(true);
    setError('');
    try {
      await enterAsGuest(bots.check);
    } catch (e) {
      setError(e instanceof ApiError || e instanceof BotCheckError ? e.message : 'something went wrong. try again?');
      setBusy(false);
    }
  };

  const wide = width >= 700;
  const seaHeight = Math.max(230, Math.min(480, height * (wide ? 0.42 : 0.36)));
  return (
    <ScrollView style={{ flex: 1, backgroundColor: sea.sand }} contentContainerStyle={{ flexGrow: 1 }}>
      <Sea height={seaHeight} level={0.46} shore moonY={seaHeight * 0.2}>
        <Bob style={{ position: 'absolute', left: wide ? '56%' : '62%', top: seaHeight * 0.5 }} tilt={-20}>
          <BottleArt size={wide ? 58 : 46} />
        </Bob>
        <View style={[styles.title, wide ? { left: '9%', top: seaHeight * 0.1 } : { left: 24, top: 2 }]}>
          <Hand size={wide ? 88 : 52}>qpid</Hand>
        </View>
      </Sea>
      <View style={[styles.body, wide && styles.bodyWide]}>
        <View style={[{ gap: 14 }, wide && { flex: 1.25 }]}>
          <Hand size={wide ? 44 : 36} style={{ lineHeight: wide ? 48 : 40 }}>write to someone you've drifted from</Hand>
          <Body style={styles.lead}>
            they won't see it. but if they ever write to you too, qpid tells you both: you're thinking of each other.
          </Body>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 10 }}>
            <PillButton label="make a profile" onPress={() => router.push('/join')} style={{ paddingHorizontal: 32 }} />
            <PillButton kind="soft" label="sign in" onPress={() => router.push('/login')} style={{ paddingHorizontal: 32 }} />
          </View>
        </View>
        <Card style={wide ? { gap: 10, flex: 1 } : { gap: 10 }}>
          <Hand size={28}>or write to a stranger</Hand>
          <Body>put a letter in a bottle, and the sea gives it to one random person. no account, and no names.</Body>
          <Check on={adult} onChange={setAdult} label="i'm 18 or older" />
          <PillButton kind="soft" label={busy ? 'opening…' : 'go in as a guest'} onPress={enter} disabled={!adult || busy} />
          {!!error && <Body style={{ color: colors.wax }}>{error}</Body>}
          {bots.view}
        </Card>
      </View>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  title: { position: 'absolute' },
  lead: { fontSize: 17, lineHeight: 26 },
  body: { width: '100%', maxWidth: 560, alignSelf: 'center', paddingHorizontal: 24, paddingTop: 14, paddingBottom: 44, gap: 28 },
  bodyWide: { maxWidth: 1000, flexDirection: 'row', gap: 56, alignItems: 'flex-start', paddingTop: 28 },
});
